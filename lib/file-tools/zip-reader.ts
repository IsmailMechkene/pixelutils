/** Reads ZIP files piece by piece, so archives of several gigabytes work. */

export interface ZipEntry {
  readonly name: string;
  /** 0 is stored, 8 is deflate. Other methods cannot be read. */
  readonly method: number;
  readonly encrypted: boolean;
  readonly compressedSize: number;
  readonly size: number;
  /** Where the entry's own header starts. */
  readonly headerOffset: number;
}

export type ZipProblem = "not-zip" | "damaged" | "unsupported" | "too-large";

export class ZipError extends Error {
  constructor(readonly problem: ZipProblem) {
    super(`ZIP problem: ${problem}`);
    this.name = "ZipError";
  }
}

const endRecord = 0x06054b50;
const end64Record = 0x06064b50;
const end64Locator = 0x07064b50;
const centralRecord = 0x02014b50;
const localRecord = 0x04034b50;
const max32 = 0xffffffff;

async function readView(blob: Blob, start: number, end: number) {
  const buffer = await blob.slice(Math.max(0, start), end).arrayBuffer();
  return new DataView(buffer);
}

function decodeName(view: DataView, offset: number, length: number) {
  const bytes = new Uint8Array(view.buffer, view.byteOffset + offset, length);
  return new TextDecoder().decode(bytes);
}

/** Replaces sizes that did not fit in 32 bits with those in the extra data. */
function readLargeSizes(
  view: DataView,
  start: number,
  end: number,
  values: number[],
) {
  for (let offset = start; offset + 4 <= end;) {
    const id = view.getUint16(offset, true);
    const length = view.getUint16(offset + 2, true);
    if (id === 1) {
      let at = offset + 4;
      return values.map((value) => {
        if (value !== max32 || at + 8 > Math.min(end, offset + 4 + length)) {
          return value;
        }
        at += 8;
        return Number(view.getBigUint64(at - 8, true));
      });
    }
    offset += 4 + length;
  }
  return values;
}

async function findDirectory(blob: Blob) {
  const tailStart = Math.max(0, blob.size - 22 - 0xffff - 20);
  const tail = await readView(blob, tailStart, blob.size);
  for (let end = tail.byteLength - 22; end >= 0; end -= 1) {
    if (tail.getUint32(end, true) !== endRecord) continue;
    const size = tail.getUint32(end + 12, true);
    const offset = tail.getUint32(end + 16, true);
    if (
      (offset === max32 ||
        size === max32 ||
        tail.getUint16(end + 10, true) === 0xffff) &&
      end >= 20 &&
      tail.getUint32(end - 20, true) === end64Locator
    ) {
      const at = Number(tail.getBigUint64(end - 12, true));
      const record = await readView(blob, at, at + 56);
      if (
        record.byteLength === 56 &&
        record.getUint32(0, true) === end64Record
      ) {
        return {
          size: Number(record.getBigUint64(40, true)),
          offset: Number(record.getBigUint64(48, true)),
        };
      }
    }
    return { size, offset };
  }
  return undefined;
}

