export const maxVoiceMemoBytes = 200 * 1024 * 1024;

const maxHeaderBytes = 32 * 1024 * 1024;
const maxWavBytes = 600 * 1024 * 1024;

/** One track of a QuickTime or M4A file. */
export interface MovieTrack {
  /** Position in the file, which is also how the engine numbers it. */
  readonly index: number;
  readonly enabled: boolean;
  /** Tracks that share a group are versions of the same sound. 0 is no group. */
  readonly alternateGroup: number;
  readonly isAudio: boolean;
  /** Four-letter format code, such as "mp4a" or "apac". */
  readonly format: string;
  readonly seconds: number;
}

export class VoiceMemoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VoiceMemoError";
  }
}

const damagedMessage =
  "This recording is damaged or was not saved completely. Share it from Voice Memos again and choose the new copy.";

function readCode(view: DataView, offset: number) {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

interface Box {
  readonly type: string;
  readonly start: number;
  readonly end: number;
}

function listBoxes(view: DataView, start: number, end: number): Box[] {
  const boxes: Box[] = [];
  let offset = start;
  while (offset + 8 <= end) {
    let size = view.getUint32(offset);
    let header = 8;
    if (size === 1 && offset + 16 <= end) {
      size = Number(view.getBigUint64(offset + 8));
      header = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < header || offset + size > end) break;
    boxes.push({
      type: readCode(view, offset + 4),
      start: offset + header,
      end: offset + size,
    });
    offset += size;
  }
  return boxes;
}

function findBox(view: DataView, parent: Box, ...path: string[]) {
  let box: Box | undefined = parent;
  for (const type of path) {
    if (!box) return undefined;
    box = listBoxes(view, box.start, box.end).find(
      (child) => child.type === type,
    );
  }
  return box;
}

function readTrack(view: DataView, trak: Box, index: number): MovieTrack {
  const header = findBox(view, trak, "tkhd");
  const handler = findBox(view, trak, "mdia", "hdlr");
  const media = findBox(view, trak, "mdia", "mdhd");
  const description = findBox(view, trak, "mdia", "minf", "stbl", "stsd");

  let enabled = false;
  let alternateGroup = 0;
  if (header) {
    // Version 1 stores its times and duration in 64 bits.
    const groupOffset =
      header.start + (view.getUint8(header.start) === 1 ? 46 : 34);
    enabled = (view.getUint8(header.start + 3) & 1) === 1;
    alternateGroup =
      groupOffset + 2 <= header.end ? view.getUint16(groupOffset) : 0;
  }

  let seconds = 0;
  if (media) {
    const isLong = view.getUint8(media.start) === 1;
    const timescale = view.getUint32(media.start + (isLong ? 20 : 12));
    const duration = isLong
      ? Number(view.getBigUint64(media.start + 24))
      : view.getUint32(media.start + 16);
    seconds = timescale > 0 ? duration / timescale : 0;
  }

  return {
    index,
    enabled,
    alternateGroup,
    isAudio:
      handler !== undefined && readCode(view, handler.start + 8) === "soun",
    format:
      description && description.start + 16 <= description.end
        ? readCode(view, description.start + 12)
        : "",
    seconds,
  };
}

/** Reads the track list from the content of a "moov" box. */
export function parseMovieHeader(data: Uint8Array): MovieTrack[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  try {
    return listBoxes(view, 0, data.length)
      .filter((box) => box.type === "trak")
      .map((box, index) => readTrack(view, box, index));
  } catch (error) {
    if (error instanceof RangeError) throw new VoiceMemoError(damagedMessage);
    throw error;
  }
}

/** Finds the track list without reading the recording itself. */
export async function readTracks(file: Blob): Promise<MovieTrack[]> {
  if (file.size === 0) {
    throw new VoiceMemoError(
      "This file is empty. Share the recording from Voice Memos again and choose the new copy.",
    );
  }
  let offset = 0;
  let isFirst = true;
  while (offset + 8 <= file.size) {
    const head = new DataView(
      await file.slice(offset, offset + 16).arrayBuffer(),
    );
    const type = readCode(head, 4);
    if (isFirst && !/^(ftyp|moov|mdat|wide|free|skip)$/.test(type)) {
      throw new VoiceMemoError(
        "This is not an iPhone voice memo. Choose a .qta or .m4a file.",
      );
    }
    isFirst = false;

    let size = head.getUint32(0);
    let header = 8;
    if (size === 1 && head.byteLength === 16) {
      size = Number(head.getBigUint64(8));
      header = 16;
    } else if (size === 0) {
      size = file.size - offset;
    }
    if (size < header || offset + size > file.size) break;
    if (type === "moov") {
      if (size > maxHeaderBytes) break;
      const content = file.slice(offset + header, offset + size);
      return parseMovieHeader(new Uint8Array(await content.arrayBuffer()));
    }
    offset += size;
  }
  throw new VoiceMemoError(damagedMessage);
}

// Apple's spatial audio format, which only Apple devices can play.
const spatialFormat = "apac";
const copyableFormats = new Set(["mp4a", "alac"]);

export interface VoiceMemo {
  /** What an iPhone plays: one version of every layer. */
  readonly layers: readonly MovieTrack[];
  readonly seconds: number;
  /** True when a spatial version exists and is left out. */
  readonly hasSpatialAudio: boolean;
}

/**
 * A memo can hold the same sound twice (a spatial and a stereo version, which
 * share a group) and several layers that play together.
 */
export function describeVoiceMemo(tracks: readonly MovieTrack[]): VoiceMemo {
  const audio = tracks.filter((track) => track.isAudio);
  const readable = audio.filter(
    (track) => track.format !== "" && track.format !== spatialFormat,
  );
  const hasSpatialAudio = readable.length < audio.length;
  if (readable.length === 0) {
    throw new VoiceMemoError(
      hasSpatialAudio
        ? "This memo holds only Apple spatial audio, which other devices cannot read. Open it in QuickTime Player on a Mac, choose File, Export As, Audio Only, and use that copy."
        : "There is no sound in this file. Choose a .qta or .m4a voice memo.",
    );
  }

  const layers: MovieTrack[] = [];
  const doneGroups = new Set<number>();
  for (const track of readable) {
    const group = track.alternateGroup;
    if (group === 0) {
      if (track.enabled) layers.push(track);
    } else if (!doneGroups.has(group)) {
      doneGroups.add(group);
      const versions = readable.filter((item) => item.alternateGroup === group);
      layers.push(versions.find((item) => item.enabled) ?? track);
    }
  }
  // Without an enabled track, the readable one is the fallback of another.
  if (layers.length === 0) layers.push(readable[0]);

  return {
    layers,
    seconds: Math.max(...layers.map((track) => track.seconds)),
    hasSpatialAudio,
  };
}

export const audioFormats = [
  {
    id: "mp3",
    label: "MP3",
    description: "Plays everywhere",
    mimeType: "audio/mpeg",
  },
  {
    id: "m4a",
    label: "M4A",
    description: "Original quality",
    mimeType: "audio/mp4",
  },
  {
    id: "wav",
    label: "WAV",
    description: "For editing, large file",
    mimeType: "audio/wav",
  },
] as const;

export type AudioFormat = (typeof audioFormats)[number]["id"];

/** True when the sound can move to an M4A file without being encoded again. */
export function canCopyToM4a(layers: readonly MovieTrack[]) {
  return layers.length === 1 && copyableFormats.has(layers[0].format);
}

export function getFormatError(format: AudioFormat, seconds: number) {
  // 48,000 samples a second, two bytes each, in stereo.
  return format === "wav" && seconds * 48_000 * 4 > maxWavBytes
    ? "A WAV file of this length would be too large for the browser. Choose MP3 or M4A."
    : undefined;
}

export function getConversionArguments(
  inputPath: string,
  outputPath: string,
  layers: readonly MovieTrack[],
  format: AudioFormat,
): string[] {
  // Each layer reads the file on its own. Mixing two tracks of one input stops
  // when the shorter one ends. The resampler fills the gap before a late layer.
  const input = layers.flatMap(() => ["-i", inputPath]);
  const mix = [
    ...layers.map(
      (track, position) =>
        `[${position}:${track.index}]aresample=async=1:first_pts=0[layer${position}]`,
    ),
    `${layers.map((_, position) => `[layer${position}]`).join("")}amix=inputs=${layers.length}:duration=longest:normalize=0,alimiter=level=0[mix]`,
  ].join(";");
  const source =
    layers.length === 1
      ? ["-map", `0:${layers[0].index}`]
      : ["-filter_complex", mix, "-map", "[mix]"];
  const codec = {
    mp3: ["-c:a", "libmp3lame", "-q:a", "2", "-f", "mp3"],
    m4a: canCopyToM4a(layers)
      ? ["-c:a", "copy", "-movflags", "+faststart", "-f", "ipod"]
      : [
          "-c:a",
          "aac",
          "-b:a",
          "192k",
          "-movflags",
          "+faststart",
          "-f",
          "ipod",
        ],
    wav: ["-c:a", "pcm_s16le", "-f", "wav"],
  }[format];
  return [...input, ...source, "-map_metadata", "-1", ...codec, outputPath];
}

export function getAudioFilename(filename: string, format: AudioFormat) {
  const stem = filename.replace(/\.(qta|m4a|mov|mp4)$/i, "").trim();
  return `${stem || "voice-memo"}.${format}`;
}
