import { decodeUtf16 } from "@/lib/file-tools/text";

import { createTile, getEncodedImage, maxImageSide } from "./dib";
import {
  spendPixels,
  type Budget,
  type Color,
  type GradientStop,
  type Picture,
  type Raster,
} from "./drawing";
import { mixColors } from "./gradients";
import {
  identity,
  rectPath,
  type Matrix,
  type PathData,
  type Point,
} from "./geometry";

/** Reads values one after the other. Too short data throws a RangeError. */
export class PlusReader {
  offset = 0;

  constructor(readonly view: DataView) {}

  get left() {
    return this.view.byteLength - this.offset;
  }
  uint() {
    this.offset += 4;
    return this.view.getUint32(this.offset - 4, true);
  }
  int() {
    this.offset += 4;
    return this.view.getInt32(this.offset - 4, true);
  }
  float() {
    this.offset += 4;
    const value = this.view.getFloat32(this.offset - 4, true);
    return Number.isFinite(value) ? value : 0;
  }
  short() {
    this.offset += 2;
    return this.view.getInt16(this.offset - 2, true);
  }
  byte() {
    this.offset += 1;
    return this.view.getUint8(this.offset - 1);
  }
  matrix(): Matrix {
    return [
      this.float(),
      this.float(),
      this.float(),
      this.float(),
      this.float(),
      this.float(),
    ];
  }
  color(): Color {
    const value = this.uint();
    return {
      r: (value >>> 16) & 255,
      g: (value >>> 8) & 255,
      b: value & 255,
      a: (value >>> 24) / 255,
    };
  }
  /** A count of items that must still fit in the data. */
  count(itemSize: number) {
    const count = this.uint();
    if (count * itemSize > this.left) throw new RangeError("Too many items");
    return count;
  }
  bytes(size: number) {
    if (size < 0 || size > this.left) throw new RangeError("Too long");
    const bytes = new Uint8Array(
      this.view.buffer,
      this.view.byteOffset + this.offset,
      size,
    );
    this.offset += size;
    return bytes;
  }
  part(size: number) {
    const bytes = this.bytes(size);
    return new PlusReader(
      new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    );
  }
  /** Points as whole numbers, as fractions, or as steps from the last one. */
  points(count: number, compressed: boolean, relative = false): Point[] {
    const points: Point[] = [];
    let x = 0;
    let y = 0;
    for (let index = 0; index < count; index += 1) {
      if (relative) {
        x += this.step();
        y += this.step();
        points.push({ x, y });
      } else if (compressed) {
        points.push({ x: this.short(), y: this.short() });
      } else {
        points.push({ x: this.float(), y: this.float() });
      }
    }
    return points;
  }
  /** One or two bytes, depending on the highest bit. */
  private step() {
    const first = this.byte();
    if (first & 128) {
      const value = ((first & 127) << 8) | this.byte();
      return value & 0x4000 ? value - 0x8000 : value;
    }
    return first & 64 ? first - 128 : first;
  }
}

export interface PlusGradient {
  /** From 0 at the start or the edge to 1 at the end or the centre. */
  readonly stops: readonly GradientStop[];
}

export type PlusBrush =
  | { readonly type: "solid"; readonly color: Color }
  | {
      readonly type: "hatch";
      readonly tile: Raster;
      readonly front: Color;
      readonly back: Color;
    }
  | {
      readonly type: "texture";
      readonly image: Picture | undefined;
      readonly matrix: Matrix;
    }
  | {
      readonly type: "linear";
      readonly wrapMode: number;
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
      readonly matrix: Matrix;
      readonly stops: readonly GradientStop[];
    }
  | {
      readonly type: "radial";
      readonly boundary: PathData;
      readonly center: Point;
      readonly colors: readonly Color[];
      readonly matrix: Matrix;
      readonly stops: readonly GradientStop[];
    };

export interface PlusCap {
  readonly path: PathData;
  readonly filled: boolean;
  readonly scale: number;
  /** How far the line ends before the tip, so it does not cover it. */
  readonly inset: number;
}

export interface PlusPen {
  readonly unit: number;
  readonly width: number;
  readonly cap: "butt" | "round" | "square";
  readonly join: "miter" | "round" | "bevel";
  readonly miterLimit: number;
  /** In multiples of the width. */
  readonly dash: readonly number[];
  readonly dashOffset: number;
  readonly startCap?: PlusCap;
  readonly endCap?: PlusCap;
  readonly brush: PlusBrush;
}

