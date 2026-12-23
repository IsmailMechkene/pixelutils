import { decompressRtf, rtfToText } from "./rtf";
import { decodeBytes, decodeUtf16, htmlToText, trimNull } from "./text";

export const maxWinmailBytes = 50 * 1024 * 1024;

const tnefSignature = 0x223e9f78;
const tnefSignatureBytes = [0x78, 0x9f, 0x3e, 0x22];
const maxNestedDepth = 5;
const maxAttachments = 1000;
const maxPropertyValues = 100_000;

const attribute = {
  subject: 0x8004,
  body: 0x800c,
  attachData: 0x800f,
  attachTitle: 0x8010,
  attachTransportFilename: 0x9001,
  attachRenderData: 0x9002,
  messageProperties: 0x9003,
  attachProperties: 0x9005,
  codepage: 0x9007,
} as const;

const property = {
  subject: 0x0037,
  senderName: 0x0c1a,
  body: 0x1000,
  rtfCompressed: 0x1009,
  html: 0x1013,
  displayName: 0x3001,
  attachData: 0x3701,
  attachFilename: 0x3704,
  attachLongFilename: 0x3707,
  attachMimeType: 0x370e,
  internetCodepage: 0x3fde,
} as const;

// IID_IMessage: the embedded object is another TNEF message.
const embeddedMessageId = [
  0x07, 0x03, 0x02, 0x00, 0x00, 0x00, 0x00, 0x00, 0xc0, 0x00, 0x00, 0x00, 0x00,
  0x00, 0x00, 0x46,
];

const riskyExtensions = new Set(
  "app bat cmd com cpl dll dmg exe hta iso jar js jse lnk msc msi msp pif ps1 reg scr url vb vbe vbs wsf wsh docm dotm pptm xlsm xltm".split(
    " ",
  ),
);

export type WinmailErrorCode = "empty" | "not-tnef";

export class WinmailError extends Error {
  constructor(readonly code: WinmailErrorCode) {
    super(
      code === "empty"
        ? "This file is empty. Ask the sender to send it again, or save the attachment from your email again."
        : "This is not a winmail.dat (TNEF) file. Other programs also use the .dat extension for unrelated data.",
    );
    this.name = "WinmailError";
  }
}

export interface WinmailAttachment {
  readonly name: string;
  readonly data: Uint8Array<ArrayBuffer>;
  readonly mimeType: string;
  readonly risky: boolean;
}

export interface WinmailMessage {
  readonly subject: string;
  readonly sender: string;
  readonly text: string;
  readonly rtf?: Uint8Array<ArrayBuffer>;
  readonly attachments: readonly WinmailAttachment[];
  /** True when the file ended early or a section could not be read. */
  readonly incomplete: boolean;
}

interface PropertyValue {
  readonly type: number;
  readonly data: Uint8Array;
}

interface AttachmentDraft {
  title?: string;
  transportName?: string;
  data?: Uint8Array;
  properties: Map<number, PropertyValue>;
}

class ByteReader {
  offset = 0;
  private readonly view: DataView;

  constructor(readonly data: Uint8Array) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  get remaining() {
    return this.data.length - this.offset;
  }

  uint8() {
    return this.bytes(1)[0];
  }

  uint16() {
    this.require(2);
    const value = this.view.getUint16(this.offset, true);
    this.offset += 2;
    return value;
  }

  uint32() {
    this.require(4);
    const value = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return value;
  }

  bytes(length: number) {
    this.require(length);
    const value = this.data.subarray(this.offset, this.offset + length);
    this.offset += length;
    return value;
  }

  /** Reads a value padded to a four-byte boundary; final padding may be absent. */
  padded(length: number) {
    const value = this.bytes(length);
    this.offset = Math.min(
      this.data.length,
      this.offset + ((4 - (length % 4)) % 4),
    );
    return value;
  }

  private require(length: number) {
    if (length > this.remaining)
      throw new RangeError("Unexpected end of data.");
  }
}

function getFixedSize(type: number) {
  switch (type) {
    case 0x0002: // 16-bit integer
    case 0x000b: // boolean
      return 2;
    case 0x0003: // 32-bit integer
    case 0x0004: // 32-bit float
    case 0x000a: // error code
      return 4;
    case 0x0005: // 64-bit float
    case 0x0006: // currency
    case 0x0007: // application time
    case 0x0014: // 64-bit integer
    case 0x0040: // system time
      return 8;
    case 0x0048: // GUID
      return 16;
    default:
      return undefined;
  }
}

function isVariableType(type: number) {
  return type === 0x1e || type === 0x1f || type === 0x0102 || type === 0x0d;
}

