import { getAacFrameLength, type AacConfig } from "./aac";
import { FileWindow } from "./file-window";
import {
  addSample,
  createSamples,
  type PackedSound,
  type Samples,
} from "./movie";
import { unitSampleBytes, type UnitInfo, type VideoReader } from "./nal";

/**
 * Finds the pictures in recorded data without an index. Every picture is a
 * chain of units that state their length, so one leads to the next. Between
 * the chains lies sound or other data, which has to be searched through.
 */

export interface Picture {
  readonly start: number;
  readonly end: number;
  readonly isKey: boolean;
  readonly isReset: boolean;
  readonly order?: number;
  readonly count?: number;
  readonly isReference?: boolean;
  /** What kind of unit it starts with. */
  readonly opener: number;
  /** Some cameras fill up units with zeros. In most videos that never occurs. */
  readonly hasPadding: boolean;
}

/** What pictures of this camera have in common, learned from a good video. */
export interface Habits {
  readonly openers?: ReadonlySet<number>;
  /** The count of pictures goes up strictly by the rules. */
  readonly hasExactCount: boolean;
  readonly hasPadding: boolean;
  readonly maxPictureBytes: number;
  /** The longest stretch of sound or other data between two pictures. */
  readonly maxGapBytes: number;
}

export const unknownHabits: Habits = {
  hasExactCount: false,
  hasPadding: true,
  maxPictureBytes: 32 * 1024 * 1024,
  maxGapBytes: 2 * 1024 * 1024,
};

export type Range = readonly [start: number, end: number];

/** Called now and then with the share that is done. False stops the work. */
export type Progress = (share: number) => boolean;

export class StoppedError extends Error {}

const maxUnitsPerPicture = 2000;
/** How far to search before starting again without the earlier pictures. */
const searchStepBytes = 8 * 1024 * 1024;

export const maxPictures = 5_000_000;

function readLength(data: Uint8Array, offset: number, size: number) {
  let length = 0;
  for (let index = 0; index < size; index += 1) {
    length = length * 256 + data[offset + index];
  }
  return length;
}

/**
 * The first byte tells what a unit is. H.265 has many kinds of pictures, some
 * of them rare, so they all count as one.
 */
const getOpener = (reader: VideoReader, header: number) =>
  reader.codec === "hevc" && header < 64 ? 0 : header;

async function readPicture(
  window: FileWindow,
  reader: VideoReader,
  habits: Habits,
  start: number,
  limit: number,
): Promise<Picture | undefined> {
  const { lengthSize } = reader;
  let opener = 0;
  let hasPadding = false;
  let position = start;
  let first: UnitInfo | undefined;
  let isRecovery = false;
  let isKey = false;
  let isWhole = false;
  let half: number | undefined;

  for (let index = 0; index < maxUnitsPerPicture; index += 1) {
    const data = await window.read(position, lengthSize + unitSampleBytes);
    if (data.length <= lengthSize) break;
    const length = readLength(data, 0, lengthSize);
    const end = position + lengthSize + length;
    if (length < 1 || end - start > habits.maxPictureBytes || end > limit)
      break;
    const unit = reader.inspect(
      data.subarray(lengthSize, lengthSize + length),
      length,
    );
    if (!unit) break;
    if ((await window.read(end - 1, 1))[0] === 0) {
      if (!habits.hasPadding) break;
      hasPadding = true;
    }
    if (index === 0) opener = getOpener(reader, data[lengthSize]);
    if (unit.role === "picture") {
      if (!first) {
        if (!unit.isStart) return undefined;
        first = unit;
        half = unit.half;
        isKey = Boolean(unit.isKey || (isRecovery && unit.isRecovery));
        isWhole = !half;
      } else if (unit.isStart) {
        // The other half of an interlaced picture belongs to the same one.
        if (isWhole || unit.half === half || unit.count !== first.count) break;
        isWhole = true;
      }
    } else if (first && unit.role === "before") {
      // Between the halves of an interlaced picture this is no new picture,
      // so look one step ahead before ending it.
      if (isWhole) break;
    } else if (!first && unit.role === "after") {
      return undefined;
    }
    isRecovery ||= unit.isRecovery === true;
    position = end;
  }
  if (!first) return undefined;
  return {
    start,
    end: position,
    isKey,
    isReset: first.isReset === true,
    order: first.order,
    count: first.count,
    isReference: first.isReference,
    opener,
    hasPadding,
  };
}