export interface PlusFont {
  readonly size: number;
  readonly unit: number;
  readonly style: number;
  readonly family: string;
}

export interface PlusFormat {
  readonly align: number;
  readonly lineAlign: number;
  readonly noWrap: boolean;
}

export type PlusRegion =
  | { readonly type: "path"; readonly path: PathData }
  | { readonly type: "empty" }
  | { readonly type: "everything" }
  | {
      readonly type: "combine";
      readonly mode: number;
      readonly left: PlusRegion;
      readonly right: PlusRegion;
    };

export type PlusImage =
  | { readonly type: "picture"; readonly picture: Picture }
  | { readonly type: "metafile"; readonly bytes: Uint8Array };

export type PlusObject =
  | { readonly type: "brush"; readonly brush: PlusBrush }
  | { readonly type: "pen"; readonly pen: PlusPen }
  | { readonly type: "path"; readonly path: PathData }
  | { readonly type: "region"; readonly region: PlusRegion }
  | { readonly type: "image"; readonly image: PlusImage | undefined }
  | { readonly type: "font"; readonly font: PlusFont }
  | { readonly type: "format"; readonly format: PlusFormat };

export function toPath(points: readonly Point[], closed: boolean): PathData {
  const path: (string | number)[] = [];
  points.forEach(({ x, y }, index) => path.push(index ? "L" : "M", x, y));
  if (closed && points.length > 0) path.push("Z");
  return path as PathData;
}

export function readPath(reader: PlusReader): PathData {
  reader.uint();
  const count = reader.uint();
  const flags = reader.uint();
  if (count > reader.left) throw new RangeError("Too many points");
  const points = reader.points(
    count,
    (flags & 0x4000) !== 0,
    (flags & 0x800) !== 0,
  );
  const types: number[] = [];
  while (types.length < count) {
    if (flags & 0x1000) {
      const run = reader.byte() & 63;
      const type = reader.byte();
      for (let index = 0; index < Math.max(1, run); index += 1) {
        types.push(type);
      }
    } else types.push(reader.byte());
  }
  const path: (string | number)[] = [];
  for (let index = 0; index < count; index += 1) {
    const { x, y } = points[index];
    let type = types[index];
    if ((type & 7) === 3 && index + 2 < count) {
      const second = points[index + 1];
      const third = points[index + 2];
      path.push("C", x, y, second.x, second.y, third.x, third.y);
      index += 2;
      type = types[index];
    } else path.push((type & 7) === 0 || index === 0 ? "M" : "L", x, y);
    if (type & 128) path.push("Z");
  }
  return path as PathData;
}

function readStops(
  reader: PlusReader,
  flags: number,
  start: Color,
  end: Color,
): GradientStop[] {
  if (flags & 4) {
    const count = reader.count(8);
    const offsets = Array.from({ length: count }, () => reader.float());
    return offsets.map((offset) => ({ offset, color: reader.color() }));
  }
  if (flags & 24) {
    const count = reader.count(8);
    const offsets = Array.from({ length: count }, () => reader.float());
    return offsets.map((offset) => ({
      offset,
      color: mixColors(start, end, reader.float()),
    }));
  }
  return [
    { offset: 0, color: start },
    { offset: 1, color: end },
  ];
}

export function readBrush(reader: PlusReader, budget: Budget): PlusBrush {
  reader.uint();
  const type = reader.uint();
  if (type === 0) return { type: "solid", color: reader.color() };
  if (type === 1) {
    const style = reader.uint();
    return {
      type: "hatch",
      tile: createHatchTile(style),
      front: reader.color(),
      back: reader.color(),
    };
  }
  const flags = reader.uint();
  const wrapMode = reader.uint();
  if (type === 2) {
    const matrix = flags & 2 ? reader.matrix() : identity;
    const image = reader.left > 8 ? readImage(reader, budget) : undefined;
    return {
      type: "texture",
      matrix,
      image: image?.type === "picture" ? image.picture : undefined,
    };
  }
  if (type === 4) {
    const x = reader.float();
    const y = reader.float();
    const width = reader.float();
    const height = reader.float();
    const start = reader.color();
    const end = reader.color();
    reader.uint();
    reader.uint();
    const matrix = flags & 2 ? reader.matrix() : identity;
    const stops = readStops(reader, flags, start, end);
    return { type: "linear", wrapMode, x, y, width, height, matrix, stops };
  }
  if (type !== 3) throw new RangeError("Unknown brush");
  const centerColor = reader.color();
  const center = { x: reader.float(), y: reader.float() };
  const colors = Array.from({ length: reader.count(4) }, () => reader.color());
  let boundary: PathData;
  if (flags & 1) boundary = readPath(reader.part(reader.uint()));
  else boundary = toPath(reader.points(reader.count(8), false), true);
  const matrix = flags & 2 ? reader.matrix() : identity;
  const stops = readStops(reader, flags, colors[0] ?? centerColor, centerColor);
  return { type: "radial", boundary, center, colors, matrix, stops };
}