/** Reads as many MAPI properties as possible, keeping those before any damage. */
function readProperties(data: Uint8Array) {
  const reader = new ByteReader(data);
  const properties = new Map<number, PropertyValue>();
  let complete = true;

  try {
    const count = reader.uint32();
    for (let index = 0; index < count; index += 1) {
      const rawType = reader.uint16();
      const id = reader.uint16();
      const named = id >= 0x8000;
      if (named) {
        reader.bytes(16);
        if (reader.uint32() === 0) reader.uint32();
        else reader.padded(reader.uint32());
      }

      const type = rawType & 0x0fff;
      const variable = isVariableType(type);
      const fixedSize = getFixedSize(type);
      if (!variable && fixedSize === undefined && type !== 0x0001) {
        throw new RangeError("Unknown property type.");
      }
      if (type === 0x0001) continue;

      const valueCount = variable || rawType & 0x1000 ? reader.uint32() : 1;
      if (valueCount > maxPropertyValues) {
        throw new RangeError("Too many property values.");
      }
      for (let item = 0; item < valueCount; item += 1) {
        const value = reader.padded(
          variable ? reader.uint32() : (fixedSize ?? 0),
        );
        // Named properties use per-file identifiers, so none are looked up here.
        if (item === 0 && !named) properties.set(id, { type, data: value });
      }
    }
  } catch {
    complete = false;
  }

  return { properties, complete };
}

function readText(value: PropertyValue | undefined, codepage: number) {
  if (!value) return "";
  if (value.type === 0x1f) return trimNull(decodeUtf16(value.data));
  if (value.type === 0x1e) return trimNull(decodeBytes(value.data, codepage));
  return "";
}

function readHtml(value: PropertyValue | undefined, codepage: number) {
  if (!value) return "";
  return htmlToText(
    value.type === 0x0102
      ? decodeBytes(value.data, codepage)
      : readText(value, codepage),
  );
}

function readCodepage(value: PropertyValue | undefined, fallback: number) {
  return value?.type === 0x0003
    ? new ByteReader(value.data).uint32()
    : fallback;
}

