import {
  spendPixels,
  type Budget,
  type EncodedImage,
  type Picture,
  type Raster,
} from "./drawing";

export const maxImageSide = 32_768;

/** Recognises the image files that browsers can decode themselves. */
export function getEncodedImage(bytes: Uint8Array): EncodedImage | undefined {
  const [a, b, c, d] = bytes;
  const mimeType =
    a === 0xff && b === 0xd8
      ? "image/jpeg"
      : a === 0x89 && b === 0x50 && c === 0x4e && d === 0x47
        ? "image/png"
        : a === 0x47 && b === 0x49 && c === 0x46
          ? "image/gif"
          : a === 0x42 && b === 0x4d
            ? "image/bmp"
            : undefined;
  return mimeType ? { mimeType, bytes: bytes.slice() } : undefined;
}

/** Reads one colour channel out of a 16 or 32 bit pixel. */
function createChannel(mask: number) {
  if (!mask) return () => 0;
  let shift = 0;
  while (!((mask >>> shift) & 1)) shift += 1;
  const max = mask >>> shift;
  return (value: number) => (((value & mask) >>> shift) * 255) / max;
}

/** Unpacks run-length encoded 4 and 8 bit images into one index per pixel. */
function unpackRuns(
  bits: Uint8Array,
  width: number,
  height: number,
  fourBit: boolean,
) {
  const output = new Uint8Array(width * height);
  let x = 0;
  let y = 0;
  let offset = 0;
  const put = (value: number) => {
    if (x < width && y < height) output[y * width + x] = value;
    x += 1;
  };
  while (offset + 1 < bits.length && y < height) {
    const count = bits[offset];
    const value = bits[offset + 1];
    offset += 2;
    if (count > 0) {
      for (let index = 0; index < count; index += 1) {
        put(fourBit ? (index % 2 ? value & 15 : value >> 4) : value);
      }
    } else if (value === 0) {
      x = 0;
      y += 1;
    } else if (value === 1) {
      break;
    } else if (value === 2) {
      x += bits[offset] ?? 0;
      y += bits[offset + 1] ?? 0;
      offset += 2;
    } else {
      for (let index = 0; index < value; index += 1) {
        const byte = bits[offset + (fourBit ? index >> 1 : index)] ?? 0;
        put(fourBit ? (index % 2 ? byte & 15 : byte >> 4) : byte);
      }
      const used = fourBit ? Math.ceil(value / 2) : value;
      offset += used + (used % 2);
    }
  }
  return output;
}

export interface DibOptions {
  /** The colour table holds palette numbers instead of colours. */
  readonly paletteIndexes?: boolean;
  /** Keep the fourth channel of 32 bit images as transparency. */
  readonly alpha?: "straight" | "premultiplied";
}

/** Size of the header with its colour table, for images stored in one piece. */
function getDibHeaderSize(view: DataView, paletteIndexes: boolean) {
  const headerSize = view.getUint32(0, true);
  if (headerSize === 12) {
    const depth = view.getUint16(10, true);
    return 12 + (depth <= 8 ? (1 << depth) * (paletteIndexes ? 2 : 3) : 0);
  }
  const depth = view.getUint16(14, true);
  const compression = view.getUint32(16, true);
  const used = view.getUint32(32, true);
  const colors = depth <= 8 && depth > 0 ? used || 1 << depth : used;
  return (
    headerSize +
    (compression === 3 && headerSize === 40 ? 12 : 0) +
    Math.min(colors, 256) * (paletteIndexes ? 2 : 4)
  );
}