/** The shorter way round from one wrapped number to another. */
function getStep(from: number, to: number, range: number) {
  const step = (((to - from) % range) + range) % range;
  return step > range / 2 ? step - range : step;
}

/** Whether a picture can come right after another in the same recording. */
function follows(
  reader: VideoReader,
  habits: Habits,
  previous: Picture | undefined,
  next: Picture,
): boolean {
  if (habits.openers && !habits.openers.has(next.opener)) return false;
  if (next.isKey) return true;
  if (!previous) return false;
  if (reader.countRange && next.count !== undefined) {
    const step = getStep(previous.count ?? 0, next.count, reader.countRange);
    return habits.hasExactCount
      ? step === (previous.isReference ? 1 : 0)
      : step >= 0 && step <= 2;
  }
  if (reader.orderRange && next.order !== undefined) {
    const step = getStep(previous.order ?? 0, next.order, reader.orderRange);
    return step !== 0 && Math.abs(step) <= 40;
  }
  return true;
}

/** Quick test that throws out almost every wrong position at once. */
function mayStart(
  data: Uint8Array,
  offset: number,
  reader: VideoReader,
  { openers, maxPictureBytes }: Habits,
): boolean {
  const { lengthSize } = reader;
  const length = readLength(data, offset, lengthSize);
  if (length < 2 || length > maxPictureBytes) return false;
  const header = data[offset + lengthSize];
  if (header & 0x80) return false;
  if (openers && !openers.has(getOpener(reader, header))) return false;
  const info = reader.inspect(
    data.subarray(
      offset + lengthSize,
      offset + lengthSize + Math.min(length, unitSampleBytes),
    ),
    length,
  );
  return (
    info !== undefined &&
    info.role !== "after" &&
    (info.role !== "picture" || info.isStart === true)
  );
}

async function findCandidate(
  window: FileWindow,
  reader: VideoReader,
  habits: Habits,
  start: number,
  limit: number,
): Promise<number> {
  const needed = reader.lengthSize + unitSampleBytes;
  for (let position = start; position < limit;) {
    const data = await window.read(position, 256 * 1024);
    const last = Math.min(
      limit - position,
      position + data.length >= limit ? data.length - 5 : data.length - needed,
    );
    for (let offset = 0; offset < last; offset += 1) {
      // A length starts with a zero in all but gigantic units.
      if (reader.lengthSize === 4) {
        if (data[offset] > 1) continue;
        // Skips empty stretches, which can be gigabytes long, quickly.
        if (!data[offset + 1] && !data[offset + 2] && !data[offset + 3]) {
          continue;
        }
      }
      if (mayStart(data, offset, reader, habits)) return position + offset;
    }
    if (last <= 0) break;
    position += last;
  }
  return limit;
}

const isShare = (part: number, total: number, share: number) =>
  total > 0 && part / total >= share;

/** Sums up what a list of pictures shows. A few of them may be mistakes. */
function sumUpHabits(
  reader: VideoReader,
  pictures: readonly Picture[],
): Habits {
  if (pictures.length < 10) return unknownHabits;
  const openers = new Map<number, number>();
  const gaps: number[] = [];
  let exact = 0;
  let counted = 0;
  pictures.forEach((picture, index) => {
    // Key pictures are rare, but hard to mistake.
    const weight = picture.isKey ? pictures.length : 1;
    openers.set(picture.opener, (openers.get(picture.opener) ?? 0) + weight);
    const previous = pictures[index - 1];
    if (!previous) return;
    gaps.push(picture.start - previous.end);
    if (picture.isKey) return;
    counted += 1;
    if (
      follows(
        reader,
        { ...unknownHabits, hasExactCount: true },
        previous,
        picture,
      )
    ) {
      exact += 1;
    }
  });
  const sizes = pictures.map((picture) => picture.end - picture.start);
  const usual = (values: number[]) =>
    values.sort((a, b) => a - b)[Math.floor(values.length * 0.95)] ?? 0;
  const padded = pictures.filter((picture) => picture.hasPadding).length;
  return {
    openers: new Set(
      Array.from(openers)
        .filter(([, count]) => isShare(count, pictures.length, 0.03))
        .map(([opener]) => opener),
    ),
    hasExactCount: reader.countRange > 0 && isShare(exact, counted, 0.8),
    hasPadding: isShare(padded, pictures.length, 0.03),
    // The damaged video may show a busier scene than the good one.
    maxPictureBytes: Math.max(usual(sizes) * 10, 1024 * 1024),
    maxGapBytes: Math.min(
      Math.max(usual(gaps) * 6, 256 * 1024),
      searchStepBytes,
    ),
  };
}

