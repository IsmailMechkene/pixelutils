import { findAacConfig } from "./aac";
import {
  readBoxHeader,
  readBytes,
  readFileBoxes,
  readText,
  type Box,
  type Bytes,
} from "./boxes";
import { FileWindow } from "./file-window";
import { readFragments } from "./fragments";
import {
  addSample,
  createSamples,
  findSetup,
  getPackedBytes,
  getSeconds,
  isPackedCodec,
  keepSamples,
  parseMovie,
  sum,
  trimBox,
  type Movie,
  type Samples,
  type Track,
} from "./movie";
import { createVideoReader, type VideoReader } from "./nal";
import {
  findAacFrames,
  findPictures,
  guessHabits,
  learnHabits,
  maxSoundGapBytes,
  StoppedError,
  takePackedSound,
  timePictures,
  type Habits,
  type Progress,
  type Range,
} from "./recover";
import { writeMovie, type OutputTrack } from "./writer";

export class VideoRepairError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VideoRepairError";
  }
}

export const maxVideoBytes = 64 * 1024 ** 3;

/** What is wrong with a video, in the order of how much work it takes. */
export type Problem =
  /** Nothing. */
  | "none"
  /** Complete, but saved in pieces, which not every player accepts. */
  | "pieces"
  /** Everything is there, but the lengths of the parts are wrong. */
  | "sizes"
  /** The end is missing. */
  | "cut"
  /** Some stretches in between are empty or overwritten. */
  | "holes"
  /** The index is cut off or wrong, but still describes the video. */
  | "index-damaged"
  /** There is no index. A second video has to stand in for it. */
  | "index-missing";

export interface Damage {
  readonly problem: Problem;
  /** What can be saved with the index of the video itself. */
  readonly tracks: readonly OutputTrack[];
  readonly movie?: Movie;
  readonly fileType: Bytes;
  /** Where the recorded data is. */
  readonly media: Range;
  /** Length according to the index. */
  readonly statedSeconds: number;
}

export interface Repair {
  readonly blob: Blob;
  readonly filename: string;
  readonly frames: number;
  readonly seconds: number;
  readonly statedSeconds: number;
  readonly width: number;
  readonly height: number;
  /** "lost" means there was or may have been sound that is not in the result. */
  readonly sound: "kept" | "lost" | "none";
  readonly isHevc: boolean;
}

const videoCodecs: Readonly<Record<string, "h264" | "hevc">> = {
  avc1: "h264",
  avc2: "h264",
  avc3: "h264",
  avc4: "h264",
  dva1: "h264",
  dvav: "h264",
  hvc1: "hevc",
  hev1: "hevc",
  dvh1: "hevc",
  dvhe: "hevc",
};

export function getVideoReader(track: Track): VideoReader | undefined {
  const codec = videoCodecs[track.codec];
  const setup =
    codec &&
    track.description &&
    findSetup(track.description, codec === "h264" ? "avcC" : "hvcC");
  return setup && createVideoReader(codec, setup);
}

const otherFiles: readonly (readonly [
  signature: string,
  offset: number,
  name: string,
])[] = [
  ["\x1aE\xdf\xa3", 0, "an MKV or WebM video"],
  ["RIFF", 0, "an AVI or WAV file"],
  ["0&\xb2u", 0, "a Windows Media file"],
  ["FLV", 0, "a Flash video"],
  ["\0\0\x01\xba", 0, "an MPEG video"],
  ["DHAV", 0, "a DAV recording from a security camera"],
  ["\xff\xd8\xff", 0, "a JPG photo"],
  ["\x89PNG", 0, "a PNG image"],
  ["%PDF", 0, "a PDF document"],
  ["PK\x03\x04", 0, "a ZIP file"],
  ["ID3", 0, "an MP3 file"],
  ["<!DOCTYPE", 0, "a web page. The download probably failed"],
  ["<html", 0, "a web page. The download probably failed"],
];

const isEmpty = (data: Uint8Array) => data.every((value) => value === 0);

/** Looks at evenly spread places instead of reading the whole file. */
async function isFileEmpty(file: Blob) {
  const places = 64;
  for (let index = 0; index < places; index += 1) {
    const start = Math.floor((file.size * index) / places);
    if (!isEmpty(await readBytes(file, start, start + 4096))) return false;
  }
  return true;
}

