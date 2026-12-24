// Reads the header of a JPEG XR file (.jxr, .wdp, .hdp) and the colour profile
// inside it. This runs in the static worker, so it must not import anything.

export type PictureProblem =
  | "empty"
  | "wrong-type"
  | "damaged"
  | "incomplete"
  | "unsupported"
  | "too-many-pixels"
  | "memory"
  | "encode"
  | "engine";

export class PictureError extends Error {
  constructor(
    readonly problem: PictureProblem,
    /** What the file really is, when it is another picture type. */
    readonly foundType?: string,
  ) {
    super(problem);
  }
}

export interface ColorProfile {
  /** BT.2020 colours with the PQ curve, as in HDR10. */
  readonly pq: boolean;
  /** Linear profile RGB to linear sRGB, unless they are the same. */
  readonly matrix?: readonly number[];
  /** Turns stored values from 0 to 1 into linear light, one per channel. */
  readonly curves?: readonly ((value: number) => number)[];
}

export interface PictureHeader {
  readonly width: number;
  readonly height: number;
  /** How the stored picture has to be turned, 0 to 7. */
  readonly transform: number;
  readonly profile?: ColorProfile;
}

export const maxPicturePixels = 67_108_864;

const tags = {
  profile: 0x8773,
  colorSpace: 0xa001,
  transform: 0xbc02,
  width: 0xbc80,
  height: 0xbc81,
  imageOffset: 0xbcc0,
  imageBytes: 0xbcc1,
} as const;

const colorSpacePq = 2084;
const maxProfileBytes = 4 * 1024 * 1024;

const otherTypes: readonly (readonly [string, readonly number[], number])[] = [
  ["a PNG picture", [0x89, 0x50, 0x4e, 0x47], 0],
  ["a JPG picture", [0xff, 0xd8, 0xff], 0],
  ["a WebP picture", [0x57, 0x45, 0x42, 0x50], 8],
  ["a JPEG XL picture", [0x00, 0x00, 0x00, 0x0c, 0x4a, 0x58, 0x4c], 0],
  ["a JPEG XL picture", [0xff, 0x0a], 0],
  ["an AVIF or HEIC picture", [0x66, 0x74, 0x79, 0x70], 4],
  ["a TIFF picture", [0x49, 0x49, 0x2a, 0x00], 0],
  ["a TIFF picture", [0x4d, 0x4d, 0x00, 0x2a], 0],
  ["a ZIP file", [0x50, 0x4b, 0x03, 0x04], 0],
];

function findOtherType(data: Uint8Array) {
  return otherTypes.find(([, bytes, offset]) =>
    bytes.every((byte, index) => data[offset + index] === byte),
  )?.[0];
}

export function readPictureHeader(data: Uint8Array): PictureHeader {
  if (data.length === 0) throw new PictureError("empty");
  if (data[0] !== 0x49 || data[1] !== 0x49 || data[2] !== 0xbc) {
    throw new PictureError("wrong-type", findOtherType(data));
  }
  if (data.length < 8) throw new PictureError("incomplete");

  const view = new DataView(data.buffer, data.byteOffset, data.length);
  const directory = view.getUint32(4, true);
  if (directory + 2 > data.length) throw new PictureError("incomplete");
  const count = view.getUint16(directory, true);
  if (directory + 2 + count * 12 > data.length) {
    throw new PictureError("incomplete");
  }

  const values = new Map<number, number>();
  let profileBytes: Uint8Array | undefined;
  for (let index = 0; index < count; index += 1) {
    const entry = directory + 2 + index * 12;
    const tag = view.getUint16(entry, true);
    const type = view.getUint16(entry + 2, true);
    const length = view.getUint32(entry + 4, true);
    const value =
      type === 3
        ? view.getUint16(entry + 8, true)
        : type === 1
          ? data[entry + 8]
          : view.getUint32(entry + 8, true);
    if (tag === tags.profile) {
      if (length <= maxProfileBytes && value + length <= data.length) {
        profileBytes = data.subarray(value, value + length);
      }
    } else if (!values.has(tag)) {
      values.set(tag, value);
    }
  }

  const width = values.get(tags.width) ?? 0;
  const height = values.get(tags.height) ?? 0;
  if (width === 0 || height === 0) throw new PictureError("damaged");
  if (width * height > maxPicturePixels) {
    throw new PictureError("too-many-pixels");
  }
  // The decoder reports a cut-off file only after a long run, or not at all.
  // Some programs write no byte count, or zero.
  const imageEnd =
    (values.get(tags.imageOffset) ?? 0) + (values.get(tags.imageBytes) ?? 0);
  if (imageEnd > data.length) throw new PictureError("incomplete");

  const transform = values.get(tags.transform) ?? 0;
  return {
    width,
    height,
    transform: transform <= 7 ? transform : 0,
    profile:
      values.get(tags.colorSpace) === colorSpacePq
        ? { pq: true }
        : profileBytes && readColorProfile(profileBytes),
  };
}

