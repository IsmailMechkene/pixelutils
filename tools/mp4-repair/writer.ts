import {
  concat,
  makeBox,
  readBoxes,
  rebuildBox,
  uint32,
  viewOf,
  type Bytes,
} from "./boxes";
import { sum, type Movie, type Samples, type Track } from "./movie";

/** Collapses equal neighbours into rows of "how many, which value". */
function countRepeats(values: readonly number[]): number[] {
  const rows: number[] = [];
  for (const value of values) {
    if (rows.length > 0 && rows[rows.length - 1] === value) {
      rows[rows.length - 2] += 1;
    } else {
      rows.push(1, value);
    }
  }
  return rows;
}

/** A table box: version and flags, the number of rows, the rows. */
function makeTable(
  type: string,
  values: readonly number[],
  width: number,
  version = 0,
) {
  const data = new Uint8Array(8 + values.length * 4);
  const view = viewOf(data);
  data[0] = version;
  view.setUint32(4, values.length / width);
  values.forEach((value, index) => view.setUint32(8 + index * 4, value));
  return makeBox(type, data);
}

function makeChunks(samples: Samples) {
  const offsets: number[] = [];
  const counts: number[] = [];
  const descriptions: number[] = [];
  samples.offsets.forEach((offset, index) => {
    const isNext =
      !samples.packed &&
      index > 0 &&
      offset === samples.offsets[index - 1] + samples.sizes[index - 1] &&
      samples.descriptions[index] === samples.descriptions[index - 1];
    if (isNext) {
      counts[counts.length - 1] += 1;
    } else {
      offsets.push(offset);
      counts.push(
        samples.packed ? samples.sizes[index] / samples.packed.bytes : 1,
      );
      descriptions.push(samples.descriptions[index]);
    }
  });
  const layout: number[] = [];
  counts.forEach((count, index) => {
    if (
      index === 0 ||
      count !== counts[index - 1] ||
      descriptions[index] !== descriptions[index - 1]
    ) {
      layout.push(index + 1, count, descriptions[index]);
    }
  });
  return { offsets, layout, counts };
}

/** Builds the lists that tell a player where every sample is and when. */
function makeSampleTable(
  samples: Samples,
  setup: Uint8Array,
  shift: number,
  needsLongOffsets: boolean,
): Bytes {
  const { offsets, layout, counts } = makeChunks(samples);
  const { packed } = samples;
  const moved = offsets.map((offset) => offset + shift);
  const parts = [
    setup,
    packed
      ? makeTable("stts", [sum(counts), packed.duration], 2)
      : makeTable("stts", countRepeats(samples.durations), 2),
  ];
  if (samples.shifts.some((value) => value !== 0)) {
    const hasNegative = samples.shifts.some((value) => value < 0);
    parts.push(
      makeTable("ctts", countRepeats(samples.shifts), 2, hasNegative ? 1 : 0),
    );
  }
  if (samples.keys.includes(false)) {
    const keys: number[] = [];
    samples.keys.forEach((isKey, index) => {
      if (isKey) keys.push(index + 1);
    });
    parts.push(makeTable("stss", keys, 1));
  }
  parts.push(
    makeTable("stsc", layout, 3),
    packed
      ? makeBox("stsz", uint32(0, packed.statedSize, sum(counts)))
      : makeBox(
          "stsz",
          uint32(0, 0, samples.sizes.length),
          makeList(samples.sizes),
        ),
    needsLongOffsets
      ? makeTable(
          "co64",
          moved.flatMap((offset) => [Math.floor(offset / 2 ** 32), offset]),
          2,
        )
      : makeTable("stco", moved, 1),
  );
  return makeBox("stbl", ...parts);
}

function makeList(values: readonly number[]) {
  const data = new Uint8Array(values.length * 4);
  const view = viewOf(data);
  values.forEach((value, index) => view.setUint32(index * 4, value));
  return data;
}

const largest32 = 0xffffffff;