/** Removes paths, control characters, and text-direction tricks from names. */
export function sanitizeFilename(value: string): string {
  const leaf = value.split(/[\\/]/).pop() ?? "";
  const cleaned = leaf
    .replace(
      /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,
      "",
    )
    .replace(/[<>:"|?*]/g, "_")
    .replace(/^[.\s]+|[.\s]+$/g, "");
  if (cleaned.length <= 180) return cleaned;
  const extension = /\.[^.]{1,12}$/.exec(cleaned)?.[0] ?? "";
  return cleaned.slice(0, 180 - extension.length) + extension;
}

export function isRiskyFilename(name: string): boolean {
  return riskyExtensions.has(name.split(".").pop()?.toLowerCase() ?? "");
}

function createUniqueName(name: string, used: Set<string>) {
  const extension = /\.[^.]+$/.exec(name)?.[0] ?? "";
  const stem = name.slice(0, name.length - extension.length);
  let candidate = name;
  for (let suffix = 2; used.has(candidate.toLowerCase()); suffix += 1) {
    candidate = `${stem} (${suffix})${extension}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function startsWith(data: Uint8Array, prefix: readonly number[]) {
  return prefix.every((value, index) => data[index] === value);
}

function parseMessage(data: Uint8Array, depth: number): WinmailMessage {
  if (data.length === 0) throw new WinmailError("empty");
  const reader = new ByteReader(data);
  if (data.length < 6 || reader.uint32() !== tnefSignature) {
    throw new WinmailError("not-tnef");
  }
  reader.uint16(); // Attachment key; not needed for extraction.

  const drafts: AttachmentDraft[] = [];
  let messageProperties = new Map<number, PropertyValue>();
  let codepage = 1252;
  let subjectBytes: Uint8Array | undefined;
  let bodyBytes: Uint8Array | undefined;
  let incomplete = false;

  while (reader.remaining > 0) {
    let level: number;
    let id: number;
    let value: Uint8Array;
    try {
      level = reader.uint8();
      // Some mail systems append unrelated bytes after a complete stream.
      if (level !== 1 && level !== 2) break;
      id = reader.uint32() & 0xffff;
      value = reader.bytes(reader.uint32());
      reader.offset = Math.min(data.length, reader.offset + 2);
    } catch {
      incomplete = true;
      break;
    }

    if (level === 1) {
      if (id === attribute.codepage && value.length >= 4) {
        codepage = new ByteReader(value).uint32();
      } else if (id === attribute.subject) subjectBytes = value;
      else if (id === attribute.body) bodyBytes = value;
      else if (id === attribute.messageProperties) {
        const result = readProperties(value);
        messageProperties = result.properties;
        incomplete ||= !result.complete;
      }
      continue;
    }

    if (id === attribute.attachRenderData || drafts.length === 0) {
      if (drafts.length >= maxAttachments) {
        incomplete = true;
        break;
      }
      drafts.push({ properties: new Map() });
    }
    const draft = drafts[drafts.length - 1];
    if (id === attribute.attachTitle) {
      draft.title = trimNull(decodeBytes(value, codepage));
    } else if (id === attribute.attachTransportFilename) {
      draft.transportName = trimNull(decodeBytes(value, codepage));
    } else if (id === attribute.attachData) draft.data = value;
    else if (id === attribute.attachProperties) {
      const result = readProperties(value);
      draft.properties = result.properties;
      incomplete ||= !result.complete;
    }
  }

  const usedNames = new Set<string>();
  const attachments: WinmailAttachment[] = [];
  function addAttachment(
    rawName: string,
    content: Uint8Array,
    mimeType = "application/octet-stream",
  ) {
    const name = createUniqueName(
      sanitizeFilename(rawName) || `attachment-${attachments.length + 1}`,
      usedNames,
    );
    attachments.push({
      name,
      data: new Uint8Array(content),
      mimeType,
      risky: isRiskyFilename(name),
    });
  }

  /** Adds the contents of an embedded message. Returns false if unreadable. */
  function addNestedMessage(content: Uint8Array, fallbackName: string) {
    if (depth >= maxNestedDepth) return false;
    let nested: WinmailMessage;
    try {
      nested = parseMessage(content, depth + 1);
    } catch {
      return false;
    }
    if (!nested.text && nested.attachments.length === 0) return false;
    if (nested.text) {
      addAttachment(
        `${nested.subject || fallbackName || "Attached message"}.txt`,
        new TextEncoder().encode(nested.text),
        "text/plain",
      );
    }
    for (const item of nested.attachments) {
      addAttachment(item.name, item.data, item.mimeType);
    }
    incomplete ||= nested.incomplete;
    return true;
  }

  for (const draft of drafts) {
    const { properties } = draft;
    const name =
      readText(properties.get(property.attachLongFilename), codepage) ||
      readText(properties.get(property.attachFilename), codepage) ||
      draft.title ||
      draft.transportName ||
      readText(properties.get(property.displayName), codepage);
    const embedded = properties.get(property.attachData);

    if (embedded?.type === 0x0d) {
      // Embedded objects start with a 16-byte interface identifier.
      const content = embedded.data.subarray(16);
      if (startsWith(embedded.data, embeddedMessageId)) {
        if (!addNestedMessage(content, name)) {
          incomplete = true;
          addAttachment(`${name || "Attached message"}.dat`, content);
        }
      } else {
        const label = name || "Embedded object";
        addAttachment(
          /\.[^.\s]+$/.test(label) ? label : `${label}.ole`,
          content,
        );
      }
      continue;
    }

    const content = draft.data ?? embedded?.data;
    if (!content) {
      incomplete = true;
      continue;
    }
    if (
      startsWith(content, tnefSignatureBytes) &&
      addNestedMessage(content, name)
    ) {
      continue;
    }
    const declaredType = readText(
      properties.get(property.attachMimeType),
      codepage,
    );
    addAttachment(
      name,
      content,
      /^[\w.+-]+\/[\w.+-]+$/.test(declaredType) ? declaredType : undefined,
    );
  }

  const compressedRtf = messageProperties.get(property.rtfCompressed);
  const rtf = compressedRtf && decompressRtf(compressedRtf.data);
  if (compressedRtf && !rtf) incomplete = true;
  const text =
    readText(messageProperties.get(property.body), codepage) ||
    (bodyBytes ? trimNull(decodeBytes(bodyBytes, codepage)) : "") ||
    readHtml(
      messageProperties.get(property.html),
      readCodepage(messageProperties.get(property.internetCodepage), codepage),
    ) ||
    (rtf ? rtfToText(rtf) : "");

  return {
    subject:
      readText(messageProperties.get(property.subject), codepage) ||
      (subjectBytes ? trimNull(decodeBytes(subjectBytes, codepage)) : ""),
    sender: readText(messageProperties.get(property.senderName), codepage),
    text: text.replace(/\r\n?/g, "\n").replaceAll("\0", "").trim(),
    rtf: rtf?.length ? new Uint8Array(rtf) : undefined,
    attachments,
    incomplete,
  };
}

/** Parses a winmail.dat (TNEF) file entirely in memory. */
export function parseWinmail(data: Uint8Array): WinmailMessage {
  return parseMessage(data, 0);
}