const studiedPictures = 300;

/** Studies the first pictures of a video whose index is intact. */
export async function learnHabits(
  file: Blob,
  samples: Samples,
  reader: VideoReader,
): Promise<Habits> {
  const window = new FileWindow(file);
  const pictures: Picture[] = [];
  const count = Math.min(samples.offsets.length, studiedPictures);
  for (let index = 0; index < count; index += 1) {
    const start = samples.offsets[index];
    const end = start + samples.sizes[index];
    const picture = await readPicture(
      window,
      reader,
      unknownHabits,
      start,
      end,
    );
    // This video follows other rules than the ones known here.
    if (!picture || picture.end !== end) return unknownHabits;
    pictures.push(picture);
  }
  return sumUpHabits(reader, pictures);
}

/** Studies damaged data itself, for when there is no good video. */
export async function guessHabits(
  file: Blob,
  start: number,
  end: number,
  reader: VideoReader,
): Promise<Habits> {
  const sample = Math.min(end, start + 64 * 1024 * 1024);
  const found = await findPictures(file, start, sample, reader, unknownHabits);
  return sumUpHabits(reader, found.pictures);
}

export interface FoundPictures {
  readonly pictures: readonly Picture[];
  /** The stretches between the pictures, where the sound is. */
  readonly gaps: readonly Range[];
}

export async function findPictures(
  file: Blob,
  start: number,
  end: number,
  reader: VideoReader,
  habits: Habits,
  progress: Progress = () => true,
): Promise<FoundPictures> {
  const window = new FileWindow(file);
  const pictures: Picture[] = [];
  const gaps: Range[] = [];
  let previous: Picture | undefined;
  let position = start;
  let gapStart = start;
  let steps = 0;

  /** The next picture after a gap that continues the recording. */
  const findNext = async (from: number, limit: number, before?: Picture) => {
    let last = before;
    for (let place = from; place < limit;) {
      place = await findCandidate(window, reader, habits, place, limit);
      if (place >= limit) break;
      const picture = await readPicture(window, reader, habits, place, end);
      if (picture) {
        if (follows(reader, habits, last, picture)) return picture;
        // Two pictures in a row that belong together, but not to the last one:
        // some are missing. Only a key picture can start again from here.
        const after = await readPicture(
          window,
          reader,
          habits,
          picture.end,
          end,
        );
        if (after && follows(reader, habits, picture, after)) last = undefined;
      }
      place += 1;
    }
    return undefined;
  };

  let expected: Picture | undefined;
  while (position < end && pictures.length < maxPictures) {
    steps += 1;
    if (steps % 200 === 0 && !progress((position - start) / (end - start))) {
      throw new StoppedError();
    }
    let picture =
      expected ?? (await readPicture(window, reader, habits, position, end));
    const isAdjacent = !expected && picture !== undefined;
    expected = undefined;
    if (!picture || !follows(reader, habits, previous, picture)) {
      const limit = Math.min(end, position + searchStepBytes);
      picture = await findNext(position, limit, previous);
      if (!picture) {
        // Nothing continues here. Start again at the next complete picture.
        previous = undefined;
        position = limit;
        continue;
      }
    }
    if (!isAdjacent) {
      // Sound can look like a picture by accident. Then nothing follows it.
      const after = await readPicture(window, reader, habits, picture.end, end);
      if (!after || !follows(reader, habits, picture, after)) {
        const limit = Math.min(end, picture.end + habits.maxGapBytes);
        const next = await findNext(picture.end, limit, picture);
        if (!next) {
          position = picture.start + 1;
          continue;
        }
        expected = next;
      }
    }
    if (picture.start > gapStart) gaps.push([gapStart, picture.start]);
    pictures.push(picture);
    previous = picture;
    position = picture.end;
    gapStart = picture.end;
  }
  if (gapStart < end) gaps.push([gapStart, end]);
  return { pictures, gaps };
}

/** How many pictures a decoder may hold back at most. */
const maxDelay = 16;