/** Lists a ZIP from its directory. Throws when the directory is missing. */
export async function listZipEntries(
  blob: Blob,
  maxEntries = 200_000,
): Promise<ZipEntry[]> {
  const head = await readView(blob, 0, 4);
  const directory = await findDirectory(blob);
  if (!directory) {
    const isZip =
      head.byteLength === 4 && head.getUint32(0, true) === localRecord;
    throw new ZipError(isZip ? "damaged" : "not-zip");
  }
  if (directory.offset + directory.size > blob.size) {
    throw new ZipError("damaged");
  }
  const view = await readView(
    blob,
    directory.offset,
    directory.offset + directory.size,
  );
  const entries: ZipEntry[] = [];
  let offset = 0;
  while (
    offset + 46 <= view.byteLength &&
    view.getUint32(offset, true) === centralRecord
  ) {
    if (entries.length >= maxEntries) throw new ZipError("too-large");
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const extraStart = offset + 46 + nameLength;
    const next = extraStart + extraLength + commentLength;
    if (next > view.byteLength) throw new ZipError("damaged");
    const [size, compressedSize, headerOffset] = readLargeSizes(
      view,
      extraStart,
      extraStart + extraLength,
      [
        view.getUint32(offset + 24, true),
        view.getUint32(offset + 20, true),
        view.getUint32(offset + 42, true),
      ],
    );
    entries.push({
      name: decodeName(view, offset + 46, nameLength),
      method: view.getUint16(offset + 10, true),
      encrypted: (view.getUint16(offset + 8, true) & 1) === 1,
      compressedSize,
      size,
      headerOffset,
    });
    offset = next;
  }
  if (entries.length === 0 && directory.size > 0) throw new ZipError("damaged");
  return entries;
}

/**
 * Finds entries by their own headers, for a ZIP that was cut short or lost its
 * directory. Sizes written after the data are worked out from the next header.
 */
export function findLostZipEntries(data: Uint8Array): ZipEntry[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const starts: number[] = [];
  let directoryStart = data.length;
  for (let index = 0; index + 4 <= data.length; index += 1) {
    if (data[index] !== 0x50 || data[index + 1] !== 0x4b) continue;
    const signature = view.getUint32(index, true);
    if (signature === localRecord && index + 30 <= data.length) {
      starts.push(index);
    } else if (signature === centralRecord && starts.length > 0) {
      directoryStart = index;
      break;
    }
  }
  return starts.flatMap((start, position) => {
    const nameLength = view.getUint16(start + 26, true);
    const extraLength = view.getUint16(start + 28, true);
    const dataStart = start + 30 + nameLength + extraLength;
    const nextStart = starts[position + 1] ?? directoryStart;
    if (nameLength === 0 || dataStart > nextStart) return [];
    const flags = view.getUint16(start + 6, true);
    const stated = view.getUint32(start + 18, true);
    const available = nextStart - dataStart;
    return [
      {
        name: decodeName(view, start + 30, nameLength),
        method: view.getUint16(start + 8, true),
        encrypted: (flags & 1) === 1,
        compressedSize: stated > 0 && stated <= available ? stated : available,
        size: view.getUint32(start + 22, true),
        headerOffset: start,
      },
    ];
  });
}

export interface ReadZipOptions {
  /** Protects memory against files that unpack to an enormous size. */
  readonly maxBytes?: number;
  /** Returns what could be unpacked when the data is damaged. */
  readonly keepPartial?: boolean;
}

/** Reads and unpacks one entry. */
export async function readZipEntry(
  blob: Blob,
  entry: ZipEntry,
  { maxBytes = 512 * 1024 * 1024, keepPartial = false }: ReadZipOptions = {},
): Promise<Uint8Array<ArrayBuffer>> {
  if (entry.encrypted || (entry.method !== 0 && entry.method !== 8)) {
    throw new ZipError("unsupported");
  }
  const header = await readView(
    blob,
    entry.headerOffset,
    entry.headerOffset + 30,
  );
  if (header.byteLength < 30 || header.getUint32(0, true) !== localRecord) {
    throw new ZipError("damaged");
  }
  const start =
    entry.headerOffset +
    30 +
    header.getUint16(26, true) +
    header.getUint16(28, true);
  const packed = blob.slice(start, start + entry.compressedSize);
  if (entry.method === 0) {
    if (packed.size > maxBytes) throw new ZipError("too-large");
    return new Uint8Array(await packed.arrayBuffer());
  }

  const reader = packed
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"))
    .getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) throw new ZipError("too-large");
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof ZipError) {
      await reader.cancel().catch(() => undefined);
      throw error;
    }
    if (!keepPartial) throw new ZipError("damaged");
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
}
