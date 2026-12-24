import { decodeUtf16 } from "@/lib/file-tools/text";
import {
  findLostZipEntries,
  listZipEntries,
  readZipEntry,
  ZipError,
  type ZipEntry,
} from "@/lib/file-tools/zip-reader";

import { inflate } from "../word-excel-text-recovery/inflate";

export type XpsProblem =
  | "not-xps"
  | "protected"
  | "damaged"
  | "encrypted"
  | "empty"
  | "too-complex"
  | "too-large";

export class XpsError extends Error {
  constructor(
    readonly problem: XpsProblem,
    /** What the file is instead, with its article. */
    readonly foundType?: string,
  ) {
    super(`XPS problem: ${problem}`);
    this.name = "XpsError";
  }
}

const maxPartBytes = 256 * 1024 * 1024;
const maxTotalBytes = 1024 * 1024 * 1024;
const relationshipsNamespace =
  "http://schemas.openxmlformats.org/package/2006/relationships";

function getFoundType(start: string): string | undefined {
  if (start.startsWith("%PDF")) return "a PDF already";
  if (start.startsWith("%!PS")) return "a PostScript file";
  if (start.startsWith("\x89PNG") || start.startsWith("\xff\xd8")) {
    return "a picture";
  }
  if (start.startsWith("{\\rtf")) return "an RTF document";
  if (/^\s*<(!doctype|html)/i.test(start)) return "a web page";
  return undefined;
}

function decodeName(name: string) {
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/** Part names are compared without regard to case and escaping. */
function getKey(name: string): string {
  return decodeName(name).replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
}

/** The part that an address inside another part points to. */
export function resolvePart(base: string, target: string): string {
  const path = target.replace(/[#?].*$/, "").replace(/\\/g, "/");
  const segments = path.startsWith("/") ? [] : base.split("/").slice(0, -1);
  for (const segment of path.split("/")) {
    if (segment === "..") segments.pop();
    else if (segment && segment !== ".") segments.push(segment);
  }
  return segments.join("/");
}

/** XML in UTF-8 or UTF-16. XPS does not allow document type definitions. */
export function decodeXml(bytes: Uint8Array): string {
  const [first, second] = bytes;
  let text: string;
  if (first === 0xfe && second === 0xff) {
    text = new TextDecoder("utf-16be").decode(bytes);
  } else if ((first === 0xff && second === 0xfe) || second === 0) {
    text = decodeUtf16(bytes);
  } else {
    text = new TextDecoder().decode(bytes);
  }
  if (/<!DOCTYPE/i.test(text.slice(0, 4096))) throw new XpsError("damaged");
  return text.replace(/^\ufeff/, "");
}

/** The files of an XPS document, by name. */
export class XpsPackage {
  private readonly parts = new Map<string, ZipEntry[]>();
  private total = 0;

  private constructor(
    private readonly blob: Blob,
    entries: readonly ZipEntry[],
    /** The file was cut short, so parts may be missing. */
    readonly damaged: boolean,
  ) {
    const pieces = new Map<string, { index: number; entry: ZipEntry }[]>();
    for (const entry of entries) {
      const key = getKey(entry.name);
      if (!key || key.endsWith("/")) continue;
      // Printers store a part in pieces, so they can start before the end.
      const piece = /^(.*)\/\[(\d+)\](?:\.last)?\.piece$/.exec(key);
      if (piece) {
        const list = pieces.get(piece[1]) ?? [];
        list.push({ index: Number(piece[2]), entry });
        pieces.set(piece[1], list);
      } else this.parts.set(key, [entry]);
    }
    for (const [key, list] of pieces) {
      list.sort((first, second) => first.index - second.index);
      this.parts.set(
        key,
        list.map(({ entry }) => entry),
      );
    }
  }

  static async open(blob: Blob): Promise<XpsPackage> {
    const head = new Uint8Array(await blob.slice(0, 512).arrayBuffer());
    // Rights management wraps the document into an older kind of container.
    if (
      head[0] === 0xd0 &&
      head[1] === 0xcf &&
      head[2] === 0x11 &&
      head[3] === 0xe0
    ) {
      throw new XpsError("protected");
    }
    try {
      return new XpsPackage(blob, await listZipEntries(blob), false);
    } catch (error) {
      if (!(error instanceof ZipError)) throw error;
      if (error.problem === "too-large") throw new XpsError("too-large");
      if (error.problem !== "damaged") {
        throw new XpsError(
          "not-xps",
          getFoundType(String.fromCharCode(...head)),
        );
      }
      const entries = findLostZipEntries(
        new Uint8Array(await blob.arrayBuffer()),
      );
      if (entries.length === 0) throw new XpsError("damaged");
      return new XpsPackage(blob, entries, true);
    }
  }

  has(name: string) {
    return this.parts.has(getKey(name));
  }

  /** Names in lower case. */
  getNames(): string[] {
    return [...this.parts.keys()];
  }

  isEncrypted() {
    return [...this.parts.values()].some((entries) =>
      entries.some((entry) => entry.encrypted),
    );
  }

  /**
   * The end of an entry without a directory is only a guess, and browsers
   * refuse to unpack data that is followed by anything else.
   */
  private async readLostEntry(entry: ZipEntry, used: number) {
    if (entry.encrypted || entry.method !== 8) return undefined;
    const start = entry.headerOffset;
    const header = new DataView(
      await this.blob.slice(start, start + 30).arrayBuffer(),
    );
    const from =
      start + 30 + header.getUint16(26, true) + header.getUint16(28, true);
    const packed = new Uint8Array(
      await this.blob.slice(from, from + entry.compressedSize).arrayBuffer(),
    );
    const steps = inflate(packed, maxPartBytes - used);
    let step = steps.next();
    while (!step.done) step = steps.next();
    return step.value.complete ? step.value.data : undefined;
  }

  /** Returns nothing when the part is missing or damaged. */
  async read(name: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
    const entries = this.parts.get(getKey(name));
    if (!entries) return undefined;
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    for (const entry of entries) {
      let chunk: Uint8Array<ArrayBuffer>;
      try {
        chunk = await readZipEntry(this.blob, entry, {
          maxBytes: maxPartBytes - size,
        });
      } catch (error) {
        if (!(error instanceof ZipError)) throw error;
        if (error.problem === "too-large") throw new XpsError("too-large");
        const rest = this.damaged && (await this.readLostEntry(entry, size));
        if (!rest) return undefined;
        chunk = rest;
      }
      size += chunk.length;
      chunks.push(chunk);
    }
    this.total += size;
    if (this.total > maxTotalBytes) throw new XpsError("too-large");
    if (chunks.length === 1) return chunks[0];
    const output = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      output.set(chunk, offset);
      offset += chunk.length;
    }
    return output;
  }
}

/** Finds where the document starts. */
export function findStartPart(relationships: Document): string | undefined {
  const items = Array.from(
    relationships.getElementsByTagNameNS(
      relationshipsNamespace,
      "Relationship",
    ),
  );
  const target = items
    .find((item) =>
      /\/fixedrepresentation$/i.test(item.getAttribute("Type") ?? ""),
    )
    ?.getAttribute("Target");
  return target ? resolvePart("", target) : undefined;
}
