// The colour maths of the converter: stored pixels to linear light, finding the
// white level of the screen, and the curve that fits HDR into a normal picture.
// This runs in the static worker, so it may import types only.
//
// Linear light here is scRGB, the space Windows uses for HDR screens: sRGB
// colours, 1.0 is 80 nits, brighter light is above 1, and colours outside sRGB
// have negative parts.
import type { ColorProfile, PictureHeader } from "./container";

export const nitsPerUnit = 80;

/** The numbers that the decoder reports next to the pixels. */
export interface PixelLayout {
  readonly width: number;
  readonly height: number;
  readonly stride: number;
  readonly bitsPerPixel: number;
  readonly channels: number;
  readonly colorFormat: number;
  readonly bitDepth: number;
  readonly premultiplied: boolean;
  readonly alpha: boolean;
  readonly bgr: boolean;
  readonly zeroIsWhite: boolean;
}

export interface PictureSource {
  readonly width: number;
  readonly height: number;
  /** Writes linear red, green, blue, and alpha from 0 to 1. */
  readonly read: (x: number, y: number, out: Float32Array) => void;
}

export interface Picture extends PictureSource {
  /** The file can hold light brighter than the white of a normal picture. */
  readonly linear: boolean;
}

/** Decoder names: 0 is grey, 7 is RGB, 8 is RGBE. */
const colorFormats = { gray: 0, rgb: 7, rgbe: 8 } as const;
const bitDepths = {
  one: 0,
  uint8: 1,
  uint16: 2,
  fixed16: 3,
  half: 4,
  fixed32: 6,
  float: 7,
  rgb555: 8,
  rgb101010: 9,
  rgb565: 10,
} as const;

export function readPixelLayout(info: ArrayLike<number>): PixelLayout {
  return {
    width: info[1],
    height: info[2],
    stride: info[3],
    bitsPerPixel: info[4],
    channels: info[5],
    colorFormat: info[6],
    bitDepth: info[7],
    alpha: (info[8] & 0x10) !== 0,
    premultiplied: (info[8] & 0x20) !== 0,
    bgr: (info[8] & 0x40) !== 0,
    zeroIsWhite: info[9] === 1,
  };
}