function indexOfText(data: Uint8Array, text: string, from = 0) {
  const codes = Array.from(text, (character) => character.charCodeAt(0));
  let position = data.indexOf(codes[0], from);
  while (position >= 0) {
    if (codes.every((code, index) => data[position + index] === code)) {
      return position;
    }
    position = data.indexOf(codes[0], position + 1);
  }
  return -1;
}

const searchBytes = 8 * 1024 * 1024;

/**
 * Finds the index by its name when a wrong length hides it. Cameras write it
 * at the very start or the very end, so only those parts are searched.
 */
async function searchIndex(file: Blob): Promise<Box | undefined> {
  const starts: number[] = [];
  for (let start = 0; start < Math.min(file.size, searchBytes * 2);) {
    starts.push(start);
    start += searchBytes;
  }
  for (
    let start = Math.max(0, file.size - searchBytes * 16);
    start < file.size;
  ) {
    if (start >= searchBytes * 2) starts.push(start);
    start += searchBytes;
  }
  for (const start of starts) {
    const data = await readBytes(file, start, start + searchBytes + 32);
    let found = indexOfText(data, "moov");
    while (found >= 0) {
      if (
        found >= 4 &&
        indexOfText(data.subarray(0, found + 12), "mvhd", found + 8) >= 0
      ) {
        const box = readBoxHeader(
          data,
          found - 4,
          start + found - 4,
          file.size,
        );
        if (box) return box;
      }
      found = indexOfText(data, "moov", found + 4);
    }
  }
  return undefined;
}

const maxIndexBytes = 512 * 1024 * 1024;
const mainBoxes = new Set(["ftyp", "moov", "mdat", "moof", "styp"]);

const defaultFileType = Uint8Array.from(
  "\0\0\0\x18ftypisom\0\0\x02\0isommp42",
  (character) => character.charCodeAt(0),
);

interface Layout {
  readonly boxes: readonly Box[];
  readonly index?: Box;
  readonly fileType: Bytes;
  /** False when a wrong length keeps a player from reading on. */
  readonly isReadable: boolean;
  readonly media: Range;
}

async function readLayout(file: Blob): Promise<Layout> {
  if (file.size === 0) {
    throw new VideoRepairError(
      "This file is empty, so there is nothing to repair. Copy it from the camera or memory card again.",
    );
  }
  const boxes = await readFileBoxes(file);
  const head = await readBytes(file, 0, 1024 * 1024);
  if (!boxes.some((box) => mainBoxes.has(box.type))) {
    const other = otherFiles.find(
      ([signature, offset]) =>
        readText(head, offset, signature.length) === signature,
    );
    if (other) {
      throw new VideoRepairError(
        `This is not an MP4 or MOV video. It is ${other[2]}.`,
      );
    }
    if (await isFileEmpty(file)) {
      throw new VideoRepairError(
        "This file contains only zeros. The video was never written to it, so no program can repair it. Look for another copy, or try a data recovery program on the memory card before you use the card again.",
      );
    }
  }
  const last = boxes.at(-1);
  const isReadable =
    boxes.some((box) => box.type === "moov") &&
    last !== undefined &&
    last.statedEnd <= file.size &&
    file.size - last.end < 8;
  const index =
    boxes.find((box) => box.type === "moov") ?? (await searchIndex(file));
  const data = boxes.find((box) => box.type === "mdat");
  // An interrupted recording can have a length of zero or nonsense here.
  const named = data ? -1 : indexOfText(head, "mdat");
  const first = boxes[0]?.type === "ftyp" ? boxes[0] : undefined;
  const isNamed = data !== undefined || named >= 4;
  if (!index && !first && !isNamed && !isEmpty(head.subarray(0, 4096))) {
    throw new VideoRepairError(
      "This does not look like an MP4 or MOV video. Check the file with the Unknown File Identifier to see what it is.",
    );
  }
  const start = data ? data.body : named >= 4 ? named + 4 : (first?.end ?? 0);
  return {
    boxes,
    index,
    fileType:
      first && first.end - first.start <= 1024
        ? await readBytes(file, first.start, first.end)
        : defaultFileType,
    isReadable,
    media: [start, index && index.start > start ? index.start : file.size],
  };
}

/** Adds the lists that are spread over the file to those in the index. */
async function gatherPieces(file: Blob, boxes: readonly Box[], movie: Movie) {
  const pieces = await readFragments(file, boxes, movie);
  return movie.tracks.map((track) => {
    const added = pieces.samples.get(track.id);
    if (!added) return track;
    const samples = createSamples();
    for (const list of [track.samples, added]) {
      for (let index = 0; index < list.offsets.length; index += 1) {
        addSample(
          samples,
          list.offsets[index],
          list.sizes[index],
          list.durations[index],
          list.shifts[index],
          list.keys[index],
          list.descriptions[index],
        );
      }
    }
    return { ...track, samples, isComplete: true };
  });
}