/** Turns found pictures into a list with times, one `duration` apart. */
export function timePictures(
  pictures: readonly Picture[],
  reader: VideoReader,
  duration: number,
): { samples: Samples; delay: number } {
  const orders: { index: number; round: number; order: number }[] = [];
  let round = 0;
  let last = 0;
  pictures.forEach((picture, index) => {
    if (picture.isReset || index === 0) {
      round += 1;
      last = picture.order ?? 0;
    } else {
      last += getStep(last, picture.order ?? 0, reader.orderRange || 1);
    }
    orders.push({ index, round, order: last });
  });
  let ranks = pictures.map((_, index) => index);
  if (reader.orderRange) {
    orders
      .sort(
        (a, b) => a.round - b.round || a.order - b.order || a.index - b.index,
      )
      .forEach((item, rank) => {
        ranks[item.index] = rank;
      });
  }
  let delay = 0;
  ranks.forEach((rank, index) => {
    delay = Math.max(delay, index - rank);
  });
  if (delay > maxDelay) {
    delay = 0;
    ranks = ranks.map((_, index) => index);
  }
  const samples = createSamples();
  const timeOf = (index: number) => Math.round(index * duration);
  pictures.forEach((picture, index) => {
    addSample(
      samples,
      picture.start,
      picture.end - picture.start,
      timeOf(index + 1) - timeOf(index),
      timeOf(ranks[index] + delay) - timeOf(index),
      picture.isKey,
    );
  });
  return { samples, delay: timeOf(delay) };
}

/** Longer stretches are damage, not sound between two pictures. */
export const maxSoundGapBytes = 4 * 1024 * 1024;
const maxSeparatorBytes = 32;

/** How far a frame is from the end of the one before, or from the picture. */
type Leads = Map<number, number>;

function readGap(
  sound: Uint8Array,
  config: AacConfig,
  usualLeads: ReadonlySet<number> | undefined,
  onFrame: (position: number, size: number, lead: number) => void,
) {
  // One frame could be a coincidence. Another one close by, or the end of the
  // gap, confirms it. GoPro cameras put 16 bytes between any two.
  const isConfirmed = (from: number) => {
    if (from + maxSeparatorBytes >= sound.length) return true;
    for (let lead = 0; lead <= maxSeparatorBytes; lead += 1) {
      if (getAacFrameLength(sound, from + lead, config) > 0) return true;
    }
    return false;
  };
  let end = 0;
  for (let position = 0; position + 2 < sound.length;) {
    const size = getAacFrameLength(sound, position, config);
    const lead = position - end;
    if (size > 0 && (usualLeads?.has(lead) || isConfirmed(position + size))) {
      onFrame(position, size, lead);
      position += size;
      end = position;
    } else {
      position += 1;
    }
  }
}

/** Reads AAC frames in the stretches between the pictures. */
export async function findAacFrames(
  file: Blob,
  gaps: readonly Range[],
  config: AacConfig,
  duration: number,
  progress: Progress = () => true,
): Promise<Samples> {
  const window = new FileWindow(file);
  const read = ([start, end]: Range) =>
    window.read(start, Math.min(end - start, maxSoundGapBytes));

  const leads: Leads = new Map();
  let confirmed = 0;
  for (const gap of gaps.slice(0, 200)) {
    readGap(await read(gap), config, undefined, (_, __, lead) => {
      leads.set(lead, (leads.get(lead) ?? 0) + 1);
      confirmed += 1;
    });
  }
  const usualLeads = new Set(
    Array.from(leads)
      .filter(([, count]) => count > 2 && isShare(count, confirmed, 0.1))
      .map(([lead]) => lead),
  );

  const samples = createSamples();
  for (const [index, gap] of gaps.entries()) {
    if (index % 100 === 0 && !progress(index / gaps.length)) {
      throw new StoppedError();
    }
    readGap(await read(gap), config, usualLeads, (position, size) => {
      addSample(samples, gap[0] + position, size, duration);
    });
  }
  return samples;
}

/** Uncompressed sound has no marks, so every gap must fit it exactly. */
export function takePackedSound(
  gaps: readonly Range[],
  packed: PackedSound,
): Samples | undefined {
  const samples = createSamples(packed);
  for (const [index, [start, end]] of gaps.entries()) {
    const count = Math.floor((end - start) / packed.bytes);
    const isLast = index === gaps.length - 1;
    if (!isLast && count * packed.bytes !== end - start) return undefined;
    if (count > 0) {
      addSample(samples, start, count * packed.bytes, count * packed.duration);
    }
  }
  return samples;
}