/** Copies a header box with a new length, and without dates when asked. */
function setDuration(
  box: Bytes,
  positions: readonly [short: number, long: number],
  duration: number,
  dropDates: boolean,
) {
  const copy = box.slice();
  const view = viewOf(copy);
  const isLong = copy[8] === 1;
  if (isLong) {
    view.setUint32(positions[1], Math.floor(duration / 2 ** 32));
    view.setUint32(positions[1] + 4, duration);
  } else {
    view.setUint32(positions[0], Math.min(duration, largest32));
  }
  if (dropDates) copy.fill(0, 12, isLong ? 28 : 20);
  return copy;
}

interface Edit {
  duration: number;
  /** Where in the track this part starts, or -1 for a pause. */
  readonly mediaTime: number;
  readonly rate: number;
}

function readEdits(box: Uint8Array): Edit[] {
  const list = readBoxes(box, 8).find((child) => child.type === "elst");
  if (!list || list.end - list.start < 16) return [];
  const view = viewOf(box.subarray(list.start, list.end));
  const isLong = view.getUint8(8) === 1;
  const width = isLong ? 20 : 12;
  const count = Math.min(
    view.getUint32(12),
    Math.floor((view.byteLength - 16) / width),
    1000,
  );
  return Array.from({ length: count }, (_, index) => {
    const start = 16 + index * width;
    return isLong
      ? {
          duration: view.getUint32(start) * 2 ** 32 + view.getUint32(start + 4),
          mediaTime:
            view.getInt32(start + 8) * 2 ** 32 + view.getUint32(start + 12),
          rate: view.getUint32(start + 16),
        }
      : {
          duration: view.getUint32(start),
          mediaTime: view.getInt32(start + 4),
          rate: view.getUint32(start + 8),
        };
  });
}

/** Makes the parts to be shown fit the length that is really there. */
function fitEdits(
  edits: readonly Edit[],
  mediaDuration: number,
  scale: number,
): Edit[] {
  const parts = edits.filter((edit) => edit.mediaTime >= 0);
  const available = (edit: Edit) =>
    Math.max(0, Math.round((mediaDuration - edit.mediaTime) * scale));
  return edits
    .map((edit) => {
      if (edit.mediaTime < 0) return edit;
      const rest = available(edit);
      const isOnly = parts.length === 1;
      return {
        ...edit,
        duration: isOnly ? rest : Math.min(edit.duration, rest),
      };
    })
    .filter((edit) => edit.duration > 0);
}

export interface OutputTrack {
  readonly track: Track;
  readonly samples: Samples;
  /** Replaces the start time given in the track, in units of the track. */
  readonly startTime?: number;
}

function makeTrack(
  { track, samples, startTime }: OutputTrack,
  movie: Movie,
  shift: number,
  needsLongOffsets: boolean,
  isBorrowed: boolean,
) {
  const mediaDuration = sum(samples.durations);
  const scale = movie.timescale / (track.timescale || 1);
  const oldEdits = readBoxes(track.box, 8).find((box) => box.type === "edts");
  const edits = fitEdits(
    startTime !== undefined
      ? [{ duration: 1, mediaTime: startTime, rate: 0x10000 }]
      : oldEdits
        ? readEdits(track.box.subarray(oldEdits.start, oldEdits.end))
        : [],
    mediaDuration,
    scale,
  );
  const duration = edits.length
    ? sum(edits.map((edit) => edit.duration))
    : Math.round(mediaDuration * scale);
  const editBox = makeBox(
    "edts",
    makeTable(
      "elst",
      edits.flatMap((edit) => [
        Math.min(edit.duration, largest32),
        edit.mediaTime,
        edit.rate,
      ]),
      3,
    ),
  );

  const change = (type: string, child: Bytes): readonly Uint8Array[] => {
    if (type === "tkhd") {
      const header = setDuration(child, [28, 36], duration, isBorrowed);
      return edits.length ? [header, editBox] : [header];
    }
    if (type === "mdhd") {
      return [setDuration(child, [24, 32], mediaDuration, isBorrowed)];
    }
    if (type === "mdia" || type === "minf") return [rebuildBox(child, change)];
    if (type === "stbl") {
      const setup = readBoxes(child, 8).find((box) => box.type === "stsd");
      return [
        makeSampleTable(
          samples,
          setup ? child.subarray(setup.start, setup.end) : new Uint8Array(0),
          shift,
          needsLongOffsets,
        ),
      ];
    }
    if (type === "edts") return [];
    // Links to other tracks and notes about the borrowed video do not apply.
    if (isBorrowed && ["tref", "udta", "meta", "uuid"].includes(type)) {
      return [];
    }
    return [child];
  };
  return { box: rebuildBox(track.box, change), duration };
}