/** Drops what lies beyond the end of the file. */
function dropMissing(samples: Samples, size: number): Samples {
  if (!samples.packed) {
    return keepSamples(
      samples,
      (index) => samples.offsets[index] + samples.sizes[index] <= size,
    );
  }
  const { packed } = samples;
  const kept = createSamples(packed);
  samples.offsets.forEach((offset, index) => {
    const count = Math.floor(
      Math.min(samples.sizes[index], Math.max(0, size - offset)) / packed.bytes,
    );
    if (count > 0) {
      addSample(
        kept,
        offset,
        count * packed.bytes,
        count * packed.duration,
        0,
        true,
        samples.descriptions[index],
      );
    }
  });
  return kept;
}

/**
 * Finds pictures that are empty or overwritten, by following their lengths.
 * A unit that ends in a zero right before the empty part was not written to its
 * end. Elsewhere it means nothing, because some cameras fill up their units.
 */
async function findBadPictures(
  file: Blob,
  samples: Samples,
  lengthSize: number,
  progress: Progress,
): Promise<ReadonlySet<number>> {
  const window = new FileWindow(file);
  const bad = new Set<number>();
  const padded: number[] = [];
  const count = samples.offsets.length;
  for (let index = 0; index < count; index += 1) {
    if (index % 200 === 0 && !progress(index / count)) throw new StoppedError();
    let position = samples.offsets[index];
    const end = position + samples.sizes[index];
    let units = 0;
    let isPadded = false;
    while (position < end) {
      const data = await window.read(position, lengthSize + 1);
      let length = 0;
      for (let byte = 0; byte < lengthSize; byte += 1) {
        length = length * 256 + (data[byte] ?? 0);
      }
      position += lengthSize + length;
      units += 1;
      if (length === 0 || position > end || units > 5000) {
        bad.add(index);
        break;
      }
      isPadded ||= (await window.read(position - 1, 1))[0] === 0;
    }
    if (isPadded && !bad.has(index)) padded.push(index);
  }
  for (const index of padded) {
    const isLastWritten =
      bad.has(index + 1) || (index === count - 1 && padded.length === 1);
    if (isLastWritten) bad.add(index);
  }
  return bad;
}

async function findEmptySamples(file: Blob, samples: Samples) {
  const window = new FileWindow(file);
  const bad = new Set<number>();
  for (let index = 0; index < samples.offsets.length; index += 1) {
    const start = samples.offsets[index];
    const size = samples.sizes[index];
    if (size < 16) continue;
    if (
      isEmpty(await window.read(start, 16)) ||
      isEmpty(await window.read(start + size - 16, 16))
    ) {
      bad.add(index);
    }
  }
  return bad;
}

/** Leaves out bad pictures, and those that build on them. */
function dropBadPictures(samples: Samples, bad: ReadonlySet<number>) {
  const hasOtherKeys =
    samples.keys.filter((isKey, index) => isKey && !bad.has(index)).length > 1;
  let isBroken = false;
  return keepSamples(samples, (index) => {
    if (bad.has(index)) {
      isBroken = hasOtherKeys;
      return false;
    }
    if (samples.keys[index]) isBroken = false;
    return !isBroken;
  });
}

/** A video has to begin with a picture that needs no earlier one. */
function startAtKey(samples: Samples) {
  const first = samples.keys.indexOf(true);
  return first <= 0 ? samples : keepSamples(samples, (index) => index >= first);
}

const isVideo = (track: Track) => track.kind === "video";

