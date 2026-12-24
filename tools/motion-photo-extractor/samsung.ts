import { concat, viewOf, type Bytes } from "@/tools/mp4-repair/boxes";

/**
 * Samsung phones add blocks of data behind a photo, followed by a list of
 * them that is read from the end: "SEFH", the entries, its length, "SEFT".
 */

export interface SamsungBlock {
  readonly name: string;
  /** Position in the data that was given, including the name. */
  readonly start: number;
  readonly end: number;
  /** Where the content begins, after the name. */
  readonly body: number;
}

export interface SamsungTrailer {
  /** Start of the first block, where the photo itself ends. */
  readonly start: number;
  readonly blocks: readonly SamsungBlock[];
  /** Start of the list. */
  readonly listStart: number;
}

const textOf = (data: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...data.subarray(start, start + length));

const maxBlocks = 200;
const headerSize = 12;
const entrySize = 12;

export function readSamsungTrailer(
  data: Uint8Array,
): SamsungTrailer | undefined {
  const { length } = data;
  if (length < headerSize + 8 || textOf(data, length - 4, 4) !== "SEFT") {
    return undefined;
  }
  const view = viewOf(data);
  const listStart = length - 8 - view.getUint32(length - 8, true);
  if (listStart < 0 || textOf(data, listStart, 4) !== "SEFH") return undefined;
  const count = view.getUint32(listStart + 8, true);
  if (
    count > maxBlocks ||
    listStart + headerSize + count * entrySize > length - 8
  ) {
    return undefined;
  }
  const blocks: SamsungBlock[] = [];
  for (let index = 0; index < count; index += 1) {
    const entry = listStart + headerSize + index * entrySize;
    const start = listStart - view.getUint32(entry + 4, true);
    const end = start + view.getUint32(entry + 8, true);
    if (start < 0 || start + 8 > end || end > listStart) return undefined;
    const body = start + 8 + view.getUint32(start + 4, true);
    if (body > end || body > start + 256) return undefined;
    blocks.push({
      name: textOf(data, start + 8, body - start - 8),
      start,
      end,
      body,
    });
  }
  return {
    start: Math.min(listStart, ...blocks.map((block) => block.start)),
    blocks,
    listStart,
  };
}

const isVideoBlock = (block: SamsungBlock) =>
  block.name.startsWith("MotionPhoto");

export function findVideoBlock(trailer: SamsungTrailer) {
  return trailer.blocks.find((block) => block.name === "MotionPhoto_Data");
}

/**
 * Newer phones store only the place of the video: "mpv2" or "mpv3", then its
 * position in the file and its size.
 */
export function readVideoReference(data: Uint8Array, block: SamsungBlock) {
  if (block.end - block.body < 12) return undefined;
  if (!/^mpv\d$/.test(textOf(data, block.body, 4))) return undefined;
  return viewOf(data).getUint32(block.body + 4);
}

/** Writes the trailer again without the video. Empty when nothing is left. */
export function removeVideoBlocks(
  data: Uint8Array,
  trailer: SamsungTrailer,
): Bytes {
  const kept = trailer.blocks.filter((block) => !isVideoBlock(block));
  if (kept.length === 0) return new Uint8Array(0);
  const size = kept.reduce((sum, block) => sum + block.end - block.start, 0);
  const list = new Uint8Array(headerSize + kept.length * entrySize + 8);
  const view = viewOf(list);
  list.set(data.subarray(trailer.listStart, trailer.listStart + 8));
  view.setUint32(8, kept.length, true);
  let written = 0;
  kept.forEach((block, index) => {
    const entry = headerSize + index * entrySize;
    // The kind of a block is stored in the list and in the block itself.
    list.set(data.subarray(block.start, block.start + 4), entry);
    view.setUint32(entry + 4, size - written, true);
    view.setUint32(entry + 8, block.end - block.start, true);
    written += block.end - block.start;
  });
  view.setUint32(list.length - 8, list.length - 8, true);
  list.set(data.subarray(data.length - 4), list.length - 4);
  return concat([
    ...kept.map((block) => data.subarray(block.start, block.end)),
    list,
  ]);
}