export function srgbToLinear(value: number) {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function linearToSrgb(value: number) {
  return value <= 0.0031308
    ? value * 12.92
    : 1.055 * value ** (1 / 2.4) - 0.055;
}

/** SMPTE ST 2084: a stored value from 0 to 1 becomes 0 to 10,000 nits. */
export function pqToNits(value: number) {
  const power = Math.max(value, 0) ** (1 / 78.84375);
  return (
    10_000 *
    (Math.max(power - 0.8359375, 0) / (18.8515625 - 18.6875 * power)) **
      (1 / 0.1593017578125)
  );
}

export const bt2020ToSrgb: readonly number[] = [
  1.660491, -0.5876411, -0.0728499, -0.1245505, 1.1328999, -0.0083494,
  -0.0181508, -0.1005789, 1.1187297,
];

const maxLinear = 65_504;

export function halfToNumber(bits: number) {
  const sign = bits & 0x8000 ? -1 : 1;
  const exponent = (bits >> 10) & 31;
  const mantissa = bits & 1023;
  if (exponent === 31) return mantissa ? 0 : sign * maxLinear;
  return exponent === 0
    ? sign * mantissa * 2 ** -24
    : sign * (1 + mantissa / 1024) * 2 ** (exponent - 15);
}

function cleanFloat(value: number) {
  // The comparison with itself is false for "not a number" only.
  return value === value ? Math.min(Math.max(value, -maxLinear), maxLinear) : 0;
}

type SampleReader = (offset: number, out: Float32Array) => void;

/** Reads whole-number samples through one lookup table per channel. */
function createIntegerReader(
  { bitDepth, channels, alpha, bgr }: PixelLayout,
  data: DataView,
  curves: readonly ((value: number) => number)[],
): SampleReader | undefined {
  const createTables = (...maxima: number[]) =>
    maxima.map((max, channel) =>
      Float32Array.from({ length: max + 1 }, (_, code) =>
        curves[channel](code / max),
      ),
    );

  if (bitDepth === bitDepths.uint8 || bitDepth === bitDepths.uint16) {
    const wide = bitDepth === bitDepths.uint16;
    const max = wide ? 65_535 : 255;
    const size = wide ? 2 : 1;
    const [red, green, blue] = createTables(max, max, max);
    const get = wide
      ? (offset: number) => data.getUint16(offset, true)
      : (offset: number) => data.getUint8(offset);
    if (channels === 1) {
      return (offset, out) => {
        out[0] = out[1] = out[2] = red[get(offset)];
        out[3] = 1;
      };
    }
    const first = bgr ? 2 * size : 0;
    const last = bgr ? 0 : 2 * size;
    return (offset, out) => {
      out[0] = red[get(offset + first)];
      out[1] = green[get(offset + size)];
      out[2] = blue[get(offset + last)];
      out[3] = alpha ? get(offset + 3 * size) / max : 1;
    };
  }
  if (bitDepth === bitDepths.rgb101010) {
    const [red, green, blue] = createTables(1023, 1023, 1023);
    return (offset, out) => {
      const value = data.getUint32(offset, true);
      out[0] = red[(value >>> 20) & 1023];
      out[1] = green[(value >>> 10) & 1023];
      out[2] = blue[value & 1023];
      out[3] = 1;
    };
  }
  if (bitDepth === bitDepths.rgb555 || bitDepth === bitDepths.rgb565) {
    const greenBits = bitDepth === bitDepths.rgb565 ? 6 : 5;
    const greenMax = 2 ** greenBits - 1;
    const [red, green, blue] = createTables(31, greenMax, 31);
    return (offset, out) => {
      const value = data.getUint16(offset, true);
      out[0] = red[(value >> (5 + greenBits)) & 31];
      out[1] = green[(value >> 5) & greenMax];
      out[2] = blue[value & 31];
      out[3] = 1;
    };
  }
  return undefined;
}

/** Reads samples that hold linear light already. */
function createLinearReader(
  { bitDepth, channels, colorFormat, alpha }: PixelLayout,
  data: DataView,
): SampleReader | undefined {
  if (colorFormat === colorFormats.rgbe) {
    return (offset, out) => {
      const scale = 2 ** (data.getUint8(offset + 3) - 136);
      out[0] = data.getUint8(offset) * scale;
      out[1] = data.getUint8(offset + 1) * scale;
      out[2] = data.getUint8(offset + 2) * scale;
      out[3] = 1;
    };
  }
  let size: number;
  let get: (offset: number) => number;
  if (bitDepth === bitDepths.half) {
    const table = Float32Array.from({ length: 65_536 }, (_, bits) =>
      halfToNumber(bits),
    );
    size = 2;
    get = (offset) => table[data.getUint16(offset, true)];
  } else if (bitDepth === bitDepths.float) {
    size = 4;
    get = (offset) => cleanFloat(data.getFloat32(offset, true));
  } else if (bitDepth === bitDepths.fixed16) {
    size = 2;
    get = (offset) => data.getInt16(offset, true) / 8192;
  } else if (bitDepth === bitDepths.fixed32) {
    size = 4;
    get = (offset) => data.getInt32(offset, true) / 16_777_216;
  } else {
    return undefined;
  }
  if (channels === 1) {
    return (offset, out) => {
      out[0] = out[1] = out[2] = get(offset);
      out[3] = 1;
    };
  }
  return (offset, out) => {
    out[0] = get(offset);
    out[1] = get(offset + size);
    out[2] = get(offset + 2 * size);
    out[3] = alpha ? Math.min(Math.max(get(offset + 3 * size), 0), 1) : 1;
  };
}

function hasVisiblePixels(
  { width, height, bitsPerPixel, stride }: PixelLayout,
  readSample: SampleReader,
) {
  const out = new Float32Array(4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      readSample(y * stride + (x * bitsPerPixel) / 8, out);
      if (out[3] > 0) return true;
    }
  }
  return false;
}

