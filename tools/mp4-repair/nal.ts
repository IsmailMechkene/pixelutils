import { BitReader } from "./bits";
import { viewOf } from "./boxes";

/**
 * Reads the first bytes of H.264 and H.265 data units, just enough to tell
 * where a picture begins, whether it can be shown on its own, and in which
 * order pictures are shown (ITU-T H.264 7.3 and H.265 7.3).
 */

/** How many bytes `inspect` wants to see of a unit. */
export const unitSampleBytes = 64;

export interface UnitInfo {
  /** Before the picture, the picture itself, or something that follows it. */
  readonly role: "before" | "picture" | "after";
  /** The first piece of a new picture. */
  readonly isStart?: boolean;
  readonly isKey?: boolean;
  /** The count of pictures starts again here. */
  readonly isReset?: boolean;
  /** Position in the order of display, without its upper bits. */
  readonly order?: number;
  /** H.264 counts its pictures, which exposes accidental matches. */
  readonly count?: number;
  /** For interlaced video: this is only half of a picture. */
  readonly half?: 1 | 2;
  readonly isRecovery?: boolean;
  /** Later pictures build on this one, so the count goes up after it. */
  readonly isReference?: boolean;
}

export interface VideoReader {
  readonly codec: "h264" | "hevc";
  readonly lengthSize: number;
  /** Order and count wrap around at these values. Zero when not used. */
  readonly orderRange: number;
  readonly countRange: number;
  inspect: (unit: Uint8Array, length: number) => UnitInfo | undefined;
}

/** Removes the bytes that keep start codes out of the data. */
function unescape(data: Uint8Array): Uint8Array {
  const output = new Uint8Array(data.length);
  let length = 0;
  let zeros = 0;
  for (const value of data) {
    if (zeros >= 2 && value === 3) {
      zeros = 0;
      continue;
    }
    output[length] = value;
    length += 1;
    zeros = value === 0 ? zeros + 1 : 0;
  }
  return output.subarray(0, length);
}

interface H264Setup {
  readonly countBits: number;
  readonly orderKind: number;
  readonly orderBits: number;
  readonly isProgressive: boolean;
  readonly hasSeparatePlanes: boolean;
  readonly blocks: number;
}

const richProfiles = new Set([
  100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135,
]);

function parseH264Sequence(unit: Uint8Array) {
  const reader = new BitReader(unescape(unit), 8);
  const profile = reader.bits(8);
  reader.skip(16);
  const id = reader.unsigned();
  let hasSeparatePlanes = false;
  if (richProfiles.has(profile)) {
    const chroma = reader.unsigned();
    if (chroma === 3) hasSeparatePlanes = reader.bit() === 1;
    reader.unsigned();
    reader.unsigned();
    reader.skip(1);
    if (reader.bit()) {
      for (let list = 0; list < (chroma === 3 ? 12 : 8); list += 1) {
        if (!reader.bit()) continue;
        let last = 8;
        for (let index = 0; index < (list < 6 ? 16 : 64); index += 1) {
          const next = (last + reader.signed() + 256) % 256;
          if (next === 0) break;
          last = next;
        }
      }
    }
  }
  const countBits = reader.unsigned() + 4;
  const orderKind = reader.unsigned();
  let orderBits = 0;
  if (orderKind === 0) {
    orderBits = reader.unsigned() + 4;
  } else if (orderKind === 1) {
    reader.skip(1);
    reader.signed();
    reader.signed();
    const cycle = reader.unsigned();
    for (let index = 0; index < cycle && index < 256; index += 1) {
      reader.signed();
    }
  }
  reader.unsigned();
  reader.skip(1);
  const width = reader.unsigned() + 1;
  const height = reader.unsigned() + 1;
  const isProgressive = reader.bit() === 1;
  if (reader.overrun || countBits > 16 || orderBits > 16) return undefined;
  const setup: H264Setup = {
    countBits,
    orderKind,
    orderBits,
    isProgressive,
    hasSeparatePlanes,
    blocks: width * height,
  };
  return { id, setup };
}

/** Whether a message says that decoding can start at the next picture. */
function hasRecoveryPoint(unit: Uint8Array) {
  let position = 1;
  const readNumber = () => {
    let value = 0;
    while (unit[position] === 255) {
      value += 255;
      position += 1;
    }
    position += 1;
    return value + (unit[position - 1] ?? 0);
  };
  while (position + 2 < unit.length) {
    const type = readNumber();
    const size = readNumber();
    if (type === 6) return true;
    position += size;
  }
  return false;
}