/** Reads what is left of a video and finds out what is wrong with it. */
export async function examineVideo(
  file: Blob,
  progress: Progress = () => true,
): Promise<Damage> {
  const { boxes, index, fileType, isReadable, media } = await readLayout(file);
  const nothing = { tracks: [], fileType, media, statedSeconds: 0 };
  if (!index) return { ...nothing, problem: "index-missing" };
  if (index.end - index.start > maxIndexBytes) {
    throw new VideoRepairError(
      "The index of this video is too large to be real, so the file is badly damaged. Look for another copy.",
    );
  }

  const isIndexCut = index.statedEnd > index.end;
  const indexData = await readBytes(file, index.start, index.end);
  let movie = parseMovie(isIndexCut ? trimBox(indexData) : indexData);
  if (!movie || !movie.tracks.some(isVideo)) {
    const hasSound = movie?.tracks.some((track) => track.kind === "sound");
    if (hasSound && !isIndexCut) {
      throw new VideoRepairError(
        "This file holds only sound and no picture. This tool repairs videos.",
      );
    }
    return { ...nothing, problem: "index-missing" };
  }
  if (movie.isEncrypted) {
    throw new VideoRepairError(
      "This video has copy protection, so it cannot be read or repaired here. Open it with the app or service it came from.",
    );
  }

  const isInPieces =
    movie.isFragmented || boxes.some((box) => box.type === "moof");
  if (isInPieces) {
    movie = { ...movie, tracks: await gatherPieces(file, boxes, movie) };
  }
  const statedSeconds = Math.max(
    ...movie.tracks.filter(isVideo).map(getSeconds),
  );
  const found = { ...nothing, movie, statedSeconds };

  const mainVideo = movie.tracks.find(isVideo);
  if (!mainVideo?.isComplete) return { ...found, problem: "index-damaged" };

  let tracks = movie.tracks
    .filter((track) => track.isComplete && track.samples.offsets.length > 0)
    .map((track) => ({
      track,
      samples: dropMissing(track.samples, file.size),
    }));
  const isCut = tracks.some(
    ({ track, samples }) => sum(samples.sizes) < sum(track.samples.sizes),
  );

  let hasHoles = false;
  for (const [position, { track, samples }] of tracks.entries()) {
    if (!isVideo(track)) continue;
    const reader = getVideoReader(track);
    if (!reader) continue;
    const bad = await findBadPictures(
      file,
      samples,
      reader.lengthSize,
      progress,
    );
    if (bad.size === 0) continue;
    if (track === mainVideo && bad.size > samples.offsets.length * 0.9) {
      // The index does not belong to this data, or almost nothing is left.
      return { ...found, problem: "index-damaged" };
    }
    hasHoles = true;
    tracks[position] = { track, samples: dropBadPictures(samples, bad) };
  }
  if (hasHoles) {
    tracks = await Promise.all(
      tracks.map(async ({ track, samples }) => {
        if (track.kind !== "sound" || samples.packed) return { track, samples };
        const bad = await findEmptySamples(file, samples);
        return {
          track,
          samples: keepSamples(samples, (index) => !bad.has(index)),
        };
      }),
    );
  }

  tracks = tracks
    .map(({ track, samples }) => ({
      track,
      samples: isVideo(track) ? startAtKey(samples) : samples,
    }))
    .filter(({ samples }) => samples.offsets.length > 0);
  if (!tracks.some(({ track }) => isVideo(track))) {
    throw new VideoRepairError(
      "Only the index of this video is here. The pictures themselves are missing, usually because a download or copy stopped early. Download or copy the file again.",
    );
  }

  const problem = hasHoles
    ? "holes"
    : isCut
      ? "cut"
      : isInPieces
        ? isReadable
          ? "pieces"
          : "cut"
        : isReadable && !isIndexCut
          ? "none"
          : "sizes";
  return { ...found, problem, tracks };
}

export function getRepairedName(filename: string, fileType: Uint8Array) {
  const stem = filename.replace(/\.[^.\s]{1,5}$/, "").trim() || "video";
  const isQuickTime = readText(fileType, 8, 4) === "qt  ";
  return `${stem}-repaired.${isQuickTime ? "mov" : "mp4"}`;
}

/** Reads the finished file again. Only a file that passes is offered. */
async function checkRepair(
  blob: Blob,
  filename: string,
  statedSeconds: number,
  hadSound: boolean,
): Promise<Repair> {
  const boxes = await readFileBoxes(blob);
  const index = boxes.find((box) => box.type === "moov");
  const movie =
    index && parseMovie(await readBytes(blob, index.start, index.end));
  const video = movie?.tracks.find(isVideo);
  const isWhole =
    boxes.at(-1)?.statedEnd === blob.size &&
    movie?.tracks.every(
      ({ isComplete, samples }) =>
        isComplete &&
        samples.offsets.every(
          (offset, position) => offset + samples.sizes[position] <= blob.size,
        ),
    );
  const reader = video && getVideoReader(video);
  const bad =
    video && reader && isWhole
      ? await findBadPictures(
          blob,
          keepSamples(video.samples, (position) => position < 500),
          reader.lengthSize,
          () => true,
        )
      : new Set();
  if (!video || !isWhole || !video.samples.keys[0] || bad.size > 0) {
    throw new VideoRepairError(
      "The repaired video did not pass the final check, so it is not offered. The damage is too heavy for this tool.",
    );
  }
  const sound = movie?.tracks.find((track) => track.kind === "sound");
  return {
    blob,
    filename,
    frames: video.samples.offsets.length,
    seconds: getSeconds(video),
    statedSeconds,
    width: video.width,
    height: video.height,
    sound: sound ? "kept" : hadSound ? "lost" : "none",
    isHevc: videoCodecs[video.codec] === "hevc",
  };
}