/** Undefined when the file uses a colour system such as CMYK. */
export function createPicture(
  layout: PixelLayout,
  pixels: Uint8Array,
  header: Pick<PictureHeader, "transform" | "profile">,
): Picture | undefined {
  const { width, height, stride, bitsPerPixel, colorFormat, bitDepth } = layout;
  if (!Object.values<number>(colorFormats).includes(colorFormat)) {
    return undefined;
  }
  const data = new DataView(
    pixels.buffer,
    pixels.byteOffset,
    pixels.byteLength,
  );
  const profile: ColorProfile | undefined = header.profile;

  let readSample: SampleReader | undefined;
  let linear = false;
  let matrix = profile?.matrix;
  if (bitDepth !== bitDepths.one) {
    readSample = createLinearReader(layout, data);
    linear = readSample !== undefined || Boolean(profile?.pq);
    if (!readSample) {
      if (profile?.pq) matrix = bt2020ToSrgb;
      const curve = profile?.pq
        ? (value: number) => pqToNits(value) / nitsPerUnit
        : srgbToLinear;
      readSample = createIntegerReader(
        layout,
        data,
        profile?.curves ?? [curve, curve, curve],
      );
    }
    if (!readSample) return undefined;
  }
  if (layout.channels === 1) matrix = undefined;

  // Some programs leave the transparency empty. The picture is there anyway.
  const useAlpha =
    layout.alpha && readSample ? hasVisiblePixels(layout, readSample) : false;
  const { premultiplied, zeroIsWhite } = layout;

  // How to walk through the stored rows so that the picture stands upright.
  const { transform } = header;
  const swapped = transform >= 4;
  const flipX = [2, 3, 5, 7].includes(transform);
  const flipY = [1, 3, 4, 5].includes(transform);

  return {
    width: swapped ? height : width,
    height: swapped ? width : height,
    linear,
    read(x, y, out) {
      let column = swapped ? y : x;
      let row = swapped ? x : y;
      if (flipX) column = width - 1 - column;
      if (flipY) row = height - 1 - row;
      if (!readSample) {
        const bit =
          (data.getUint8(row * stride + (column >> 3)) >> (7 - (column & 7))) &
          1;
        out.fill((bit === 1) === zeroIsWhite ? 0 : 1, 0, 3);
        out[3] = 1;
        return;
      }
      readSample(row * stride + (column * bitsPerPixel) / 8, out);
      if (!useAlpha) {
        out[3] = 1;
      } else if (premultiplied && out[3] > 0) {
        out[0] /= out[3];
        out[1] /= out[3];
        out[2] /= out[3];
      }
      if (matrix) {
        const red = out[0];
        const green = out[1];
        const blue = out[2];
        out[0] = matrix[0] * red + matrix[1] * green + matrix[2] * blue;
        out[1] = matrix[3] * red + matrix[4] * green + matrix[5] * blue;
        out[2] = matrix[6] * red + matrix[7] * green + matrix[8] * blue;
      }
    },
  };
}

export interface LightLevels {
  /** Linear value that becomes the white of the normal picture. */
  readonly white: number;
  /** Linear value of the brightest light, without a few stray pixels. */
  readonly peak: number;
  /** Below this share of white, everything keeps its brightness. */
  readonly knee: number;
}

const binsPerOctave = 64;
const lowestOctave = -10;
const binCount = (16 - lowestOctave) * binsPerOctave;
const maxSamples = 2_000_000;

/** ITU-R BT.2408 puts normal white at 203 nits, close to what Windows uses. */
const usualWhite = 203 / nitsPerUnit;
/** The brightness setting for normal content in Windows ends at 480 nits. */
const highestScreenWhite = 490 / nitsPerUnit;

function toBin(value: number) {
  return value <= 0
    ? 0
    : Math.min(
        Math.max(
          Math.round((Math.log2(value) - lowestOctave) * binsPerOctave),
          0,
        ),
        binCount - 1,
      );
}

function fromBin(bin: number) {
  return 2 ** (bin / binsPerOctave + lowestOctave);
}

