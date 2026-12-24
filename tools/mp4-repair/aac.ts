import { BitReader } from "./bits";

/**
 * Finds out how long a raw AAC-LC frame is. Raw frames carry no length and no
 * marker, so without the index of the video the only reliable way is to read
 * each frame to its end marker (ISO/IEC 14496-3, 4.4.2). The sound itself is
 * not decoded.
 */

/** A code table: how many codes there are per length, shortest first. */
interface CodeBook {
  readonly counts: readonly number[];
  /** Per code: sign bits that follow, plus 3 for every escaped value. */
  readonly extras: string;
  readonly valuesPerCode: 2 | 4;
}

const book = (
  valuesPerCode: 2 | 4,
  counts: readonly number[],
  extras = "",
): CodeBook => ({ counts, extras, valuesPerCode });

// The codes of every table are in ascending order, so the counts define them.
const spectralBooks: readonly (CodeBook | undefined)[] = [
  undefined,
  book(4, [1, 0, 0, 0, 8, 0, 24, 0, 24, 8, 16]),
  book(4, [0, 0, 1, 1, 7, 24, 15, 19, 14]),
  book(
    4,
    [1, 0, 0, 4, 2, 6, 3, 5, 15, 15, 8, 9, 3, 3, 5, 2],
    "011112222232343311223232331221224334323244332333223243344233333344442233434443233",
  ),
  book(
    4,
    [0, 0, 0, 10, 6, 0, 9, 21, 8, 14, 11, 2],
    "433331202222121144443333333333332222222222221111444444333333333433344422222243333",
  ),
  book(2, [1, 0, 0, 4, 4, 0, 4, 12, 12, 12, 18, 10, 4]),
  book(2, [0, 0, 0, 9, 0, 16, 13, 8, 23, 8, 4]),
  book(
    2,
    [1, 0, 2, 1, 0, 4, 5, 10, 14, 15, 8, 4],
    "0112221122211222222221122212122222222211222222222222112222222222",
  ),
  book(
    2,
    [0, 0, 1, 5, 7, 10, 14, 15, 8, 4],
    "2212120112222222221122222222221212222222121222222222221212222112",
  ),
  book(
    2,
    [1, 0, 2, 1, 0, 4, 3, 8, 11, 20, 31, 38, 32, 14, 4],
    "0112221122211222222221122222221212222222212222222212221222212222112222222222222122212222222222222222222212212222222122222222222222212212222122222222222222222222222222222",
  ),
  book(
    2,
    [0, 0, 0, 3, 8, 14, 17, 25, 31, 41, 22, 8],
    "2222112222211222202211222222222222121222222222222121222222222222222222122222122222222222222222121222222212222221222222222222222221212122222222222222212122212221222222122",
  ),
  book(
    2,
    [0, 0, 0, 2, 6, 7, 16, 59, 55, 95, 43, 6],
    "0281122222212122222221122222222222222255555251215255552222255225552252555252255222155222212552252522222225221222222122222222222222122222222222422222242122222222222222222222222222222212222222222222222221222222222222222222222222222112222222222222222222222222212212122212222211222212212112112",
  ),
];

const scaleFactorBook = book(
  2,
  [1, 0, 1, 3, 2, 4, 3, 5, 4, 6, 6, 6, 5, 8, 4, 7, 3, 7, 46],
);

const longBands96 = [
  0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 64, 72, 80, 88, 96,
  108, 120, 132, 144, 156, 172, 188, 212, 240, 276, 320, 384, 448, 512, 576,
  640, 704, 768, 832, 896, 960, 1024,
];
const longBands64 = [
  0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48, 52, 56, 64, 72, 80, 88, 100,
  112, 124, 140, 156, 172, 192, 216, 240, 268, 304, 344, 384, 424, 464, 504,
  544, 584, 624, 664, 704, 744, 784, 824, 864, 904, 944, 984, 1024,
];
const longBands32 = [
  0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72, 80, 88, 96, 108, 120,
  132, 144, 160, 176, 196, 216, 240, 264, 292, 320, 352, 384, 416, 448, 480,
  512, 544, 576, 608, 640, 672, 704, 736, 768, 800, 832, 864, 896, 928, 960,
  992, 1024,
];
const longBands48 = [...longBands32.filter((offset) => offset <= 928), 1024];
const longBands24 = [
  0, 4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 52, 60, 68, 76, 84, 92, 100, 108,
  116, 124, 136, 148, 160, 172, 188, 204, 220, 240, 260, 284, 308, 336, 364,
  396, 432, 468, 508, 552, 600, 652, 704, 768, 832, 896, 960, 1024,
];
const longBands16 = [
  0, 8, 16, 24, 32, 40, 48, 56, 64, 72, 80, 88, 100, 112, 124, 136, 148, 160,
  172, 184, 196, 212, 228, 244, 260, 280, 300, 320, 344, 368, 396, 424, 456,
  492, 532, 572, 616, 664, 716, 772, 832, 896, 960, 1024,
];
const longBands8 = [
  0, 12, 24, 36, 48, 60, 72, 84, 96, 108, 120, 132, 144, 156, 172, 188, 204,
  220, 236, 252, 268, 288, 308, 328, 348, 372, 396, 420, 448, 476, 508, 544,
  580, 620, 664, 712, 764, 820, 880, 944, 1024,
];
const shortBands96 = [0, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 92, 128];
const shortBands48 = [
  0, 4, 8, 12, 16, 20, 28, 36, 44, 56, 68, 80, 96, 112, 128,
];
const shortBands24 = [
  0, 4, 8, 12, 16, 20, 24, 28, 36, 44, 52, 64, 76, 92, 108, 128,
];
const shortBands16 = [
  0, 4, 8, 12, 16, 20, 24, 28, 32, 40, 48, 60, 72, 88, 108, 128,
];
const shortBands8 = [
  0, 4, 8, 12, 16, 20, 24, 28, 36, 44, 52, 60, 72, 88, 108, 128,
];

