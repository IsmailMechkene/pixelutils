import {
  createUniqueName,
  sanitizeFilename,
} from "@/lib/file-tools/attachments";
import { createStoredZip } from "@/lib/file-tools/zip";
import {
  concat,
  readBoxes,
  readBytes,
  readFileBoxes,
  readText,
  uint32,
  viewOf,
  type Box,
  type Bytes,
} from "@/tools/mp4-repair/boxes";

import {
  findVideoBlock,
  readSamsungTrailer,
  readVideoReference,
  removeVideoBlocks,
} from "./samsung";

export class MotionPhotoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MotionPhotoError";
  }
}

export const maxPhotoBytes = 200 * 1024 * 1024;
export const maxPhotos = 200;

export interface MotionPhoto {
  readonly video: Blob;
  readonly videoName: string;
  /** Missing when the photo cannot be separated without damaging it. */
  readonly photo?: Blob;
  readonly photoName: string;
}

type PhotoKind = "jpeg" | "heif";

function identify(head: Uint8Array): PhotoKind {
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "jpeg";
  if (readText(head, 4, 4) === "ftyp") {
    const brand = readText(head, 8, 4);
    if (/^(hei[cfmsx]|hev[cmsx]|mif1|msf1|avif)$/.test(brand)) return "heif";
    throw new MotionPhotoError(
      "This is already a video, not a photo. If its name ends in .MP, rename it so that it ends in .mp4, and it will open normally.",
    );
  }
  throw new MotionPhotoError(
    "This is not a JPG or HEIC photo. Choose the original photo from the phone, not a screenshot or an edited copy.",
  );
}

const videoParts = new Set(
  "ftyp moov mdat free skip wide uuid udta meta moof mfra sidx styp".split(" "),
);

interface FoundVideo {
  readonly start: number;
  readonly end: number;
  readonly isComplete: boolean;
}

/** Checks that a whole MP4 begins here, and finds its end. */
async function measureVideo(
  file: Blob,
  start: number,
): Promise<FoundVideo | undefined> {
  if (start < 16 || start + 16 > file.size) return undefined;
  const boxes: Box[] = [];
  for (const box of await readFileBoxes(file, start)) {
    if (!videoParts.has(box.type)) break;
    boxes.push(box);
  }
  if (boxes[0]?.type !== "ftyp" || boxes[0].end - start > 1024) {
    return undefined;
  }
  const isComplete =
    ["moov", "mdat"].every((type) => boxes.some((box) => box.type === type)) &&
    boxes.every((box) => box.statedEnd <= file.size);
  return { start, end: boxes.at(-1)?.end ?? start, isComplete };
}

/** Bytes one to one as characters, so that positions stay the same. */
const decode = (data: Uint8Array) => new TextDecoder("latin1").decode(data);