/**
 * Windows draws all normal windows with one white level, so a page or a menu
 * leaves many pixels with exactly the same neutral value. Skies and lamps
 * spread over many values instead.
 */
function findScreenWhite(neutral: Uint32Array, total: number) {
  for (let bin = toBin(highestScreenWhite); bin >= toBin(0.97); bin -= 1) {
    const count = neutral[bin - 1] + neutral[bin] + neutral[bin + 1];
    if (count < total * 0.002 || neutral[bin] < neutral[bin - 1]) continue;
    let around = 0;
    for (let distance = 4; distance <= 9; distance += 1) {
      around += neutral[bin - distance] + neutral[bin + distance];
    }
    if (count / 3 > (around / 12) * 8) return fromBin(bin);
  }
  return undefined;
}

export function measureLight(picture: Picture): LightLevels {
  if (!picture.linear) return { white: 1, peak: 1, knee: 1 };
  const { width, height, read } = picture;
  const step = Math.max(1, Math.ceil(Math.sqrt((width * height) / maxSamples)));
  const levels = new Uint32Array(binCount);
  const neutral = new Uint32Array(binCount);
  const pixel = new Float32Array(4);
  let total = 0;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      read(x, y, pixel);
      const highest = Math.max(pixel[0], pixel[1], pixel[2]);
      const lowest = Math.min(pixel[0], pixel[1], pixel[2]);
      const bin = toBin(highest);
      levels[bin] += 1;
      if (highest - lowest < highest * 0.015) neutral[bin] += 1;
      total += 1;
    }
  }

  const findLevel = (share: number) => {
    let above = 0;
    for (let bin = binCount - 1; bin > 0; bin -= 1) {
      above += levels[bin];
      if (above > total * share) return fromBin(bin);
    }
    return 0;
  };
  // Microsoft measures the peak the same way, without the last 0.01 percent.
  const peak = findLevel(0.0001);
  const white =
    findScreenWhite(neutral, total) ??
    Math.min(Math.max(findLevel(0.001), 1), usualWhite);

  let brighter = 0;
  for (let bin = toBin(white * 1.1); bin < binCount; bin += 1) {
    brighter += levels[bin];
  }
  return {
    white,
    peak: Math.max(peak, white),
    // The more of the picture is brighter than white, the more room it needs.
    knee: Math.min(Math.max(0.85 - (brighter / total) * 1.5, 0.5), 0.85),
  };
}

export interface ToneSettings {
  readonly gain: number;
  readonly knee: number;
  readonly peak: number;
}

/** Brightness is in stops: 1 is twice the light, -1 is half. */
export function createToneSettings(
  { white, peak, knee }: LightLevels,
  brightness: number,
): ToneSettings {
  const gain = 2 ** brightness / white;
  const scaledPeak = peak * gain;
  // Compression noise lifts plain white a little. That is not a highlight.
  if (scaledPeak <= 1.06) return { gain, knee: 1, peak: 1 };
  return { gain, knee: Math.min(knee, 0.85), peak: scaledPeak };
}

/**
 * Leaves everything below the knee alone. Above it, the curve starts with the
 * same slope, flattens out, and reaches exactly 1 at the peak (Reinhard's
 * extended curve, moved up to the knee).
 */
export function toneCurve(value: number, knee: number, peak: number) {
  if (value <= knee) return value;
  if (value >= peak) return 1;
  const room = 1 - knee;
  const over = (value - knee) / room;
  const limit = (peak - knee) / room;
  return knee + (room * over * (1 + over / (limit * limit))) / (1 + over);
}