/** Arrowheads, drawn in units of the line width and pointing along y. */
function getStandardCap(type: number): PlusCap | undefined {
  const shape = (path: PathData, inset = 0) => ({
    path,
    filled: true,
    scale: 1,
    inset,
  });
  if (type === 0x11) return shape(rectPath(-0.75, -0.75, 0.75, 0.75));
  if (type === 0x13) {
    return shape(["M", 0, 1, "L", 1, 0, "L", 0, -1, "L", -1, 0, "Z"]);
  }
  if (type === 0x14) {
    return shape(["M", 0, 0, "L", 1, -1.73, "L", -1, -1.73, "Z"], 1);
  }
  if (type === 0x12) {
    const k = 0.5523;
    return shape([
      ...(["M", 1, 0, "C", 1, k, k, 1, 0, 1] as const),
      ...(["C", -k, 1, -1, k, -1, 0] as const),
      ...(["C", -1, -k, -k, -1, 0, -1] as const),
      ...(["C", k, -1, 1, -k, 1, 0, "Z"] as const),
    ]);
  }
  return undefined;
}

function readCap(reader: PlusReader): PlusCap | undefined {
  reader.uint();
  const type = reader.uint();
  if (type === 1) {
    const width = reader.float();
    const height = reader.float();
    const inset = reader.float();
    const filled = reader.uint() !== 0;
    reader.offset += 16;
    const scale = reader.float() || 1;
    const half = width / 2;
    return {
      path: filled
        ? [
            "M",
            0,
            0,
            "L",
            half,
            -height,
            "L",
            0,
            inset - height,
            "L",
            -half,
            -height,
            "Z",
          ]
        : ["M", half, -height, "L", 0, 0, "L", -half, -height],
      filled,
      scale,
      inset: filled ? height * 0.7 : 0,
    };
  }
  const flags = reader.uint();
  reader.offset += 24;
  const scale = reader.float() || 1;
  reader.offset += 16;
  if ((flags & 3) === 0) return undefined;
  return {
    path: readPath(reader.part(reader.uint())),
    filled: (flags & 1) !== 0,
    scale,
    inset: 0,
  };
}

const plusDashes: Readonly<Record<number, readonly number[]>> = {
  1: [3, 1],
  2: [1, 1],
  3: [3, 1, 1, 1],
  4: [3, 1, 1, 1, 1, 1],
};

export function readPen(reader: PlusReader, budget: Budget): PlusPen {
  reader.uint();
  reader.uint();
  const flags = reader.uint();
  const unit = reader.uint();
  const width = reader.float();
  if (flags & 1) reader.matrix();
  const startType = flags & 2 ? reader.int() : 0;
  const endType = flags & 4 ? reader.int() : 0;
  const join = flags & 8 ? reader.int() : 0;
  const miterLimit = flags & 16 ? reader.float() : 10;
  const lineStyle = flags & 32 ? reader.int() : 0;
  if (flags & 64) reader.int();
  const dashOffset = flags & 128 ? reader.float() : 0;
  let dash = plusDashes[lineStyle] ?? [];
  if (flags & 256) {
    dash = Array.from({ length: reader.count(4) }, () => reader.float());
  }
  if (flags & 512) reader.int();
  if (flags & 1024) reader.points(reader.count(4), true);
  const startCap =
    flags & 2048
      ? readCap(reader.part(reader.uint()))
      : getStandardCap(startType);
  const endCap =
    flags & 4096
      ? readCap(reader.part(reader.uint()))
      : getStandardCap(endType);
  return {
    unit,
    width,
    cap: startType === 2 ? "round" : startType === 1 ? "square" : "butt",
    join: join === 2 ? "round" : join === 1 ? "bevel" : "miter",
    miterLimit: Math.max(1, miterLimit),
    dash: dash.some((value) => value > 0)
      ? dash.map((value) => Math.max(0, value))
      : [],
    dashOffset,
    startCap,
    endCap,
    brush: readBrush(reader, budget),
  };
}

