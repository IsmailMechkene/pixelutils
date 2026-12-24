import {
  listZipEntries,
  readZipEntry,
  ZipError,
  type ZipEntry,
} from "@/lib/file-tools/zip-reader";

export type OlmErrorCode =
  | "empty"
  | "pst"
  | "msg"
  | "mbox"
  | "zipped-olm"
  | "other-zip"
  | "not-olm"
  | "no-content"
  | "damaged"
  | "too-large";

const errorMessages: Readonly<Record<OlmErrorCode, string>> = {
  empty:
    "This file is empty: its size is 0 bytes. The export was probably interrupted. Export the archive again in Outlook for Mac, or copy the file again.",
  pst: "This is a .pst or .ost file, which Outlook for Windows makes. This tool only reads .olm files from Outlook for Mac. Import the .pst in Outlook for Windows or Mac, or open it with a .pst reader.",
  msg: "This looks like a single saved Outlook item (.msg) or another older Office file, not a whole archive. Open a .msg in Outlook for Windows.",
  mbox: "This file already holds plain email in the .mbox or .eml format. Thunderbird and Apple Mail can open or import it as it is.",
  "zipped-olm":
    "This is a ZIP archive with an .olm file inside. Unpack it first, then choose the .olm file here.",
  "other-zip":
    "This is a ZIP archive, but not one that Outlook for Mac made. It has no Outlook folders inside.",
  "not-olm":
    "This is not an .olm file. In Outlook for Mac, choose File, then Export, to make one. Try the Unknown File Identifier to see what this file is.",
  "no-content":
    "This archive opens, but it holds no emails and no contacts. When you export in Outlook for Mac, check that Mail is selected.",
  damaged:
    "This archive is damaged, and no emails could be found in it. Copy it from the Mac again, or export it again in Outlook.",
  "too-large":
    "This archive has more items than a browser can list. Export fewer folders or a shorter period in Outlook for Mac.",
};

export class OlmError extends Error {
  constructor(readonly code: OlmErrorCode) {
    super(errorMessages[code]);
    this.name = "OlmError";
  }
}

export interface OlmFolder {
  /** Unique within the archive. */
  readonly id: string;
  /** "Inbox / Projects" */
  readonly name: string;
  /** An email address, or nothing for folders stored on the Mac. */
  readonly account?: string;
  readonly messages: readonly ZipEntry[];
}

export interface OlmArchive {
  readonly file: Blob;
  readonly folders: readonly OlmFolder[];
  readonly messageCount: number;
  /** Attachments and other files by their path in the archive. */
  readonly entries: ReadonlyMap<string, ZipEntry>;
  readonly contacts: readonly ZipEntry[];
  /** The list of contents was missing, so items were searched one by one. */
  readonly damaged: boolean;
}

export const attachmentsFolder = "com.microsoft.__Attachments";
const messagesFolder = "com.microsoft.__Messages";
const maxEntries = 2_000_000;
const maxItemBytes = 256 * 1024 * 1024;

/** Names from a Mac can store an accent apart from its letter. */
export const normalizePath = (path: string) => path.normalize("NFC");

const localHeader = 0x04034b50;
const centralHeader = 0x02014b50;
const unknownSize = 0xffffffff;
const scanBytes = 1024 * 1024;

/**
 * Finds the entries of an archive that lost its directory, by going from one
 * entry's header to the next. Only the headers are read, so this works for
 * archives of many gigabytes.
 */
export async function findLostItems(
  file: Blob,
  report: (share: number) => void = () => undefined,
  isCurrent: () => boolean = () => true,
): Promise<ZipEntry[]> {
  const entries: ZipEntry[] = [];
  let window = new Uint8Array();
  let windowStart = 0;
  const readBytes = async (start: number, length: number, ahead: number) => {
    if (start < windowStart || start + length > windowStart + window.length) {
      const end = start + Math.max(length, ahead);
      window = new Uint8Array(await file.slice(start, end).arrayBuffer());
      windowStart = start;
    }
    return window.subarray(start - windowStart, start - windowStart + length);
  };
  const readHeader = async (at: number) => {
    const bytes = await readBytes(at, 30, 64 * 1024);
    if (bytes.length < 30) return undefined;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    if (view.getUint32(0, true) !== localHeader) return undefined;
    const method = view.getUint16(8, true);
    const nameLength = view.getUint16(26, true);
    const extraLength = view.getUint16(28, true);
    if ((method !== 0 && method !== 8) || nameLength === 0) return undefined;
    let packedSize = view.getUint32(18, true);
    let size = view.getUint32(22, true);
    // Sizes that are written after the data are zero here.
    let isKnown = (view.getUint16(6, true) & 8) === 0 || packedSize > 0;
    const rest = await readBytes(at + 30, nameLength + extraLength, 64 * 1024);
    const extra = new DataView(
      rest.buffer,
      rest.byteOffset + Math.min(nameLength, rest.length),
      Math.max(0, rest.length - nameLength),
    );
    if (packedSize === unknownSize || size === unknownSize) {
      if (extra.byteLength >= 20 && extra.getUint16(0, true) === 1) {
        size = Number(extra.getBigUint64(4, true));
        packedSize = Number(extra.getBigUint64(12, true));
      } else {
        isKnown = false;
      }
    }
    const dataStart = at + 30 + nameLength + extraLength;
    return {
      dataStart,
      end: isKnown ? dataStart + packedSize : undefined,
      entry: {
        name: new TextDecoder().decode(rest.subarray(0, nameLength)),
        method,
        encrypted: false,
        compressedSize: packedSize,
        size,
        headerOffset: at,
      } satisfies ZipEntry,
    };
  };
  /** Finds the next header after a place that makes no sense. */
  const findNext = async (from: number) => {
    for (let start = from; start < file.size && isCurrent();) {
      const bytes = await readBytes(start, scanBytes, scanBytes);
      for (let index = 0; index + 4 <= bytes.length; index += 1) {
        if (bytes[index] !== 0x50 || bytes[index + 1] !== 0x4b) continue;
        const isLocal = bytes[index + 2] === 3 && bytes[index + 3] === 4;
        const isCentral = bytes[index + 2] === 1 && bytes[index + 3] === 2;
        if (isCentral && entries.length > 0) return start + index;
        // An attached document has headers of its own, with other names.
        if (isLocal) {
          const name = new TextDecoder().decode(
            bytes.subarray(index + 30, index + 40),
          );
          const isOutlook = /^(?:Local\/|Accounts\/|Categories)/.test(name);
          if (isOutlook || index + 40 > bytes.length) return start + index;
        }
      }
      if (start + bytes.length >= file.size) break;
      start += bytes.length - 40;
    }
    return file.size;
  };

  let at = 0;
  while (at < file.size && isCurrent()) {
    report(at / file.size);
    const header = await readHeader(at);
    if (!header) {
      const bytes = await readBytes(at, 4, 4);
      const isDirectory =
        bytes.length === 4 &&
        new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true) ===
          centralHeader;
      if (isDirectory) break;
      at = await findNext(at + 1);
      continue;
    }
    if (entries.length >= maxEntries) throw new OlmError("too-large");
    const next = header.end ?? (await findNext(header.dataStart));
    const compressedSize = Math.min(next, file.size) - header.dataStart;
    if (compressedSize >= 0) entries.push({ ...header.entry, compressedSize });
    at = Math.max(next, at + 30);
  }
  return entries;
}