/** Turns one linear pixel into a normal one from 0 to 1, still linear. */
export function toneMapPixel(
  pixel: Float32Array,
  { gain, knee, peak }: ToneSettings,
) {
  let red = pixel[0] * gain;
  let green = pixel[1] * gain;
  let blue = pixel[2] * gain;

  // Colours that sRGB cannot show move towards grey of the same brightness,
  // just far enough. Cutting the channels off would change their hue.
  const lowest = Math.min(red, green, blue);
  if (lowest < 0) {
    const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    if (luminance <= 0) {
      pixel[0] = pixel[1] = pixel[2] = 0;
      return;
    }
    const share = luminance / (luminance - lowest);
    red = Math.max(luminance + (red - luminance) * share, 0);
    green = Math.max(luminance + (green - luminance) * share, 0);
    blue = Math.max(luminance + (blue - luminance) * share, 0);
  }

  // One factor for all channels keeps the hue.
  const highest = Math.max(red, green, blue);
  if (highest > knee) {
    const mapped = toneCurve(highest, knee, peak);
    const scale = mapped / highest;
    // Light far above white looks white on a screen, whatever its colour. The
    // amount is the one from the Khronos PBR Neutral tone mapper, but it starts
    // at white, so that the colours of normal windows stay pure.
    const toWhite =
      1 - 1 / (0.15 * Math.max(Math.min(highest, peak) - 1, 0) + 1);
    red = red * scale + (mapped - red * scale) * toWhite;
    green = green * scale + (mapped - green * scale) * toWhite;
    blue = blue * scale + (mapped - blue * scale) * toWhite;
  }
  pixel[0] = red;
  pixel[1] = green;
  pixel[2] = blue;
}

const encodeSteps = 65_535;
let encodeTable: Uint8Array | undefined;

function getEncodeTable() {
  encodeTable ??= Uint8Array.from({ length: encodeSteps + 1 }, (_, step) =>
    Math.round(linearToSrgb(step / encodeSteps) * 255),
  );
  return encodeTable;
}

/** Writes finished RGBA rows. JPG has no transparency and gets white instead. */
export function renderRows(
  source: PictureSource,
  tone: ToneSettings,
  firstRow: number,
  rowCount: number,
  opaque: boolean,
  out: Uint8ClampedArray,
) {
  const table = getEncodeTable();
  const pixel = new Float32Array(4);
  let target = 0;
  for (let y = firstRow; y < firstRow + rowCount; y += 1) {
    for (let x = 0; x < source.width; x += 1) {
      source.read(x, y, pixel);
      toneMapPixel(pixel, tone);
      const alpha = pixel[3];
      const paper = opaque ? 255 * (1 - alpha) : 0;
      const strength = opaque ? alpha : 1;
      for (let channel = 0; channel < 3; channel += 1) {
        const step = Math.min(pixel[channel], 1) * encodeSteps + 0.5;
        out[target + channel] = table[step | 0] * strength + paper;
      }
      out[target + 3] = opaque ? 255 : alpha * 255;
      target += 4;
    }
  }
}

/** A smaller copy in linear light, so that the preview can follow the slider. */
export function createPreview(
  picture: PictureSource,
  peak: number,
  maxSide: number,
): PictureSource {
  const step = Math.max(
    1,
    Math.ceil(Math.max(picture.width, picture.height) / maxSide),
  );
  const width = Math.ceil(picture.width / step);
  const height = Math.ceil(picture.height / step);
  const data = new Float32Array(width * height * 4);
  const pixel = new Float32Array(4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const target = (y * width + x) * 4;
      const right = Math.min((x + 1) * step, picture.width);
      const bottom = Math.min((y + 1) * step, picture.height);
      let weight = 0;
      for (let sourceY = y * step; sourceY < bottom; sourceY += 1) {
        for (let sourceX = x * step; sourceX < right; sourceX += 1) {
          picture.read(sourceX, sourceY, pixel);
          const alpha = pixel[3];
          weight += alpha;
          for (let channel = 0; channel < 3; channel += 1) {
            data[target + channel] += Math.min(pixel[channel], peak) * alpha;
          }
        }
      }
      if (weight > 0) {
        for (let channel = 0; channel < 3; channel += 1) {
          data[target + channel] /= weight;
        }
      }
      data[target + 3] = weight / ((right - x * step) * (bottom - y * step));
    }
  }
  return {
    width,
    height,
    read(x, y, out) {
      const offset = (y * width + x) * 4;
      out[0] = data[offset];
      out[1] = data[offset + 1];
      out[2] = data[offset + 2];
      out[3] = data[offset + 3];
    },
  };
}