/** Frequency bands by sampling rate index: 96, 88.2, 64, 48, 44.1 kHz and on. */
const bandTables = [
  [longBands96, shortBands96],
  [longBands96, shortBands96],
  [longBands64, shortBands96],
  [longBands48, shortBands48],
  [longBands48, shortBands48],
  [longBands32, shortBands48],
  [longBands24, shortBands24],
  [longBands24, shortBands24],
  [longBands16, shortBands16],
  [longBands16, shortBands16],
  [longBands16, shortBands16],
  [longBands8, shortBands8],
] as const;

export interface AacConfig {
  readonly rateIndex: number;
  readonly channels: 1 | 2;
}

/** Reads an AudioSpecificConfig. Undefined when the kind is not supported. */
export function parseAacConfig(data: Uint8Array): AacConfig | undefined {
  const reader = new BitReader(data);
  const readType = () => {
    const type = reader.bits(5);
    return type === 31 ? 32 + reader.bits(6) : type;
  };
  let type = readType();
  const rateIndex = reader.bits(4);
  if (rateIndex === 15) return undefined;
  const channels = reader.bits(4);
  if (type === 5 || type === 29) {
    // HE-AAC: an ordinary AAC-LC frame with extra data in a filler element.
    if (reader.bits(4) === 15) reader.skip(24);
    type = readType();
  }
  const usesShortFrames = reader.bit() === 1;
  if (
    reader.overrun ||
    type !== 2 ||
    usesShortFrames ||
    rateIndex >= bandTables.length ||
    (channels !== 1 && channels !== 2)
  ) {
    return undefined;
  }
  return { rateIndex, channels };
}

/** Finds the settings of the sound in an `esds` box. */
export function findAacConfig(box: Uint8Array): AacConfig | undefined {
  let position = 4;
  while (position + 2 < box.length) {
    const tag = box[position];
    let length = 0;
    do {
      position += 1;
      length = length * 128 + (box[position] & 127);
    } while (box[position] & 128);
    position += 1;
    if (tag === 5)
      return parseAacConfig(box.subarray(position, position + length));
    // The outer descriptions have fields of their own before the inner ones.
    if (tag === 3) position += 3;
    else if (tag === 4) position += 13;
    else position += length;
  }
  return undefined;
}

/** The place of a code in its table, or -1. */
function readCode(reader: BitReader, counts: readonly number[]): number {
  let code = 0;
  let first = 0;
  let index = 0;
  for (const count of counts) {
    code = code * 2 + reader.bit();
    if (code - first < count) return index + code - first;
    index += count;
    first = (first + count) * 2;
  }
  return -1;
}

interface WindowInfo {
  readonly isShort: boolean;
  readonly bandCount: number;
  /** How many windows share one set of values. */
  readonly groups: readonly number[];
  readonly offsets: readonly number[];
}

function readWindowInfo(
  reader: BitReader,
  config: AacConfig,
): WindowInfo | undefined {
  if (reader.bit() !== 0) return undefined;
  const isShort = reader.bits(2) === 2;
  reader.skip(1);
  const bandCount = reader.bits(isShort ? 4 : 6);
  const offsets = bandTables[config.rateIndex][isShort ? 1 : 0];
  if (bandCount >= offsets.length) return undefined;
  const groups = [1];
  if (isShort) {
    for (let window = 1; window < 8; window += 1) {
      if (reader.bit()) groups[groups.length - 1] += 1;
      else groups.push(1);
    }
  } else if (reader.bit()) {
    return undefined; // Prediction does not exist in AAC-LC.
  }
  return { isShort, bandCount, groups, offsets };
}

function skipFilters(reader: BitReader, isShort: boolean) {
  for (let window = 0; window < (isShort ? 8 : 1); window += 1) {
    const count = reader.bits(isShort ? 1 : 2);
    const resolution = count ? reader.bit() + 3 : 0;
    for (let filter = 0; filter < count; filter += 1) {
      reader.skip(isShort ? 4 : 6);
      const order = reader.bits(isShort ? 3 : 5);
      if (order > (isShort ? 7 : 12)) return false;
      if (order) {
        reader.skip(1);
        reader.skip(order * (resolution - reader.bit()));
      }
    }
  }
  return true;
}

