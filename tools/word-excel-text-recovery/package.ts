import {
  findLostZipEntries,
  listZipEntries,
  ZipError,
  type ZipEntry,
} from "@/lib/file-tools/zip-reader";

import { crc32, inflate } from "./inflate";
import { getXmlAttribute, scanXml } from "./xml";

/** Protects memory against parts that unpack to an enormous size. */
const maxPartBytes = 256 * 1024 * 1024;
const maxEntries = 20_000;

export interface Part {
  readonly name: string;
  readonly data: Uint8Array<ArrayBuffer>;
  /** True when the checksum proves that nothing changed. */
  readonly intact: boolean;
}

/** The parts of an Office file, as far as they can still be found. */
export interface OfficePackage {
  readonly names: readonly string[];
  /** False when the list of contents at the end of the file is gone. */
  readonly hasDirectory: boolean;
  readonly read: (name: string) => Promise<Part | undefined>;
}

/**
 * True when a part that not every file has was lost. An empty result of
 * reading it can also mean that it was never there.
 */
export function isPartLost(
  { names, hasDirectory }: OfficePackage,
  name: string,
  part: { readonly intact: boolean } | undefined,
) {
  return part ? !part.intact : names.includes(name) || !hasDirectory;
}

/** Runs work in slices, so that the page keeps responding. */
export async function runInSlices<Result>(
  work: Generator<undefined, Result>,
): Promise<Result> {
  let sliceEnd = Date.now() + 40;
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
    if (Date.now() < sliceEnd) continue;
    await new Promise((resolve) => setTimeout(resolve));
    sliceEnd = Date.now() + 40;
  }
}

interface Location {
  readonly entry: ZipEntry;
  readonly dataStart: number;
  readonly checksum?: number;
  /** The entry's own header is damaged, so where its data starts is a guess. */
  readonly guessed: boolean;
}

function locate(data: Uint8Array, entry: ZipEntry): Location | undefined {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const at = entry.headerOffset;
  if (at + 30 > data.length) return undefined;
  if (view.getUint32(at, true) !== 0x04034b50) {
    const nameLength = new TextEncoder().encode(entry.name).length;
    return { entry, dataStart: at + 30 + nameLength, guessed: true };
  }
  const dataStart =
    at + 30 + view.getUint16(at + 26, true) + view.getUint16(at + 28, true);
  // Some programs write the checksum after the data instead.
  const isLate = (view.getUint16(at + 6, true) & 8) !== 0;
  return {
    entry,
    dataStart,
    guessed: false,
    ...(isLate ? {} : { checksum: view.getUint32(at + 14, true) }),
  };
}

function readLateChecksum(data: Uint8Array, at: number) {
  if (at + 8 > data.length) return undefined;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return view.getUint32(at, true) === 0x08074b50
    ? view.getUint32(at + 4, true)
    : undefined;
}

/** Shortest row of zeros that a compressed document never has by itself. */
const zeroRun = 128;

function findZeros(data: Uint8Array) {
  let run = 0;
  for (let index = 0; index < data.length; index += 1) {
    run = data[index] === 0 ? run + 1 : 0;
    if (run === zeroRun) return index + 1 - run;
  }
  return -1;
}

async function readPart(
  data: Uint8Array,
  { entry, dataStart, checksum, guessed }: Location,
): Promise<Part | undefined> {
  const { name } = entry;
  if (entry.encrypted || dataStart >= data.length) return undefined;
  const packed = data.subarray(dataStart);
  let content: Uint8Array<ArrayBuffer>;
  let complete: boolean;
  let end: number;
  const isIntact = () => {
    const expected = checksum ?? readLateChecksum(data, end);
    return (
      complete &&
      (expected === undefined
        ? !guessed && content.length === entry.size
        : crc32(content) === expected)
    );
  };
  if (entry.method === 0) {
    content = packed.slice(0, Math.min(entry.compressedSize, maxPartBytes));
    complete = content.length === entry.compressedSize;
    end = dataStart + content.length;
  } else if (entry.method === 8) {
    const result = await runInSlices(inflate(packed, maxPartBytes));
    content = result.data;
    complete = result.complete;
    end = dataStart + result.consumed;
  } else {
    return undefined;
  }
  const intact = isIntact();
  if (!intact && entry.method === 8) {
    // Overwritten data often unpacks into endless repeats of earlier text.
    const zeros = findZeros(packed.subarray(0, end - dataStart));
    if (zeros >= 0) {
      const usable = packed.subarray(0, zeros);
      content = (await runInSlices(inflate(usable, maxPartBytes))).data;
    }
  }
  if (guessed && !complete) return undefined;
  return content.length > 0 ? { name, data: content, intact } : undefined;
}

/**
 * Finds parts by their own headers. Leaves out what belongs to a file inside
 * the file, such as a spreadsheet that was put into a document without packing
 * it again. That inner file also has a directory, where the search would end.
 */
