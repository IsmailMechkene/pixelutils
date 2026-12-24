import {
  createUniqueName,
  isRiskyFilename,
  sanitizeFilename,
  type ExtractedFile,
} from "@/lib/file-tools/attachments";
import type { ZipEntry } from "@/lib/file-tools/zip-reader";

import {
  normalizePath,
  readItem,
  readXml,
  type OlmArchive,
  type OlmFolder,
} from "./archive";
import { createEml, createMboxSeparator, type LineBreak } from "./eml";
import {
  isMessageXml,
  readMessage,
  readSummary,
  type MessageAttachment,
  type MessageSummary,
  type OlmMessage,
} from "./message";

export interface AttachmentEntry extends MessageAttachment {
  /** Missing when the archive names the file but does not hold it. */
  readonly entry?: ZipEntry;
  readonly risky: boolean;
}

export function getAttachments(
  { entries }: OlmArchive,
  message: OlmMessage,
): AttachmentEntry[] {
  const used = new Set<string>();
  return message.attachments.map((attachment, index) => {
    const name = createUniqueName(
      sanitizeFilename(attachment.name) || `attachment-${index + 1}`,
      used,
    );
    return {
      ...attachment,
      name,
      entry: entries.get(normalizePath(attachment.path)),
      risky: isRiskyFilename(name),
    };
  });
}

/** Reads an attachment, or returns nothing when it is missing or cut short. */
export async function readAttachment(
  archive: OlmArchive,
  { name, mimeType, risky, entry }: AttachmentEntry,
): Promise<ExtractedFile | undefined> {
  if (!entry) return undefined;
  try {
    const data = await readItem(archive, entry);
    if (entry.size > 0 && data.length < entry.size) return undefined;
    return {
      name,
      data,
      mimeType: mimeType || "application/octet-stream",
      risky,
    };
  } catch {
    return undefined;
  }
}

export interface ListedMessage extends MessageSummary {
  readonly entry: ZipEntry;
  readonly folder: OlmFolder;
}

const batchSize = 24;

export interface MailJob {
  /** Goes from 0 to 1. */
  readonly report?: (share: number) => void;
  /** Turns false when the visitor cancels or moves on. */
  readonly isCurrent?: () => boolean;
}

/** Reads the subject, sender and date of every email, newest first. */
export async function listMessages(
  archive: OlmArchive,
  folders: readonly OlmFolder[],
  { report = () => undefined, isCurrent = () => true }: MailJob = {},
): Promise<{ messages: ListedMessage[]; unreadable: number } | undefined> {
  const items = folders.flatMap((folder) =>
    folder.messages.map((entry) => ({ entry, folder })),
  );
  const messages: ListedMessage[] = [];
  let unreadable = 0;
  for (let start = 0; start < items.length; start += batchSize) {
    const batch = await Promise.all(
      items.slice(start, start + batchSize).map(async (item) => {
        const xml = await readXml(archive, item.entry).catch(() => "");
        return isMessageXml(xml) ? { ...item, ...readSummary(xml) } : undefined;
      }),
    );
    if (!isCurrent()) return undefined;
    for (const message of batch) {
      if (message) messages.push(message);
      else unreadable += 1;
    }
    report(Math.min(1, (start + batchSize) / items.length));
  }
  messages.sort((a, b) => (b.date ?? 0) - (a.date ?? 0));
  return { messages, unreadable };
}

async function convertMessage(
  archive: OlmArchive,
  message: OlmMessage,
  options: { readonly lineBreak: LineBreak; readonly folder?: string },
) {
  const attachments = getAttachments(archive, message);
  const files = [];
  for (const attachment of attachments) {
    const file = await readAttachment(archive, attachment);
    if (file) files.push({ ...file, contentId: attachment.contentId });
  }
  return {
    parts: createEml(message, files, options),
    missingFiles: attachments.length - files.length,
  };
}

export async function createEmlFile(archive: OlmArchive, message: OlmMessage) {
  const { parts, missingFiles } = await convertMessage(archive, message, {
    lineBreak: "\r\n",
  });
  return { blob: new Blob(parts, { type: "message/rfc822" }), missingFiles };
}

export interface MboxResult {
  readonly blob: Blob;
  readonly messages: number;
  readonly unreadable: number;
  readonly missingFiles: number;
}

const flushBytes = 8 * 1024 * 1024;

/**
 * Converts folders to one .mbox file. Finished emails go into Blobs, which the
 * browser may keep on disk, so memory use does not grow with the mailbox.
 */
export async function createMbox(
  archive: OlmArchive,
  folders: readonly OlmFolder[],
  { report = () => undefined, isCurrent = () => true }: MailJob = {},
): Promise<MboxResult | undefined> {
  const blobs: Blob[] = [];
  let pending: BlobPart[] = [];
  let pendingBytes = 0;
  let messages = 0;
  let unreadable = 0;
  let missingFiles = 0;
  let done = 0;
  const total = folders.reduce(
    (sum, folder) => sum + folder.messages.length,
    0,
  );
  const flush = () => {
    if (pending.length > 0) blobs.push(new Blob(pending));
    pending = [];
    pendingBytes = 0;
  };
  for (const folder of folders) {
    for (const entry of folder.messages) {
      const xml = await readXml(archive, entry).catch(() => "");
      if (isMessageXml(xml)) {
        const message = readMessage(xml);
        const converted = await convertMessage(archive, message, {
          lineBreak: "\n",
          folder: folder.name,
        });
        pending.push(createMboxSeparator(message), ...converted.parts, "\n");
        for (const part of converted.parts) pendingBytes += part.length;
        missingFiles += converted.missingFiles;
        messages += 1;
        if (pendingBytes > flushBytes) flush();
      } else {
        unreadable += 1;
      }
      if (!isCurrent()) return undefined;
      done += 1;
      report(done / total);
    }
  }
  flush();
  return {
    blob: new Blob(blobs, { type: "application/mbox" }),
    messages,
    unreadable,
    missingFiles,
  };
}

/** A file name from the subject, such as "Meeting on Monday.eml". */
export function createMailName(title: string, extension: "eml" | "mbox") {
  // A slash in a subject is no folder.
  const name = sanitizeFilename(title.replace(/[\\/]+/g, "-")).slice(0, 100);
  return `${name.trim() || "email"}.${extension}`;
}