function skipSpectrum(
  reader: BitReader,
  codeBook: CodeBook,
  valueCount: number,
) {
  for (let value = 0; value < valueCount; value += codeBook.valuesPerCode) {
    const index = readCode(reader, codeBook.counts);
    if (index < 0 || reader.overrun) return false;
    if (!codeBook.extras) continue;
    const extra = codeBook.extras.charCodeAt(index) - 48;
    const escapes = Math.floor(extra / 3);
    // Table 11 is the only one with escapes; elsewhere 3 and 4 are sign bits.
    const hasEscapes = codeBook === spectralBooks[11];
    reader.skip(hasEscapes ? extra % 3 : extra);
    for (let escape = 0; hasEscapes && escape < escapes; escape += 1) {
      let length = 4;
      while (reader.bit()) {
        length += 1;
        if (length > 12) return false;
      }
      reader.skip(length);
    }
  }
  return true;
}

function skipChannel(
  reader: BitReader,
  config: AacConfig,
  shared?: WindowInfo,
): boolean {
  reader.skip(8);
  const info = shared ?? readWindowInfo(reader, config);
  if (!info) return false;
  const { isShort, bandCount, groups, offsets } = info;

  const sections: { book: number; from: number; to: number; group: number }[] =
    [];
  const lengthBits = isShort ? 3 : 5;
  const escape = 2 ** lengthBits - 1;
  for (const group of groups) {
    for (let band = 0; band < bandCount;) {
      const codeBook = reader.bits(4);
      let length = 0;
      let part: number;
      do {
        part = reader.bits(lengthBits);
        length += part;
      } while (part === escape && !reader.overrun);
      if (codeBook === 12 || length === 0 || band + length > bandCount) {
        return false;
      }
      sections.push({ book: codeBook, from: band, to: band + length, group });
      band += length;
    }
  }

  let isFirstNoise = true;
  for (const section of sections) {
    if (section.book === 0) continue;
    for (let band = section.from; band < section.to; band += 1) {
      if (section.book === 13 && isFirstNoise) {
        isFirstNoise = false;
        reader.skip(9);
      } else if (readCode(reader, scaleFactorBook.counts) < 0) {
        return false;
      }
    }
  }

  if (reader.bit()) {
    if (isShort) return false;
    const count = reader.bits(2) + 1;
    reader.skip(6 + count * 9);
  }
  if (reader.bit() && !skipFilters(reader, isShort)) return false;
  if (reader.bit()) return false; // Gain control does not exist in AAC-LC.

  for (const section of sections) {
    const codeBook = spectralBooks[section.book];
    if (!codeBook) continue;
    const width = offsets[section.to] - offsets[section.from];
    if (!skipSpectrum(reader, codeBook, width * section.group)) return false;
  }
  return !reader.overrun;
}

function skipPair(reader: BitReader, config: AacConfig): boolean {
  if (!reader.bit()) {
    return skipChannel(reader, config) && skipChannel(reader, config);
  }
  const shared = readWindowInfo(reader, config);
  if (!shared) return false;
  const stereoMask = reader.bits(2);
  if (stereoMask === 3) return false;
  if (stereoMask === 1) reader.skip(shared.groups.length * shared.bandCount);
  return (
    skipChannel(reader, config, shared) && skipChannel(reader, config, shared)
  );
}

/** Length in bytes of the frame at `start`, or 0 when there is none. */
export function getAacFrameLength(
  data: Uint8Array,
  start: number,
  config: AacConfig,
): number {
  // No frame may be larger than 6144 bits per channel.
  const frame = data.subarray(start, start + 768 * config.channels);
  const reader = new BitReader(frame);
  let hasSound = false;
  for (let element = 0; element < 16 && !reader.overrun; element += 1) {
    const kind = reader.bits(3);
    if (kind === 7) {
      if (!hasSound) return 0;
      while (reader.position % 8 !== 0) if (reader.bit()) return 0;
      return reader.overrun ? 0 : reader.position / 8;
    }
    if (kind === 6) {
      let length = reader.bits(4);
      if (length === 15) length += reader.bits(8) - 1;
      reader.skip(length * 8);
    } else if (kind === 4) {
      reader.skip(4);
      const isAligned = reader.bit() === 1;
      let length = reader.bits(8);
      if (length === 255) length += reader.bits(8);
      if (isAligned) reader.position = Math.ceil(reader.position / 8) * 8;
      reader.skip(length * 8);
    } else if (kind === (config.channels === 2 ? 1 : 0) && !hasSound) {
      reader.skip(4);
      if (
        config.channels === 2
          ? !skipPair(reader, config)
          : !skipChannel(reader, config)
      ) {
        return 0;
      }
      hasSound = true;
    } else {
      return 0;
    }
  }
  return 0;
}