/** The video lies at the end, so the notes in the photo count from there. */
function readStatedStarts(text: string, size: number): number[] {
  const starts: number[] = [];
  const old = /:MicroVideoOffset\s*(?:=\s*["']|>)\s*(\d{1,12})/.exec(text);
  if (old) starts.push(size - Number(old[1]));

  const items = Array.from(
    text.matchAll(/<rdf:li\b[\s\S]{0,2000}?<\/rdf:li>/g),
    ([item]) => ({
      isVideo: /:Semantic\s*(?:=\s*["']|>)\s*MotionPhoto\b/.test(item),
      length: Number(/:Length\s*(?:=\s*["']|>)\s*(\d{1,12})/.exec(item)?.[1]),
      padding: Number(
        /:Padding\s*(?:=\s*["']|>)\s*(\d{1,12})/.exec(item)?.[1] ?? 0,
      ),
    }),
  );
  const index = items.findIndex((item) => item.isVideo);
  if (index >= 0) {
    const after = items
      .slice(index + 1)
      .reduce((sum, item) => sum + (item.length || 0) + item.padding, 0);
    const start = size - after - (items[index].length || 0);
    starts.push(start, start - items[index].padding);
  }
  return starts;
}

async function findVideo(
  file: Blob,
  data: Uint8Array,
  text: string,
  boxes: readonly Box[],
): Promise<FoundVideo | undefined> {
  const starts: number[] = [];
  const trailer = readSamsungTrailer(data);
  const block = trailer && findVideoBlock(trailer);
  if (block) starts.push(readVideoReference(data, block) ?? block.body);
  const wrapper = boxes.find((box) => box.type === "mpvd");
  if (wrapper) starts.push(wrapper.body);
  starts.push(...readStatedStarts(text, file.size));

  let partial: FoundVideo | undefined;
  for (const start of starts) {
    const video = await measureVideo(file, start);
    if (video?.isComplete) return video;
    partial ??= video;
  }
  // Other brands, and photos that were edited later: look for the video.
  for (let found = text.indexOf("ftyp", 16); found >= 0;) {
    const video = await measureVideo(file, found - 4);
    if (video?.isComplete) return video;
    partial ??= video;
    found = text.indexOf("ftyp", found + 4);
  }
  return partial;
}

const blank = (text: string) => " ".repeat(text.length);

/**
 * Overwrites the notes about the video with spaces. Keeping every length the
 * same means that nothing else in the photo has to move.
 */
export function clearVideoNotes(packet: string): string {
  if (!/:(MotionPhoto|MicroVideo)/.test(packet)) return packet;
  return packet
    .replace(/<rdf:li\b[\s\S]{0,2000}?<\/rdf:li>/g, (item) =>
      /:Semantic\s*(?:=\s*["']|>)\s*MotionPhoto\b/.test(item)
        ? blank(item)
        : item,
    )
    .replace(
      /<([\w-]+:(?:MotionPhoto|MicroVideo)\w*)>[^<]{0,200}<\/\1>/g,
      blank,
    )
    .replace(
      /[\w-]+:(?:MotionPhoto|MicroVideo)\w*\s*=\s*(?:"[^"]*"|'[^']*')/g,
      blank,
    );
}

/** The photo up to `end` as pieces of the file, with changed notes. */
function getPhotoParts(
  file: Blob,
  data: Bytes,
  text: string,
  end: number,
): BlobPart[] {
  const parts: BlobPart[] = [];
  let position = 0;
  while (position < end) {
    const start = text.indexOf("<x:xmpmeta", position);
    const close = start < 0 ? -1 : text.indexOf("</x:xmpmeta>", start);
    if (close < 0 || close > end) break;
    const packet = text.slice(start, close);
    const cleared = clearVideoNotes(packet);
    parts.push(file.slice(position, start));
    if (cleared === packet) {
      parts.push(file.slice(start, close));
    } else {
      const bytes = data.slice(start, close);
      for (let index = 0; index < packet.length; index += 1) {
        if (cleared[index] !== packet[index]) bytes[index] = 32;
      }
      parts.push(bytes);
    }
    position = close;
  }
  parts.push(file.slice(position, end));
  return parts;
}

/** A JPG ends before the first block of extra data, or before the video. */
function getJpegWithoutVideo(
  file: Blob,
  data: Bytes,
  text: string,
  video: FoundVideo,
): Blob {
  const trailer = readSamsungTrailer(data);
  const end = Math.min(video.start, trailer?.start ?? Infinity);
  return new Blob(
    [
      ...getPhotoParts(file, data, text, end),
      ...(trailer ? [removeVideoBlocks(data, trailer)] : []),
    ],
    { type: "image/jpeg" },
  );
}

/**
 * In a HEIC photo the video sits in a box of its own behind the picture. Other
 * data from the phone may follow it in the same box, and stays.
 */
function getHeifWithoutVideo(
  file: Blob,
  data: Bytes,
  text: string,
  video: FoundVideo,
  boxes: readonly Box[],
): Blob | undefined {
  const holder = boxes.find(
    (box) => box.start < video.start && video.start < box.end,
  );
  // Removing something in front of the picture would move the picture.
  const after = boxes.filter((box) => box.start > video.start);
  if (after.some((box) => ["mdat", "meta", "moov"].includes(box.type))) {
    return undefined;
  }
  if (holder && !["mpvd", "sefd"].includes(holder.type)) return undefined;

  const parts = getPhotoParts(file, data, text, holder?.start ?? video.start);
  const addWithoutVideo = (box: Box) => {
    const content = data.subarray(box.body, box.end);
    const trailer = readSamsungTrailer(content);
    const left = trailer && removeVideoBlocks(content, trailer);
    if (left?.length) {
      parts.push(
        concat([
          uint32(left.length + 8),
          Uint8Array.from("sefd", (letter) => letter.charCodeAt(0)),
          left,
        ]),
      );
    }
  };
  if (holder?.type === "sefd") addWithoutVideo(holder);
  if (holder?.type === "mpvd") {
    readBoxes(data, video.end, holder.end)
      .filter((box) => box.type === "sefd")
      .forEach(addWithoutVideo);
  }
  for (const box of after) {
    if (box.type === "sefd") addWithoutVideo(box);
    else parts.push(file.slice(box.start, box.end));
  }
  return new Blob(parts, { type: "image/heic" });
}

function getNames(filename: string) {
  const name = sanitizeFilename(filename);
  const extension = /\.[^.]{2,5}$/.exec(name)?.[0] ?? "";
  const stem =
    name
      .slice(0, name.length - extension.length)
      // Google marks motion photos in the name: "PXL_2023.MP.jpg".
      .replace(/\.MP$/i, "")
      .trim() || "motion-photo";
  return { stem, extension };
}

export async function extractMotionPhoto(
  file: Blob,
  filename: string,
): Promise<MotionPhoto> {
  if (file.size === 0) {
    throw new MotionPhotoError(
      "This file is empty. Copy the photo from the phone again.",
    );
  }
  const kind = identify(await readBytes(file, 0, 16));
  const data = await readBytes(file, 0, file.size);
  const text = decode(data);
  const boxes = kind === "heif" ? await readFileBoxes(file) : [];
  const video = await findVideo(file, data, text, boxes);
  if (!video) {
    throw new MotionPhotoError(
      isFromApple(text)
        ? "There is no video in this photo. It comes from an Apple device, and a Live Photo keeps its video in a separate .mov file with the same name. Export the Live Photo again with both files."
        : "There is no video in this photo. It may be a normal photo, or an app removed the video when the photo was sent or edited. Try the original file from the phone.",
    );
  }
  if (!video.isComplete) {
    throw new MotionPhotoError(
      "This photo holds a video, but part of it is missing, so it cannot play. Copy the original photo from the phone again, over USB or a cloud service.",
    );
  }
  const { stem, extension } = getNames(filename);
  return {
    video: file.slice(video.start, video.end, "video/mp4"),
    videoName: `${stem}.mp4`,
    photo:
      kind === "jpeg"
        ? getJpegWithoutVideo(file, data, text, video)
        : getHeifWithoutVideo(file, data, text, video, boxes),
    photoName: `${stem}-photo${extension || (kind === "jpeg" ? ".jpg" : ".heic")}`,
  };
}

function isFromApple(text: string) {
  return /Apple iOS\0|\0Apple\0/.test(text.slice(0, 256 * 1024));
}

/** Largest ZIP that needs no special format. */
const maxZipBytes = 4 * 1024 ** 3 - 1024 * 1024;

export interface NamedBlob {
  readonly name: string;
  readonly blob: Blob;
}

/**
 * Packs the results one after the other. Only one photo at a time is in
 * memory, because the ZIP refers to the original files.
 */
export async function createZip(items: readonly NamedBlob[]): Promise<Blob> {
  const total = items.reduce((sum, { blob }) => sum + blob.size + 1024, 0);
  if (total > maxZipBytes) {
    throw new MotionPhotoError(
      "Together these files are too large for one ZIP. Choose fewer photos, or download them one by one.",
    );
  }
  const used = new Set<string>();
  const files: BlobPart[] = [];
  const directory: Bytes[] = [];
  let offset = 0;
  let end = new Uint8Array(0);
  for (const { name, blob } of items) {
    const zip = createStoredZip([
      {
        name: createUniqueName(name, used),
        data: await readBytes(blob, 0, blob.size),
      },
    ]);
    // A ZIP with one file has the same parts as one with many: the file with
    // its header, a line in the directory, and a closing record.
    end = zip.slice(zip.length - 22);
    const directoryStart = viewOf(end).getUint32(16, true);
    const line = zip.slice(directoryStart, zip.length - 22);
    viewOf(line).setUint32(42, offset, true);
    files.push(zip.slice(0, directoryStart - blob.size), blob);
    directory.push(line);
    offset += directoryStart;
  }
  const lines = concat(directory);
  const view = viewOf(end);
  view.setUint16(8, items.length, true);
  view.setUint16(10, items.length, true);
  view.setUint32(12, lines.length, true);
  view.setUint32(16, offset, true);
  return new Blob([...files, lines, end], { type: "application/zip" });
}