function findParts(data: Uint8Array): ZipEntry[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const parts: ZipEntry[] = [];
  let covered = 0;
  for (let start = 0; ;) {
    for (const entry of findLostZipEntries(data.subarray(start))) {
      const headerOffset = entry.headerOffset + start;
      if (headerOffset < covered) continue;
      const stated = view.getUint32(headerOffset + 18, true);
      const end =
        headerOffset +
        30 +
        view.getUint16(headerOffset + 26, true) +
        view.getUint16(headerOffset + 28, true) +
        stated;
      const isWhole = entry.method === 0 && end <= data.length;
      if (entry.method === 0) covered = end;
      parts.push({
        ...entry,
        headerOffset,
        compressedSize: isWhole ? stated : entry.compressedSize,
      });
    }
    if (
      covered <= start ||
      covered + 4 > data.length ||
      view.getUint32(covered, true) !== 0x04034b50 ||
      parts[parts.length - 1].headerOffset >= covered
    ) {
      return parts;
    }
    start = covered;
  }
}

/**
 * Undoes a transfer in text mode, which puts a carriage return before every
 * line feed byte. Returns nothing when the file was not changed that way.
 */
export function undoTextMode(
  data: Uint8Array<ArrayBuffer>,
): Uint8Array<ArrayBuffer> | undefined {
  const output = new Uint8Array(data.length);
  let size = 0;
  let restored = 0;
  for (let index = 0; index < data.length; index += 1) {
    if (data[index] === 10) {
      if (data[index - 1] !== 13) return undefined;
      size -= 1;
      restored += 1;
    }
    output[size] = data[index];
    size += 1;
  }
  // A few such pairs can be there by chance.
  return restored >= 8 ? output.slice(0, size) : undefined;
}

/** Opens a ZIP by its directory, its entries, or a mix of what is left. */
export async function openPackage(
  data: Uint8Array<ArrayBuffer>,
): Promise<OfficePackage> {
  let listed: readonly ZipEntry[] = [];
  let hasDirectory = true;
  try {
    listed = await listZipEntries(new Blob([data]), maxEntries);
  } catch (error) {
    if (error instanceof ZipError && error.problem === "too-large") throw error;
    hasDirectory = false;
  }
  const found = findParts(data);

  const locations = new Map<string, Location[]>();
  for (const entries of [listed, found]) {
    const seen = new Set<string>();
    for (const entry of entries.slice(0, maxEntries)) {
      const name = entry.name.replace(/\\/g, "/").replace(/^\//, "");
      if (name.endsWith("/") || seen.has(name)) continue;
      seen.add(name);
      const location = locate(data, entry);
      const known = locations.get(name) ?? [];
      // The directory still names parts whose data is gone.
      locations.set(name, location ? [...known, location] : known);
    }
  }
  const read = async (name: string) => {
    let best: Part | undefined;
    for (const location of locations.get(name) ?? []) {
      const part = await readPart(data, location);
      if (part?.intact) return { ...part, name };
      if (part && part.data.length > (best?.data.length ?? 0)) best = part;
    }
    return best && { ...best, name };
  };
  if (!hasDirectory) {
    // The list of types at the start names parts that were cut off.
    const types = await read("[Content_Types].xml");
    for (const token of scanXml(types ? decodeXml(types.data) : "")) {
      if (token.kind !== "open" || token.name !== "Override") continue;
      const name = getXmlAttribute(token.attributes, "PartName")?.slice(1);
      if (name && !locations.has(name)) locations.set(name, []);
    }
  }
  return { names: [...locations.keys()], hasDirectory, read };
}

export function decodeXml(data: Uint8Array): string {
  const isUtf16 = data[0] === 0xff && data[1] === 0xfe;
  // A cut can fall inside a character, which leaves a replacement mark.
  return new TextDecoder(isUtf16 ? "utf-16le" : "utf-8")
    .decode(data)
    .replace(/\ufffd+$/, "");
}

/** Finds a part by the path that another part names it with. */
function resolvePath(basePart: string, target: string): string {
  const [path] = target.split("#");
  if (path.startsWith("/")) return path.slice(1);
  const folders = basePart.split("/").slice(0, -1);
  for (const segment of path.split("/")) {
    if (segment === "..") folders.pop();
    else if (segment !== ".") folders.push(segment);
  }
  return folders.join("/");
}

export const getRelationsPath = (part: string) =>
  part.replace(/([^/]*)$/, "_rels/$1.rels");

/** Matches the relation ids that a part uses to the parts they stand for. */
export function readRelations(xml: string, part: string): Map<string, string> {
  const relations = new Map<string, string>();
  for (const token of scanXml(xml)) {
    if (token.kind !== "open" || token.name !== "Relationship") continue;
    const id = getXmlAttribute(token.attributes, "Id");
    const target = getXmlAttribute(token.attributes, "Target");
    const isExternal =
      getXmlAttribute(token.attributes, "TargetMode") === "External";
    if (id && target) {
      relations.set(id, isExternal ? "" : resolvePath(part, target));
    }
  }
  return relations;
}