async function rejectOtherFiles(file: Blob) {
  if (file.size === 0) throw new OlmError("empty");
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  const text = new TextDecoder("windows-1252").decode(head);
  if (text.startsWith("!BDN")) throw new OlmError("pst");
  if (text.startsWith("\u00d0\u00cf\u0011\u00e0")) throw new OlmError("msg");
  if (/^(?:From \S+ .*\d{4}|(?:[\w-]+: .*\r?\n){2})/.test(text)) {
    throw new OlmError("mbox");
  }
  return text.startsWith("PK");
}

/**
 * Reads what is in the archive. "report" is called only when a damaged archive
 * has to be searched. The emails themselves are read later.
 */
export async function openOlm(
  file: Blob,
  report?: (share: number) => void,
  isCurrent?: () => boolean,
): Promise<OlmArchive> {
  const isZip = await rejectOtherFiles(file);
  let list: readonly ZipEntry[];
  let damaged = false;
  try {
    list = await listZipEntries(file, maxEntries);
  } catch (error) {
    if (!(error instanceof ZipError)) throw error;
    if (error.problem === "too-large") throw new OlmError("too-large");
    if (!isZip) throw new OlmError("not-olm");
    damaged = true;
    list = await findLostItems(file, report, isCurrent);
  }

  const entries = new Map<string, ZipEntry>();
  const folders = new Map<
    string,
    { -readonly [Key in keyof OlmFolder]: OlmFolder[Key] } & {
      messages: ZipEntry[];
    }
  >();
  const contacts: ZipEntry[] = [];
  let messageCount = 0;
  let isOutlook = false;
  for (const entry of list) {
    const path = normalizePath(entry.name);
    if (path.endsWith("/")) {
      isOutlook ||= path.includes(messagesFolder);
      continue;
    }
    const segments = path.split("/");
    const filename = segments[segments.length - 1];
    const start = segments.indexOf(messagesFolder);
    if (segments.includes(attachmentsFolder)) {
      entries.set(path, entry);
    } else if (start >= 0 && /\.xml$/i.test(filename)) {
      const names = segments.slice(start + 1, -1);
      const id = segments.slice(0, -1).join("/");
      let folder = folders.get(id);
      if (!folder) {
        folder = {
          id,
          name: names.join(" / ") || "Mail",
          ...(segments[0] === "Accounts" && start > 1
            ? { account: segments[1] }
            : {}),
          messages: [],
        };
        folders.set(id, folder);
      }
      folder.messages.push(entry);
      messageCount += 1;
    } else if (/^contacts\.xml$/i.test(filename)) {
      contacts.push(entry);
    }
    isOutlook ||= start >= 0 || /^(?:Local|Accounts)\//.test(path);
  }
  if (!isOutlook) {
    if (damaged) throw new OlmError("damaged");
    throw new OlmError(
      list.some(({ name }) => /\.olm$/i.test(name))
        ? "zipped-olm"
        : "other-zip",
    );
  }
  if (messageCount === 0 && contacts.length === 0) {
    throw new OlmError(damaged ? "damaged" : "no-content");
  }
  const collator = new Intl.Collator("en", { numeric: true });
  return {
    file,
    folders: [...folders.values()].sort(
      (a, b) =>
        collator.compare(a.account ?? "", b.account ?? "") ||
        collator.compare(a.name, b.name),
    ),
    messageCount,
    entries,
    contacts,
    damaged,
  };
}

/** Reads one XML file or attachment. The end can be missing if damaged. */
export function readItem({ file }: Pick<OlmArchive, "file">, entry: ZipEntry) {
  return readZipEntry(file, entry, {
    maxBytes: maxItemBytes,
    keepPartial: true,
  });
}

export async function readXml(
  archive: Pick<OlmArchive, "file">,
  entry: ZipEntry,
): Promise<string> {
  return new TextDecoder().decode(await readItem(archive, entry));
}