export function readRegion(reader: PlusReader): PlusRegion {
  reader.uint();
  reader.uint();
  return readRegionNode(reader, 0);
}

function readRegionNode(reader: PlusReader, depth: number): PlusRegion {
  const type = reader.uint();
  if (type === 0x10000000) {
    const x = reader.float();
    const y = reader.float();
    const width = reader.float();
    const height = reader.float();
    return { type: "path", path: rectPath(x, y, x + width, y + height) };
  }
  if (type === 0x10000001) {
    return { type: "path", path: readPath(reader.part(reader.uint())) };
  }
  if (type === 0x10000002) return { type: "empty" };
  if (type === 0x10000003) return { type: "everything" };
  if (type < 1 || type > 5 || depth > 64) throw new RangeError("Bad region");
  return {
    type: "combine",
    mode: type,
    left: readRegionNode(reader, depth + 1),
    right: readRegionNode(reader, depth + 1),
  };
}

export function readImage(
  reader: PlusReader,
  budget: Budget,
): PlusImage | undefined {
  reader.uint();
  const type = reader.uint();
  if (type === 2) {
    reader.uint();
    const size = reader.uint();
    return {
      type: "metafile",
      bytes: reader.bytes(Math.min(size, reader.left)),
    };
  }
  if (type !== 1) return undefined;
  const width = reader.int();
  const height = reader.int();
  const stride = reader.int();
  const format = reader.uint();
  if (reader.uint() === 1) {
    const picture = getEncodedImage(reader.bytes(reader.left));
    return picture && { type: "picture", picture };
  }
  const picture = readPixels(reader, budget, width, height, stride, format);
  return picture && { type: "picture", picture };
}

function readPixels(
  reader: PlusReader,
  budget: Budget,
  width: number,
  height: number,
  storedStride: number,
  format: number,
): Raster | undefined {
  if (
    width < 1 ||
    height < 1 ||
    width > maxImageSide ||
    height > maxImageSide
  ) {
    return undefined;
  }
  spendPixels(budget, width * height);
  const depth = (format >>> 8) & 255;
  let palette: Color[] = [];
  if (format & 0x10000) {
    reader.uint();
    palette = Array.from({ length: reader.count(4) }, () => reader.color());
  }
  const bytes = reader.bytes(reader.left);
  const stride = Math.abs(storedStride);
  const isPremultiplied = (format & 0x80000) !== 0;
  const hasAlpha = (format & 0x40000) !== 0;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const row = y * stride;
    for (let x = 0; x < width; x += 1) {
      const to = (y * width + x) * 4;
      data[to + 3] = 255;
      if (depth <= 8) {
        const value = bytes[row + ((x * depth) >> 3)] ?? 0;
        const index =
          (value >> (8 - depth - ((x * depth) & 7))) & ((1 << depth) - 1);
        const color = palette[index];
        if (!color) continue;
        data[to] = color.r;
        data[to + 1] = color.g;
        data[to + 2] = color.b;
        data[to + 3] = color.a * 255;
      } else if (depth === 16) {
        const at = row + x * 2;
        const value = bytes[at] | (bytes[at + 1] << 8);
        if (format === 0x101004) data.fill(value >> 8, to, to + 3);
        else if (format === 0x21006) {
          data[to] = ((value >> 11) * 255) / 31;
          data[to + 1] = (((value >> 5) & 63) * 255) / 63;
          data[to + 2] = ((value & 31) * 255) / 31;
        } else {
          data[to] = (((value >> 10) & 31) * 255) / 31;
          data[to + 1] = (((value >> 5) & 31) * 255) / 31;
          data[to + 2] = ((value & 31) * 255) / 31;
          if (hasAlpha) data[to + 3] = value & 0x8000 ? 255 : 0;
        }
      } else if (depth === 24 || depth === 32) {
        const at = row + (x * depth) / 8;
        data[to] = bytes[at + 2];
        data[to + 1] = bytes[at + 1];
        data[to + 2] = bytes[at];
        if (hasAlpha) {
          const alpha = bytes[at + 3];
          data[to + 3] = alpha;
          if (isPremultiplied && alpha) {
            for (let part = 0; part < 3; part += 1) {
              data[to + part] = (bytes[at + 2 - part] * 255) / alpha;
            }
          }
        }
      } else if (depth === 48 || depth === 64) {
        // 13 bit linear light, as GDI+ keeps deep colours.
        const at = row + (x * depth) / 8;
        for (let part = 0; part < 3; part += 1) {
          const low = at + (2 - part) * 2;
          const value = (bytes[low] | (bytes[low + 1] << 8)) / 8192;
          data[to + part] = 255 * Math.pow(Math.min(1, value), 1 / 2.2);
        }
        if (depth === 64) {
          data[to + 3] = ((bytes[at + 6] | (bytes[at + 7] << 8)) / 8192) * 255;
        }
      } else return undefined;
    }
  }
  return { width, height, data };
}

