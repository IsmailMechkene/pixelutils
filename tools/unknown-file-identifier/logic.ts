import { sanitizeFilename } from "@/lib/file-tools/attachments";

import {
  identifyCompoundFile,
  identifyDer,
  identifyIsoMedia,
  identifyPdf,
  identifyRiff,
  identifyZip,
  isWebm,
  isWindowsProgram,
} from "./containers";
import { signatures } from "./signatures";
import { identifyText } from "./text-kinds";
import type { FileKind } from "./types";

export const maxUnknownFileBytes = 100 * 1024 * 1024;

const textSampleBytes = 256 * 1024;
const maxFullTextBytes = 5 * 1024 * 1024;

export type UnknownFileErrorCode = "empty" | "blank";

export class UnknownFileError extends Error {
  constructor(readonly code: UnknownFileErrorCode) {
    super(
      code === "empty"
        ? "This file is empty, so there is nothing to recover from it. Ask the sender to send it again."
        : "This file contains only zeros. It was probably damaged while it was saved or sent. Save it from the email again, or ask for a new copy.",
    );
    this.name = "UnknownFileError";
  }
}

export interface Identification {
  /** Missing when the format is not known. */
  readonly kind?: FileKind;
  /** The content to save. It differs from the input when `decoded` is true. */
  readonly data: Uint8Array<ArrayBuffer>;
  /** True when the file was still packed as Base64 email text. */
  readonly decoded: boolean;
  readonly text?: string;
}

function hasBytes(data: Uint8Array, magic: string, offset = 0) {
  if (offset + magic.length > data.length) return false;
  for (let index = 0; index < magic.length; index += 1) {
    if (data[offset + index] !== magic.charCodeAt(index)) return false;
  }
  return true;
}

/** Returns the text of a file, or nothing when its content is binary. */
export function readText(data: Uint8Array): string | undefined {
  const content =
    data.length > maxFullTextBytes ? data.subarray(0, textSampleBytes) : data;
  if (hasBytes(data, "\xff\xfe") || hasBytes(data, "\xfe\xff")) {
    const text = new TextDecoder(
      data[0] === 0xff ? "utf-16le" : "utf-16be",
    ).decode(content);
    return /[\u0000-\u0008\ufffd]/.test(text.slice(0, 2000)) ? undefined : text;
  }

  let highBytes = 0;
  const sample = content.subarray(0, textSampleBytes);
  for (const value of sample) {
    const isControl = value < 32 && ![9, 10, 12, 13].includes(value);
    if (isControl || value === 127) return undefined;
    if (value > 127) highBytes += 1;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(content, {
      stream: true,
    });
  } catch {
    // Older mail programs send Western text without saying so.
    return highBytes / sample.length < 0.3
      ? new TextDecoder("windows-1252").decode(content)
      : undefined;
  }
}

const windowsProgram: FileKind = {
  label: "a Windows program",
  extensions: ["exe", "dll", "scr"],
  mimeType: "application/vnd.microsoft.portable-executable",
  advice:
    "It runs on a Windows PC when opened. If you were not expecting software from this sender, delete it.",
  risk: "program",
};

const webmVideo: FileKind = {
  label: "a WebM video",
  extensions: ["webm"],
  mimeType: "video/webm",
  advice: "Any browser plays it.",
  toolSlug: "video-compressor",
};

const bitmapImage: FileKind = {
  label: "a BMP image",
  extensions: ["bmp", "dib"],
  mimeType: "image/bmp",
  advice: "Any photo app opens it.",
  preview: "image",
};

function identifyBinary(data: Uint8Array): FileKind | undefined {
  if (hasBytes(data, "PK\x03\x04")) return identifyZip(data);
  if (hasBytes(data, "\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1")) {
    return identifyCompoundFile(data);
  }
  if (hasBytes(data, "ftyp", 4)) return identifyIsoMedia(data);
  if (hasBytes(data, "RIFF")) return identifyRiff(data);
  if (isWindowsProgram(data)) return windowsProgram;
  // The two reserved fields after the size are always zero.
  if (hasBytes(data, "BM") && hasBytes(data, "\0\0\0\0", 6)) return bitmapImage;
  if (hasBytes(data, "\x1aE\xdf\xa3") && isWebm(data)) return webmVideo;
  return (
    identifyDer(data) ??
    signatures.find(
      ({ magic, offset, start = "" }) =>
        hasBytes(data, start) && hasBytes(data, magic, offset),
    )
  );
}

/** Undoes Base64 when an attachment arrives as its raw email encoding. */
function decodeBase64(text: string): Uint8Array<ArrayBuffer> | undefined {
  const compact = text.replace(/\s+/g, "");
  if (
    compact.length < 64 ||
    compact.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(compact)
  ) {
    return undefined;
  }
  return Uint8Array.from(atob(compact), (character) => character.charCodeAt(0));
}

/** Finds out what a file is from its content. Its name is not considered. */
export function identifyFile(data: Uint8Array<ArrayBuffer>): Identification {
  if (data.length === 0) throw new UnknownFileError("empty");
  if (data.every((value) => value === 0)) throw new UnknownFileError("blank");

  const text = readText(data);
  if (text === undefined) {
    // A signed file or a ZIP can hold a PDF near its start, so the outer
    // format comes first.
    return {
      kind: identifyBinary(data) ?? identifyPdf(data),
      data,
      decoded: false,
    };
  }
  const pdf = identifyPdf(data);
  if (pdf) return { kind: pdf, data, decoded: false };

  const packed = data.length <= maxFullTextBytes * 4 && decodeBase64(text);
  if (packed) {
    const kind = identifyBinary(packed) ?? identifyPdf(packed);
    if (kind) return { kind, data: packed, decoded: true };
  }
  return { kind: identifyText(text), data, decoded: false, text };
}

function getExtension(name: string) {
  return /\.([^.\s]{1,12})$/.exec(name)?.[1].toLowerCase() ?? "";
}

/** True when the current name already has a normal ending for this format. */
export function hasMatchingName(name: string, kind: FileKind) {
  return kind.extensions.includes(getExtension(name));
}

const placeholderExtensions = ["", "bin", "dat", "tmp", "file", "att"];

/** The ending of a name that promises another format than the content has. */
export function getMisleadingExtension(name: string, kind: FileKind) {
  const extension = getExtension(name);
  return kind.extensions.length === 0 ||
    hasMatchingName(name, kind) ||
    placeholderExtensions.includes(extension)
    ? undefined
    : extension;
}

/** The original name with the right ending. */
export function getCorrectName(name: string, kind: FileKind) {
  const safeName = sanitizeFilename(name) || "attachment";
  const [extension] = kind.extensions;
  if (!extension || hasMatchingName(safeName, kind)) return safeName;
  const stem = safeName.replace(/\.[^.\s]{1,12}$/, "") || "attachment";
  return `${stem}.${extension}`;
}