function makeMovie(
  movie: Movie,
  tracks: readonly OutputTrack[],
  shift: number,
  needsLongOffsets: boolean,
  isBorrowed: boolean,
) {
  const made = new Map(
    tracks.map((output) => [
      output.track.box,
      makeTrack(output, movie, shift, needsLongOffsets, isBorrowed),
    ]),
  );
  const duration = Math.max(
    0,
    ...Array.from(made.values(), (track) => track.duration),
  );
  const others = readBoxes(movie.box, 8)
    .filter((box) =>
      isBorrowed
        ? box.type === "mvhd"
        : !["trak", "mvex", "sidx"].includes(box.type),
    )
    .map((box) => ({
      type: box.type,
      data: movie.box.subarray(box.start, box.end) as Bytes,
    }));
  return makeBox(
    "moov",
    ...others
      .filter((box) => box.type === "mvhd")
      .map((box) => setDuration(box.data, [24, 32], duration, isBorrowed)),
    ...Array.from(made.values(), (track) => track.box),
    ...others.filter((box) => box.type !== "mvhd").map((box) => box.data),
  );
}

/**
 * Puts a new index in front of the recorded data. The data itself is a slice
 * of the damaged file, so nothing large is copied into memory.
 */
export function writeMovie({
  file,
  fileType,
  movie,
  tracks,
  isBorrowed = false,
}: {
  readonly file: Blob;
  /** The `ftyp` box to start with. */
  readonly fileType: Uint8Array;
  readonly movie: Movie;
  readonly tracks: readonly OutputTrack[];
  /** The index was taken from another recording, so its dates are wrong. */
  readonly isBorrowed?: boolean;
}): Blob {
  let start = Infinity;
  let end = 0;
  for (const { samples } of tracks) {
    for (let index = 0; index < samples.offsets.length; index += 1) {
      start = Math.min(start, samples.offsets[index]);
      end = Math.max(end, samples.offsets[index] + samples.sizes[index]);
    }
  }
  const dataSize = end - start;
  const mediaHeader =
    dataSize + 8 > largest32
      ? concat([
          uint32(1),
          Uint8Array.from("mdat", (letter) => letter.charCodeAt(0)),
          uint32(Math.floor((dataSize + 16) / 2 ** 32), dataSize + 16),
        ])
      : concat([
          uint32(dataSize + 8),
          Uint8Array.from("mdat", (letter) => letter.charCodeAt(0)),
        ]);
  const build = (shift: number, needsLongOffsets: boolean) =>
    makeMovie(movie, tracks, shift, needsLongOffsets, isBorrowed);
  // Its size does not depend on the offsets, so a first draft gives the shift.
  const draft = build(0, false).length + fileType.length + mediaHeader.length;
  const needsLongOffsets = draft + dataSize > largest32;
  const headerSize = needsLongOffsets
    ? build(0, true).length + fileType.length + mediaHeader.length
    : draft;
  return new Blob(
    [
      fileType as Bytes,
      build(headerSize - start, needsLongOffsets),
      mediaHeader,
      file.slice(start, end),
    ],
    { type: "video/mp4" },
  );
}