/** Decodes a Windows bitmap without its file header. */
export function decodeDib(
  header: Uint8Array,
  separateBits: Uint8Array | undefined,
  budget: Budget,
  { paletteIndexes = false, alpha }: DibOptions = {},
): Picture | undefined {
  if (header.length < 12) return undefined;
  const view = new DataView(
    header.buffer,
    header.byteOffset,
    header.byteLength,
  );
  const headerSize = view.getUint32(0, true);
  const isCore = headerSize === 12;
  if (!isCore && (headerSize < 40 || headerSize > 1024 || header.length < 40)) {
    return undefined;
  }
  const width = isCore ? view.getUint16(4, true) : view.getInt32(4, true);
  const storedHeight = isCore
    ? view.getUint16(6, true)
    : view.getInt32(8, true);
  const height = Math.abs(storedHeight);
  const depth = view.getUint16(isCore ? 10 : 14, true);
  const compression = isCore ? 0 : view.getUint32(16, true);
  const bits =
    separateBits ?? header.subarray(getDibHeaderSize(view, paletteIndexes));
  if (compression === 4 || compression === 5) return getEncodedImage(bits);
  if (
    width < 1 ||
    height < 1 ||
    width > maxImageSide ||
    height > maxImageSide ||
    ![1, 4, 8, 16, 24, 32].includes(depth) ||
    bits.length === 0
  ) {
    return undefined;
  }
  spendPixels(budget, width * height);

  const palette = new Uint8Array(256 * 3);
  if (depth <= 8) {
    const used = isCore ? 0 : view.getUint32(32, true);
    const count = Math.min(used || 1 << depth, 1 << depth);
    const entrySize = isCore ? 3 : 4;
    for (let index = 0; index < count; index += 1) {
      const at = headerSize + index * entrySize;
      const gray = (index * 255) / Math.max(1, count - 1);
      const known = !paletteIndexes && at + 2 < header.length;
      palette[index * 3] = known ? header[at + 2] : gray;
      palette[index * 3 + 1] = known ? header[at + 1] : gray;
      palette[index * 3 + 2] = known ? header[at] : gray;
    }
  }

  const data = new Uint8ClampedArray(width * height * 4);
  const runs =
    (compression === 1 && depth === 8) || (compression === 2 && depth === 4)
      ? unpackRuns(bits, width, height, depth === 4)
      : undefined;
  const hasMasks = compression === 3 && header.length >= 52;
  const [red, green, blue] = (
    hasMasks
      ? [
          view.getUint32(40, true),
          view.getUint32(44, true),
          view.getUint32(48, true),
        ]
      : depth === 16
        ? [0x7c00, 0x3e0, 0x1f]
        : [0xff0000, 0xff00, 0xff]
  ).map(createChannel);
  const stride = Math.floor((width * depth + 31) / 32) * 4;
  let hasAlpha = false;
  for (let row = 0; row < height; row += 1) {
    const source = row * stride;
    const y = storedHeight < 0 ? row : height - 1 - row;
    let to = y * width * 4;
    for (let x = 0; x < width; x += 1, to += 4) {
      data[to + 3] = 255;
      if (depth <= 8) {
        const index = runs
          ? runs[row * width + x]
          : depth === 8
            ? bits[source + x]
            : depth === 4
              ? (bits[source + (x >> 1)] >> (x % 2 ? 0 : 4)) & 15
              : (bits[source + (x >> 3)] >> (7 - (x & 7))) & 1;
        data[to] = palette[index * 3];
        data[to + 1] = palette[index * 3 + 1];
        data[to + 2] = palette[index * 3 + 2];
      } else if (depth === 24) {
        const at = source + x * 3;
        data[to] = bits[at + 2];
        data[to + 1] = bits[at + 1];
        data[to + 2] = bits[at];
      } else if (depth === 16) {
        const at = source + x * 2;
        const value = bits[at] | (bits[at + 1] << 8);
        data[to] = red(value);
        data[to + 1] = green(value);
        data[to + 2] = blue(value);
      } else {
        const at = source + x * 4;
        const value =
          bits[at] |
          (bits[at + 1] << 8) |
          (bits[at + 2] << 16) |
          (bits[at + 3] << 24);
        data[to] = red(value);
        data[to + 1] = green(value);
        data[to + 2] = blue(value);
        if (alpha) {
          const opacity = bits[at + 3];
          if (opacity) hasAlpha = true;
          data[to + 3] = opacity;
          if (alpha === "premultiplied" && opacity > 0) {
            data[to] = (data[to] * 255) / opacity;
            data[to + 1] = (data[to + 1] * 255) / opacity;
            data[to + 2] = (data[to + 2] * 255) / opacity;
          }
        }
      }
    }
  }
  // Programs that ignore the fourth channel leave it at zero.
  if (alpha && !hasAlpha) {
    for (let at = 3; at < data.length; at += 4) data[at] = 255;
  }
  return { width, height, data };
}

type Rgb = readonly [number, number, number];

/** Repaints a two-colour image, as Windows does with text and back colour. */
export function recolorMono(
  image: Raster,
  dark: Rgb,
  light: Rgb,
  lightOpacity = 255,
): Raster {
  const data = new Uint8ClampedArray(image.data.length);
  for (let at = 0; at < data.length; at += 4) {
    const isLight = image.data[at] > 127;
    const color = isLight ? light : dark;
    data[at] = color[0];
    data[at + 1] = color[1];
    data[at + 2] = color[2];
    data[at + 3] = isLight ? lightOpacity : 255;
  }
  return { width: image.width, height: image.height, data };
}

/** Decodes the bitmaps of the oldest metafiles, which carry no colour table. */
export function decodeDeviceBitmap(
  bytes: Uint8Array,
  budget: Budget,
): Raster | undefined {
  if (bytes.length < 10) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getInt16(2, true);
  const height = view.getInt16(4, true);
  const stride = view.getInt16(6, true);
  const depth = bytes[9];
  if (width < 1 || height < 1 || stride < 1 || ![1, 24, 32].includes(depth)) {
    return undefined;
  }
  spendPixels(budget, width * height);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const row = 10 + y * stride;
    for (let x = 0; x < width; x += 1) {
      const to = (y * width + x) * 4;
      data[to + 3] = 255;
      if (depth === 1) {
        const value = (bytes[row + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0;
        data.fill(value, to, to + 3);
      } else {
        const at = row + x * (depth / 8);
        data[to] = bytes[at + 2];
        data[to + 1] = bytes[at + 1];
        data[to + 2] = bytes[at];
      }
    }
  }
  return { width, height, data };
}

const hatchRows: readonly (readonly number[])[] = [
  [0, 0, 0, 0, 255, 0, 0, 0],
  [8, 8, 8, 8, 8, 8, 8, 8],
  [1, 2, 4, 8, 16, 32, 64, 128].reverse(),
  [1, 2, 4, 8, 16, 32, 64, 128],
  [8, 8, 8, 8, 255, 8, 8, 8],
  [129, 66, 36, 24, 24, 36, 66, 129],
];

/** The 8 by 8 pattern of a hatched brush, dark where the lines are. */
export function createHatch(style: number): Raster {
  return createTile(hatchRows[style] ?? hatchRows[0]);
}

/** Builds a pattern from rows of bits, the highest bit on the left. */
export function createTile(rows: readonly number[]): Raster {
  const data = new Uint8ClampedArray(rows.length * 8 * 4);
  rows.forEach((row, y) => {
    for (let x = 0; x < 8; x += 1) {
      const to = (y * 8 + x) * 4;
      data.fill((row >> (7 - x)) & 1 ? 0 : 255, to, to + 3);
      data[to + 3] = 255;
    }
  });
  return { width: 8, height: rows.length, data };
}