function createH264Reader(
  sequences: readonly Uint8Array[],
  pictures: readonly Uint8Array[],
  lengthSize: number,
): VideoReader | undefined {
  const sequenceSetups = new Map<number, H264Setup>();
  for (const unit of sequences) {
    const parsed = parseH264Sequence(unit);
    if (parsed) sequenceSetups.set(parsed.id, parsed.setup);
  }
  const setups = new Map<number, H264Setup>();
  for (const unit of pictures) {
    const reader = new BitReader(unescape(unit), 8);
    const id = reader.unsigned();
    const setup = sequenceSetups.get(reader.unsigned());
    if (setup) setups.set(id, setup);
  }
  const first = setups.values().next().value;
  if (!first) return undefined;

  return {
    codec: "h264",
    lengthSize,
    countRange: 2 ** first.countBits,
    orderRange: first.orderKind === 0 ? 2 ** first.orderBits : 0,
    inspect(unit, length) {
      const header = unit[0];
      const type = header & 31;
      const isReference = (header & 0x60) !== 0;
      if (header & 0x80) return undefined;
      if (type === 9) {
        return length === 2 && !isReference && (unit[1] & 31) === 16
          ? { role: "before" }
          : undefined;
      }
      if (type === 6) {
        if (isReference || length < 3) return undefined;
        return { role: "before", isRecovery: hasRecoveryPoint(unit) };
      }
      if (type === 7 || type === 8) {
        return isReference && length <= 1024 ? { role: "before" } : undefined;
      }
      if (type === 10 || type === 11) {
        return length === 1 ? { role: "after" } : undefined;
      }
      if (type === 12) return isReference ? undefined : { role: "after" };
      // Notes for scalable video, which Android phones write.
      if (type === 14) return length <= 16 ? { role: "before" } : undefined;
      if (type !== 1 && type !== 5) return undefined;
      if (type === 5 && !isReference) return undefined;

      const reader = new BitReader(unescape(unit), 8);
      const firstBlock = reader.unsigned();
      const kind = reader.unsigned();
      const setup = setups.get(reader.unsigned());
      if (!setup || kind > 9 || firstBlock >= setup.blocks) return undefined;
      const isIntra = kind % 5 === 2;
      // Types 3 and 4 only exist in the streaming profile.
      if (kind % 5 > 2 || (type === 5 && !isIntra)) return undefined;
      if (setup.hasSeparatePlanes) reader.skip(2);
      const count = reader.bits(setup.countBits);
      let half: 1 | 2 | undefined;
      if (!setup.isProgressive && reader.bit()) half = reader.bit() ? 2 : 1;
      if (type === 5) {
        if (count !== 0 || reader.unsigned() > 65535) return undefined;
      }
      const order =
        setup.orderKind === 0 ? reader.bits(setup.orderBits) : undefined;
      if (reader.overrun) return undefined;
      return {
        role: "picture",
        isStart: firstBlock === 0,
        isKey: type === 5,
        isReset: type === 5,
        isRecovery: isIntra,
        isReference,
        count,
        order,
        half,
      };
    },
  };
}

interface HevcSetup {
  readonly orderBits: number;
  readonly hasSeparatePlanes: boolean;
}

function parseHevcSequence(unit: Uint8Array) {
  const reader = new BitReader(unescape(unit), 16);
  reader.skip(4);
  const layers = reader.bits(3);
  reader.skip(1 + 88 + 8);
  const present: boolean[][] = [];
  for (let layer = 0; layer < layers; layer += 1) {
    present.push([reader.bit() === 1, reader.bit() === 1]);
  }
  if (layers > 0) reader.skip((8 - layers) * 2);
  for (const [hasProfile, hasLevel] of present) {
    reader.skip((hasProfile ? 88 : 0) + (hasLevel ? 8 : 0));
  }
  const id = reader.unsigned();
  const chroma = reader.unsigned();
  const hasSeparatePlanes = chroma === 3 && reader.bit() === 1;
  reader.unsigned();
  reader.unsigned();
  if (reader.bit()) {
    for (let side = 0; side < 4; side += 1) reader.unsigned();
  }
  reader.unsigned();
  reader.unsigned();
  const orderBits = reader.unsigned() + 4;
  if (reader.overrun || orderBits > 16) return undefined;
  return { id, setup: { orderBits, hasSeparatePlanes } satisfies HevcSetup };
}