/** Saves everything that the video's own index still leads to. */
export function repairWithOwnIndex(
  file: Blob,
  filename: string,
  { tracks, movie, fileType, statedSeconds }: Damage,
): Promise<Repair> {
  if (!movie || tracks.length === 0) {
    throw new VideoRepairError("This video has no usable index.");
  }
  return checkRepair(
    writeMovie({ file, fileType, movie, tracks }),
    getRepairedName(filename, fileType),
    statedSeconds,
    movie.tracks.some((track) => track.kind === "sound"),
  );
}

/** The most common length of a sample, in units of the track. */
function getUsualDuration(samples: Samples) {
  const counts = new Map<number, number>();
  for (const duration of samples.durations) {
    counts.set(duration, (counts.get(duration) ?? 0) + 1);
  }
  let usual = 0;
  let most = 0;
  counts.forEach((count, duration) => {
    if (duration > 0 && count > most) {
      usual = duration;
      most = count;
    }
  });
  return usual;
}

/** What a healthy video teaches about a damaged one from the same camera. */
export interface Reference {
  readonly movie: Movie;
  readonly fileType: Bytes;
  readonly video: Track;
  readonly reader: VideoReader;
  /** Only known when the pictures of the reference could be studied. */
  readonly habits?: Habits;
  readonly pictureDuration: number;
  readonly sound?: Track;
}

function createReference(movie: Movie, fileType: Bytes): Reference | undefined {
  const video = movie.tracks.find(
    (track) => isVideo(track) && getVideoReader(track),
  );
  const reader = video && getVideoReader(video);
  if (!video || !reader) return undefined;
  const pictureDuration =
    getUsualDuration(video.samples) || video.usualDuration;
  // Without any times the speed would be a guess.
  if (!pictureDuration) return undefined;
  return {
    movie,
    fileType,
    video,
    reader,
    pictureDuration,
    sound: movie.tracks.find((track) => track.kind === "sound"),
  };
}

export async function readReference(file: Blob): Promise<Reference> {
  const damage = await examineVideo(file);
  if (!["none", "pieces"].includes(damage.problem) || !damage.movie) {
    throw new VideoRepairError(
      "The second video is damaged too. Choose one that plays normally.",
    );
  }
  const reference = createReference(damage.movie, damage.fileType);
  if (!reference) {
    throw new VideoRepairError(
      "The second video does not use H.264 or H.265, the only formats that can be repaired this way. Choose a video from the camera that made the damaged one.",
    );
  }
  const { video, reader } = reference;
  return {
    ...reference,
    habits: await learnHabits(file, video.samples, reader),
  };
}

const commonFrameRates = [24, 25, 30, 50, 60, 100, 120, 200, 240];

/** Sound and picture are saved in turns, so one may be ahead by this much. */
const maxHeadStart = 2;

/**
 * The sound shows how long the recording really was. Phones vary their frame
 * rate, and the second video may have used another one. Gives the factor for
 * the length of a picture, or nothing when sound and picture do not fit.
 */
export function fitToSound(
  pictures: number,
  seconds: number,
  soundSeconds: number,
): number | undefined {
  if (Math.abs(soundSeconds - seconds) <= maxHeadStart) return 1;
  const ratio = soundSeconds / seconds;
  const rate = pictures / soundSeconds;
  const isUsual = commonFrameRates.some(
    (common) => Math.abs(rate / common - 1) < 0.02,
  );
  return isUsual || (ratio > 0.85 && ratio < 1.15) ? ratio : undefined;
}

/** Drops sound for which there is no picture any more. */
function limitLength(samples: Samples, length: number): Samples {
  if (samples.packed) return samples;
  let time = 0;
  return keepSamples(samples, (index) => {
    time += samples.durations[index];
    return time <= length;
  });
}