// ICC profiles describe colours relative to D50 white.
const xyzToLinearSrgb = [
  3.1338561, -1.6168667, -0.4906146, -0.9787684, 1.9161415, 0.033454, 0.0719453,
  -0.2289914, 1.4052427,
];

function multiplyMatrices(a: readonly number[], b: readonly number[]) {
  return Array.from({ length: 9 }, (_, index) => {
    const row = Math.floor(index / 3) * 3;
    const column = index % 3;
    return (
      a[row] * b[column] +
      a[row + 1] * b[column + 3] +
      a[row + 2] * b[column + 6]
    );
  });
}

function readCurve(data: Uint8Array, view: DataView, offset: number) {
  const type = String.fromCharCode(...data.subarray(offset, offset + 4));
  if (type === "curv") {
    const count = view.getUint32(offset + 8);
    if (count === 0) return (value: number) => value;
    if (count === 1) {
      const gamma = view.getUint16(offset + 12) / 256;
      return (value: number) => value ** gamma;
    }
    if (offset + 12 + count * 2 > data.length) return undefined;
    const table = Array.from(
      { length: count },
      (_, index) => view.getUint16(offset + 12 + index * 2) / 65535,
    );
    return (value: number) => {
      const position = value * (count - 1);
      const lower = Math.min(Math.floor(position), count - 2);
      return (
        table[lower] + (table[lower + 1] - table[lower]) * (position - lower)
      );
    };
  }
  if (type === "para") {
    const kind = view.getUint16(offset + 8);
    if (kind > 4) return undefined;
    const names = [1, 3, 4, 5, 7][kind];
    const [g, a = 1, b = 0, c = 0, d = 0, e = 0, f = 0] = Array.from(
      { length: names },
      (_, index) => view.getInt32(offset + 12 + index * 4) / 65536,
    );
    if (kind === 1 || kind === 2) {
      return (value: number) =>
        value >= -b / a ? (a * value + b) ** g + c : c;
    }
    return (value: number) =>
      kind === 0 || value >= d ? (a * value + b) ** g + e : c * value + f;
  }
  return undefined;
}

/** Reads matrix profiles. Anything else is treated as normal sRGB. */
export function readColorProfile(data: Uint8Array): ColorProfile | undefined {
  try {
    const view = new DataView(data.buffer, data.byteOffset, data.length);
    const count = Math.min(view.getUint32(128), 100);
    const entries = new Map<string, number>();
    for (let index = 0; index < count; index += 1) {
      const entry = 132 + index * 12;
      const name = String.fromCharCode(...data.subarray(entry, entry + 4));
      const offset = view.getUint32(entry + 4);
      const length = view.getUint32(entry + 8);
      if (name === "desc") {
        const text = String.fromCharCode(
          ...data.subarray(offset, offset + Math.min(length, 400)),
        ).replaceAll("\0", "");
        if (/2084|\bPQ\b/.test(text)) return { pq: true };
      }
      entries.set(name, offset);
    }
    const columns = ["rXYZ", "gXYZ", "bXYZ"].map((name) => {
      const offset = entries.get(name);
      if (offset === undefined) throw new RangeError();
      return [8, 12, 16].map((part) => view.getInt32(offset + part) / 65536);
    });
    const curves = ["rTRC", "gTRC", "bTRC"].map((name) => {
      const offset = entries.get(name);
      const curve =
        offset === undefined ? undefined : readCurve(data, view, offset);
      if (!curve) throw new RangeError();
      return curve;
    });
    const matrix = multiplyMatrices(
      xyzToLinearSrgb,
      [0, 1, 2].flatMap((row) => columns.map((column) => column[row])),
    );
    const isSrgb = matrix.every(
      (value, index) => Math.abs(value - (index % 4 === 0 ? 1 : 0)) < 0.01,
    );
    return { pq: false, matrix: isSrgb ? undefined : matrix, curves };
  } catch {
    // Reading past the end of a broken profile.
    return undefined;
  }
}