export function readFont(reader: PlusReader): PlusFont {
  reader.uint();
  const size = reader.float();
  const unit = reader.uint();
  const style = reader.uint();
  reader.uint();
  const length = reader.count(2);
  return {
    size,
    unit,
    style,
    family: decodeUtf16(reader.bytes(length * 2)),
  };
}

export function readFormat(reader: PlusReader): PlusFormat {
  reader.uint();
  const flags = reader.uint();
  reader.uint();
  return {
    align: reader.uint(),
    lineAlign: reader.uint(),
    noWrap: (flags & 0x1000) !== 0,
  };
}

// Share of dark dots for the hatch styles 6 to 17, out of 64.
const dotCounts = [3, 6, 13, 16, 19, 26, 32, 38, 45, 48, 51, 58];

// Styles 0 to 5 and 18 to 52, one byte for each row.
const lineHatches: Readonly<Record<number, string>> = {
  0: "00000000ff000000",
  1: "0808080808080808",
  2: "8040201008040201",
  3: "0102040810204080",
  4: "08080808ff080808",
  5: "8142241818244281",
  18: "8844221188442211",
  19: "1122448811224488",
  20: "cc663399cc663399",
  21: "3366cc993366cc99",
  22: "c1e070381c0e0783",
  23: "83070e1c3870e0c1",
  24: "8888888888888888",
  25: "ff000000ff000000",
  26: "aaaaaaaaaaaaaaaa",
  27: "ff00ff00ff00ff00",
  28: "cccccccccccccccc",
  29: "ffff0000ffff0000",
  30: "0000884422110000",
  31: "0000112244880000",
  32: "f00000000f000000",
  33: "8080808008080808",
  34: "8010024008800401",
  35: "b1301b03d8c00c8d",
  36: "8142241881422418",
  37: "0018250600182506",
  38: "0102040818244281",
  39: "ff808080ff080808",
  40: "8854224588142851",
  41: "aa55aa55f0f0f0f0",
  42: "0010081000800180",
  43: "aa00800080008000",
  44: "0080002200080022",
  45: "0384483010080404",
  46: "ff66ff99ff66ff99",
  47: "778f8f77f8f8777f",
  48: "ff888888ff888888",
  49: "9966669999666699",
  50: "f0f0f0f00f0f0f0f",
  51: "8244281028448201",
  52: "10387cfe7c381000",
};

function createHatchTile(style: number): Raster {
  if (style >= 6 && style <= 17) {
    // Spreads the dots evenly by an ordered dither.
    const rows = Array.from({ length: 8 }, (_, y) => {
      let row = 0;
      for (let x = 0; x < 8; x += 1) {
        let rank = 0;
        for (let bit = 0; bit < 3; bit += 1) {
          const a = (x >> bit) & 1;
          const b = (y >> bit) & 1;
          rank = rank * 4 + ((a ^ b) * 2 + b);
        }
        if (rank < dotCounts[style - 6]) row |= 128 >> x;
      }
      return row;
    });
    return createTile(rows);
  }
  const bytes = lineHatches[style] ?? lineHatches[0];
  return createTile(
    Array.from({ length: 8 }, (_, row) =>
      Number.parseInt(bytes.slice(row * 2, row * 2 + 2), 16),
    ),
  );
}
