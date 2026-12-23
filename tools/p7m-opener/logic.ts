import {
  createUniqueName,
  isRiskyFilename,
  sanitizeFilename,
  type ExtractedFile,
} from "@/lib/file-tools/attachments";
import {
  getCorrectName,
  getMisleadingExtension,
  identifyFile,
} from "@/tools/unknown-file-identifier/logic";

import { readCms, type CmsContent, type Signer } from "./cms";

export const maxSignedFileBytes = 100 * 1024 * 1024;

// Italian offices sometimes sign a signed file again, once per person.
const maxLayers = 20;

export type SignedFileErrorCode =
  "empty" | "encrypted" | "not-signed" | "damaged";

const errorMessages: Readonly<Record<SignedFileErrorCode, string>> = {
  empty: "This file is empty. Ask the sender to send it again.",
  encrypted:
    "This file is encrypted for one person, not just signed. Only a mail app that holds that person's certificate and private key can open it, such as Outlook, Apple Mail or Thunderbird. If you have no such certificate, ask the sender to send it without encryption.",
  "not-signed":
    "This is not a .p7m or .p7s file. Its content has no digital signature container. Try the Unknown File Identifier to see what it is.",
  damaged:
    "This signed file is damaged or was cut short. Save it from the email again, or ask the sender for a new copy.",
};

export class SignedFileError extends Error {
  constructor(readonly code: SignedFileErrorCode) {
    super(errorMessages[code]);
    this.name = "SignedFileError";
  }
}

const latin1 = new TextDecoder("windows-1252");

/** Undoes PEM, Base64 and the mail headers that some programs save along. */
export function unpackText(data: Uint8Array): Uint8Array | undefined {
  // A sequence whose length is long, or whose first item is an object type.
  if (data[0] === 0x30 && (data[1] >= 0x80 || data[2] === 0x06)) return data;
  let text = latin1.decode(data).trim();
  if (/^[\w-]+:/.test(text)) {
    text = text.slice(text.search(/\r?\n\r?\n/)).trim();
  }
  const compact = text
    .replace(/^-----BEGIN [A-Z0-9 #]+-----/, "")
    .replace(/-----END [A-Z0-9 #]+-----[^]*$/, "")
    .replace(/\s+/g, "");
  if (compact.length < 16 || !/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) {
    return undefined;
  }
  try {
    const bytes = Uint8Array.from(atob(compact), (character) =>
      character.charCodeAt(0),
    );
    return bytes[0] === 0x30 ? bytes : undefined;
  } catch {
    return undefined;
  }
}

export interface OpenedSignature {
  /** The signed document or email. Missing in a separate signature file. */
  readonly content?: Uint8Array<ArrayBuffer>;
  readonly signers: readonly Signer[];
  readonly layers: number;
}

/** Removes every signature layer. It does not check whether they are valid. */
export function openSignature(data: Uint8Array): OpenedSignature {
  if (data.length === 0) throw new SignedFileError("empty");
  const signers: Signer[] = [];
  let content: Uint8Array<ArrayBuffer> | undefined;
  let layers = 0;

  while (layers < maxLayers) {
    const packed = unpackText(content ?? data);
    let layer: CmsContent | undefined;
    if (packed) {
      try {
        layer = readCms(packed);
      } catch {
        if (layers === 0) throw new SignedFileError("damaged");
      }
    }
    // After the first layer, anything else is the document itself.
    if (layers === 0) {
      if (!layer) throw new SignedFileError("not-signed");
      if (layer.kind === "encrypted") throw new SignedFileError("encrypted");
    }
    if (layer?.kind !== "signed") {
      if (layers === 0) throw new SignedFileError("not-signed");
      break;
    }
    layers += 1;
    signers.push(...layer.signers);
    if (!layer.content) break;
    content = layer.content;
  }
  return { signers, layers, ...(content ? { content } : {}) };
}

/** Signed emails hold a complete message with its own headers. */
export function isEmailContent(data: Uint8Array): boolean {
  const head = latin1.decode(data.subarray(0, 2000)).trimStart();
  return (
    /^[\w-]+:\s?\S/.test(head) &&
    /^(content-type|content-transfer-encoding|mime-version):/im.test(head)
  );
}

export interface SignedDocument extends ExtractedFile {
  /** What it is, with its article. Missing when the format is unknown. */
  readonly label?: string;
  /** Set when the name promises another format than the content has. */
  readonly misleadingExtension?: string;
}

/** Names the document after the signed file: "bill.pdf.p7m" is "bill.pdf". */
export function createDocument(
  filename: string,
  content: Uint8Array<ArrayBuffer>,
): SignedDocument {
  let stem = sanitizeFilename(filename);
  while (/\.(p7m|p7s|p7c|tsd|pem)$/i.test(stem)) stem = stem.slice(0, -4);
  if (/^s?mime$/i.test(stem)) stem = "";
  stem ||= "document";

  let kind;
  try {
    kind = identifyFile(content).kind;
  } catch {
    // Empty or blank content is still handed over as it is.
  }
  if (!kind) {
    return {
      name: stem,
      data: content,
      mimeType: "application/octet-stream",
      risky: isRiskyFilename(stem),
    };
  }
  const name = getCorrectName(stem, kind);
  const misleadingExtension = getMisleadingExtension(stem, kind);
  return {
    name,
    data: content,
    mimeType: kind.mimeType,
    risky: kind.risk !== undefined || isRiskyFilename(name),
    label: kind.label,
    ...(misleadingExtension ? { misleadingExtension } : {}),
  };
}

export interface EmailAttachment {
  readonly filename: string | null;
  readonly mimeType: string;
  readonly content: ArrayBuffer | Uint8Array | string;
}

/** Turns email attachments into safe, uniquely named files. */
export function createAttachments(
  attachments: readonly EmailAttachment[],
): ExtractedFile[] {
  const used = new Set<string>();
  return attachments.map(({ filename, mimeType, content }, index) => {
    const data =
      typeof content === "string"
        ? new TextEncoder().encode(content)
        : new Uint8Array(content);
    let name = sanitizeFilename(filename ?? "") || `attachment-${index + 1}`;
    let risky = isRiskyFilename(name);
    if (data.length > 0) {
      try {
        const { kind } = identifyFile(data);
        if (kind && !/\.[^.]+$/.test(name)) name = getCorrectName(name, kind);
        risky ||= kind?.risk === "program";
      } catch {
        // Blank content keeps its name.
      }
    }
    return { name: createUniqueName(name, used), data, mimeType, risky };
  });
}