async function recoverSound(
  file: Blob,
  gaps: readonly Range[],
  { movie, sound }: Reference,
  progress: Progress,
): Promise<Samples | undefined> {
  if (!sound?.description) return undefined;
  if (isPackedCodec(sound.codec)) {
    const others = movie.tracks.some(
      (track) => track.kind === "other" && track.samples.offsets.length > 1,
    );
    const { packed } = sound.samples;
    const bytes = getPackedBytes(sound.description);
    return packed && bytes > 0 && !others
      ? takePackedSound(gaps, packed)
      : undefined;
  }
  const setup = findSetup(sound.description, "esds");
  const config = setup && findAacConfig(setup);
  if (!config) return undefined;
  const samples = await findAacFrames(
    file,
    gaps,
    config,
    getUsualDuration(sound.samples) || sound.usualDuration || 1024,
    progress,
  );
  // The sound must make up about as much of the data as in the good video.
  // Otherwise it was saved in another way, and what was found is chance.
  const others = movie.tracks.filter((track) => !isVideo(track));
  const usual = sum(others.flatMap((track) => track.samples.sizes));
  const share = usual ? sum(sound.samples.sizes) / usual : 1;
  // The last gap mostly holds a picture that was cut off, so it says nothing.
  const searched = sum(
    (gaps.length > 1 ? gaps.slice(0, -1) : gaps)
      .map(([start, end]) => end - start)
      .filter((size) => size <= maxSoundGapBytes),
  );
  return sum(samples.sizes) >= searched * share * 0.6 ? samples : undefined;
}

/** Finds the pictures and sound themselves and writes a new index for them. */
export async function repairWithReference(
  file: Blob,
  filename: string,
  damage: Damage,
  reference: Reference,
  progress: Progress = () => true,
): Promise<Repair> {
  const { reader, video, sound, movie } = reference;
  const isBorrowed = damage.movie !== movie;
  const [start, end] = damage.media;
  const { pictures, gaps } = await findPictures(
    file,
    start,
    end,
    reader,
    reference.habits ?? (await guessHabits(file, start, end, reader)),
    (share) => progress(share * 0.8),
  );
  if (pictures.length < 2) {
    throw new VideoRepairError(
      isBorrowed
        ? "No pictures were found that match the second video. Record a new short clip with the same camera and exactly the same settings (resolution, frame rate, H.264 or HEVC), and use that. If you already did, the pictures were never saved to this file."
        : "The index is damaged and no intact pictures were found. Copy or download the file again if you can.",
    );
  }

  const soundSamples = await recoverSound(file, gaps, reference, (share) =>
    progress(0.8 + share * 0.2),
  );
  const seconds =
    (pictures.length * reference.pictureDuration) / video.timescale;
  const ratio =
    sound && soundSamples
      ? fitToSound(
          pictures.length,
          seconds,
          sum(soundSamples.durations) / sound.timescale,
        )
      : undefined;
  const { samples, delay } = timePictures(
    pictures,
    reader,
    reference.pictureDuration * (ratio ?? 1),
  );
  const tracks: OutputTrack[] = [{ track: video, samples, startTime: delay }];
  if (sound && soundSamples && ratio !== undefined) {
    tracks.push({
      track: sound,
      samples: limitLength(soundSamples, seconds * ratio * sound.timescale),
    });
  }
  const fileType =
    damage.fileType === defaultFileType ? reference.fileType : damage.fileType;
  return checkRepair(
    writeMovie({ file, fileType, movie, tracks, isBorrowed }),
    getRepairedName(filename, fileType),
    damage.statedSeconds,
    // A damaged index may have lost its entry about the sound.
    sound !== undefined || !isBorrowed,
  );
}

/** A damaged index can still hold the setup that a second video would give. */
export function getOwnReference(damage: Damage): Reference | undefined {
  return damage.movie && createReference(damage.movie, damage.fileType);
}

/**
 * Decodes key pictures without tolerating errors. A second video made with
 * other settings gives an index that looks right, but no picture.
 */
export function getPictureCheckArguments(
  videoPath: string,
  picturePath: string,
): string[] {
  return [
    "-err_detect",
    "explode",
    "-xerror",
    "-skip_frame",
    "nokey",
    "-t",
    "30",
    "-i",
    videoPath,
    "-map",
    "0:v:0",
    "-frames:v",
    "3",
    "-vf",
    "scale=64:36",
    "-f",
    "rawvideo",
    picturePath,
  ];
}

export { StoppedError };