function createHevcReader(
  sequences: readonly Uint8Array[],
  pictures: readonly Uint8Array[],
  lengthSize: number,
): VideoReader | undefined {
  const sequenceSetups = new Map<number, HevcSetup>();
  for (const unit of sequences) {
    const parsed = parseHevcSequence(unit);
    if (parsed) sequenceSetups.set(parsed.id, parsed.setup);
  }
  const setups = new Map<
    number,
    HevcSetup & { extraBits: number; hasOutputFlag: boolean }
  >();
  for (const unit of pictures) {
    const reader = new BitReader(unescape(unit), 16);
    const id = reader.unsigned();
    const setup = sequenceSetups.get(reader.unsigned());
    reader.skip(1);
    const hasOutputFlag = reader.bit() === 1;
    const extraBits = reader.bits(3);
    if (setup) setups.set(id, { ...setup, extraBits, hasOutputFlag });
  }
  const first = setups.values().next().value;
  if (!first) return undefined;

  return {
    codec: "hevc",
    lengthSize,
    countRange: 0,
    orderRange: 2 ** first.orderBits,
    inspect(unit, length) {
      if (length < 3 || unit[0] & 0x80) return undefined;
      const type = unit[0] >> 1;
      const layer = ((unit[0] & 1) << 5) | (unit[1] >> 3);
      const level = unit[1] & 7;
      if (level === 0) return undefined;
      // Dolby Vision data and the second view of spatial video.
      if (type >= 48 || (layer > 0 && layer < 3)) return { role: "after" };
      if (layer !== 0) return undefined;
      if (type === 35) {
        return length === 3 && (unit[2] & 31) === 16
          ? { role: "before" }
          : undefined;
      }
      if (type >= 32 && type <= 34) {
        return length <= 4096 && level === 1 ? { role: "before" } : undefined;
      }
      if (type === 39) return { role: "before" };
      if (type === 36 || type === 37 || type === 38 || type === 40) {
        return { role: "after" };
      }
      if (type > 21 || (type > 9 && type < 16)) return undefined;

      const isKey = type >= 16;
      if (isKey && level !== 1) return undefined;
      const reader = new BitReader(unescape(unit), 16);
      const isStart = reader.bit() === 1;
      if (isKey) reader.skip(1);
      const setup = setups.get(reader.unsigned());
      if (!setup) return undefined;
      if (!isStart) return { role: "picture", isKey };
      reader.skip(setup.extraBits);
      const kind = reader.unsigned();
      if (kind > 2 || (isKey && kind !== 2)) return undefined;
      if (setup.hasOutputFlag) reader.skip(1);
      if (setup.hasSeparatePlanes) reader.skip(2);
      const isReset = type === 19 || type === 20;
      const order = isReset ? 0 : reader.bits(setup.orderBits);
      if (reader.overrun) return undefined;
      return { role: "picture", isStart: true, isKey, isReset, order };
    },
  };
}

/** The setup units in an `avcC` or `hvcC` box. */
export function readSetupUnits(codec: "h264" | "hevc", setup: Uint8Array) {
  const sequences: Uint8Array[] = [];
  const pictures: Uint8Array[] = [];
  const view = viewOf(setup);
  let position = codec === "h264" ? 5 : 22;
  const takeUnits = (count: number, target?: Uint8Array[]) => {
    for (let index = 0; index < count; index += 1) {
      if (position + 2 > setup.length) return;
      const length = view.getUint16(position);
      target?.push(setup.subarray(position + 2, position + 2 + length));
      position += 2 + length;
    }
  };
  if (codec === "h264") {
    takeUnits((setup[position++] ?? 0) & 31, sequences);
    takeUnits(setup[position++] ?? 0, pictures);
  } else {
    const groups = setup[position++] ?? 0;
    for (let group = 0; group < groups; group += 1) {
      if (position + 3 > setup.length) break;
      const type = setup[position] & 63;
      const count = view.getUint16(position + 1);
      position += 3;
      takeUnits(
        count,
        type === 33 ? sequences : type === 34 ? pictures : undefined,
      );
    }
  }
  return { sequences, pictures };
}

export function createVideoReader(
  codec: "h264" | "hevc",
  setup: Uint8Array,
): VideoReader | undefined {
  if (setup.length < (codec === "h264" ? 7 : 23)) return undefined;
  const { sequences, pictures } = readSetupUnits(codec, setup);
  const lengthSize = (setup[codec === "h264" ? 4 : 21] & 3) + 1;
  return codec === "h264"
    ? createH264Reader(sequences, pictures, lengthSize)
    : createHevcReader(sequences, pictures, lengthSize);
}
