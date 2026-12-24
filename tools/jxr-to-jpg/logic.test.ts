import { describe, expect, it } from "vitest";

import {
  maxPicturePixels,
  PictureError,
  readColorProfile,
  readPictureHeader,
} from "./container";
import {
  createPicture,
  createPreview,
  createToneSettings,
  halfToNumber,
  linearToSrgb,
  measureLight,
  type Picture,
  type PixelLayout,
  pqToNits,
  readPixelLayout,
  renderRows,
  srgbToLinear,
  toneCurve,
  toneMapPixel,
} from "./logic";
import {
  createOutputName,
  describePicture,
  describeProblem,
  sliderToStops,
} from "./output";

// Two tiny lossless pictures, written by the JPEG XR encoder of Windows.
// Four 8 x 8 blocks in half float, like a screenshot from the Xbox Game Bar.
const halfFloatFile =
  "SUm8AQgAAAALAAG8AQAQAAAAkgAAAAK8BAABAAAAAAAAAAS8BAABAAAAAAAAAIC8BAABAAAAEAAAAIG8BAABAAAAEAAAAIK8CwABAAAAAADAQoO8CwABAAAAAADAQsC8BAABAAAAogAAAMG8BAABAAAAoQAAAMK8BAABAAAAQwEAAMO8BAABAAAAPQAAAAAAAAAkw91vA07+S7GFPXd2jck6V01QSE9UTwARRMB0AA8AD2AAoAAKAACgAAAAAQAAAA8Acv8ABEKAAAEAAAEBYVrKACfKABQmAAAAAAEC+C62hhZRCCv8MYWLsgqS4wpemFL1BO34R/AIAAQIFwuvkQXXyYXkCYgsZJhYyYgsuxBZdmFVlwB0gQAAAQPww9aIMWOmGCcTEF0qGF3qRBcBxBcBzCv6wAwQQAAAQPAAAAEDRyBXTVBIT1RPABFEwAQADwAPAIAgCAAAAQAAAAgAFP8ABEKAAAEAAAEBhXfgAAAAAQIAAAAAAAAAAAAAAQNI";
// 80 nits on the left and about 1,000 nits on the right, with 10 bits in PQ.
const tenBitFile =
  "SUm8AQgAAAAJAAG8AQAQAAAAegAAAAK8BAABAAAAAAAAAAS8BAABAAAAAAAAAIC8BAABAAAACAAAAIG8BAABAAAACAAAAIK8CwABAAAAAADAQoO8CwABAAAAAADAQsC8BAABAAAAigAAAMG8BAABAAAAXAAAAAAAAAAkw91vA07+S7GFPXd2jckUV01QSE9UTwARRMB5AAcAB2AAoAAKAACgAAAAAQAAAAkALf8ABEKAAAEAAAEBxtAAAAAAAAECIYSRphIIghFAAHgAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAEDRyA=";

function fromBase64(text: string) {
  return Uint8Array.from(atob(text), (character) => character.charCodeAt(0));
}

interface Tag {
  readonly tag: number;
  readonly value: number;
  readonly type?: number;
  readonly count?: number;
}

function createFile(tags: readonly Tag[], extra = new Uint8Array(0)) {
  const directory = 8;
  const dataOffset = directory + 2 + tags.length * 12 + 4;
  const file = new Uint8Array(dataOffset + extra.length);
  const view = new DataView(file.buffer);
  file.set([0x49, 0x49, 0xbc, 1]);
  view.setUint32(4, directory, true);
  view.setUint16(directory, tags.length, true);
  tags.forEach(({ tag, value, type = 4, count = 1 }, index) => {
    const entry = directory + 2 + index * 12;
    view.setUint16(entry, tag, true);
    view.setUint16(entry + 2, type, true);
    view.setUint32(entry + 4, count, true);
    if (type === 3) view.setUint16(entry + 8, value, true);
    else view.setUint32(entry + 8, value, true);
  });
  file.set(extra, dataOffset);
  return { file, dataOffset };
}

const size = [
  { tag: 0xbc80, value: 640 },
  { tag: 0xbc81, value: 480 },
];

function getProblem(action: () => unknown) {
  try {
    action();
  } catch (error) {
    if (error instanceof PictureError) {
      return [error.problem, error.foundType].filter(Boolean).join(": ");
    }
    throw error;
  }
  return undefined;
}

/** An ICC profile with a matrix and one shared parametric or table curve. */
function createProfile(
  columns: readonly (readonly number[])[],
  curve: readonly number[],
  description = "Test",
) {
  const names = ["desc", "rXYZ", "gXYZ", "bXYZ", "rTRC", "gTRC", "bTRC"];
  const start = 132 + names.length * 12;
  const profile = new Uint8Array(start + 100 + 60 + curve.length);
  const view = new DataView(profile.buffer);
  view.setUint32(128, names.length);
  const offsets = [start, start + 100, start + 120, start + 140].concat(
    Array(3).fill(start + 160),
  );
  names.forEach((name, index) => {
    profile.set(new TextEncoder().encode(name), 132 + index * 12);
    view.setUint32(136 + index * 12, offsets[index]);
    view.setUint32(140 + index * 12, index === 0 ? 100 : 20);
  });
  profile.set(new TextEncoder().encode(`desc${description}`), start);
  columns.forEach((column, index) => {
    column.forEach((value, part) =>
      view.setInt32(
        start + 100 + index * 20 + 8 + part * 4,
        Math.round(value * 65536),
      ),
    );
  });
  profile.set(curve, start + 160);
  return profile;
}

const displayP3 = [
  [0.51512, 0.2412, -0.00105],
  [0.29198, 0.69225, 0.04189],
  [0.1571, 0.06657, 0.78407],
];
const srgbColumns = [
  [0.43607, 0.22249, 0.01392],
  [0.38515, 0.71687, 0.09708],
  [0.14307, 0.06061, 0.7141],
];
// "curv" with one entry: gamma 2.2 as 8.8 fixed point.
const gamma22 = [0x63, 0x75, 0x72, 0x76, 0, 0, 0, 0, 0, 0, 0, 1, 2, 0x33];

function layout(options: Partial<PixelLayout>): PixelLayout {
  return {
    width: 1,
    height: 1,
    stride: 16,
    bitsPerPixel: 32,
    channels: 3,
    colorFormat: 7,
    bitDepth: 1,
    premultiplied: false,
    alpha: false,
    bgr: false,
    zeroIsWhite: false,
    ...options,
  };
}

function readAt(picture: Picture | undefined, x: number, y: number) {
  const out = new Float32Array(4);
  picture?.read(x, y, out);
  return [...out];
}

function expectClose(actual: readonly number[], expected: readonly number[]) {
  expect(actual).toHaveLength(expected.length);
  expected.forEach((value, index) =>
    expect(actual[index]).toBeCloseTo(value, 3),
  );
}

function read(options: Partial<PixelLayout>, bytes: ArrayBuffer, x = 0) {
  return readAt(
    createPicture(layout(options), new Uint8Array(bytes), { transform: 0 }),
    x,
    0,
  );
}

/** A picture made of columns, each with a linear colour and a share. */
function createColumns(
  columns: readonly (readonly [number, number, number, number])[],
  linear = true,
): Picture {
  const colors = columns.flatMap(([share, ...color]) =>
    Array<number[]>(share).fill(color),
  );
  return {
    width: colors.length,
    height: 100,
    linear,
    read(x, _y, out) {
      out.set(colors[x]);
      out[3] = 1;
    },
  };
}

function render(picture: Picture, brightness = 0) {
  const out = new Uint8ClampedArray(picture.width * 4);
  renderRows(
    picture,
    createToneSettings(measureLight(picture), brightness),
    0,
    1,
    true,
    out,
  );
  return (x: number) => [...out.subarray(x * 4, x * 4 + 3)];
}

/** What a white level in Windows does to a normal color of a window. */
function onScreen(red: number, green: number, blue: number, nits: number) {
  return [red, green, blue].map(
    (value) => (srgbToLinear(value / 255) * nits) / 80,
  ) as [number, number, number];
}

describe("file header", () => {
  it("reads the size, the turn and the HDR10 mark", () => {
    const { file } = createFile([
      { tag: 0xa001, value: 2084, type: 3 },
      { tag: 0xbc02, value: 5 },
      ...size,
    ]);
    expect(readPictureHeader(file)).toEqual({
      width: 640,
      height: 480,
      transform: 5,
      profile: { pq: true },
    });
  });

  it("recognises other picture types and says which", () => {
    const png = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10);
    expect(getProblem(() => readPictureHeader(png))).toBe(
      "wrong-type: a PNG picture",
    );
    expect(
      getProblem(() => readPictureHeader(new TextEncoder().encode("Hello"))),
    ).toBe("wrong-type");
    expect(getProblem(() => readPictureHeader(new Uint8Array(0)))).toBe(
      "empty",
    );
  });

  it("finds a file whose end is missing at any point", () => {
    const file = fromBase64(halfFloatFile);
    expect(getProblem(() => readPictureHeader(file))).toBeUndefined();
    for (let length = 3; length < file.length - 60; length += 7) {
      expect(
        getProblem(() => readPictureHeader(file.subarray(0, length))),
      ).toBe("incomplete");
    }
  });

  it("refuses sizes of zero and sizes beyond the limit", () => {
    expect(getProblem(() => readPictureHeader(createFile([]).file))).toBe(
      "damaged",
    );
    const huge = createFile([
      { tag: 0xbc80, value: 0xffffffff },
      { tag: 0xbc81, value: 0xffffffff },
    ]);
    expect(getProblem(() => readPictureHeader(huge.file))).toBe(
      "too-many-pixels",
    );
    const largest = Math.sqrt(maxPicturePixels);
    const allowed = createFile([
      { tag: 0xbc80, value: largest },
      { tag: 0xbc81, value: largest },
    ]);
    expect(readPictureHeader(allowed.file).width).toBe(largest);
  });

  it("ignores a color profile that points outside the file", () => {
    const { file } = createFile([
      { tag: 0x8773, value: 0xfffffff0, type: 7, count: 500 },
      ...size,
    ]);
    expect(readPictureHeader(file).profile).toBeUndefined();
  });
});

describe("color profiles", () => {
  it("converts Display P3 to sRGB", () => {
    const profile = readColorProfile(createProfile(displayP3, gamma22));
    const matrix = profile?.matrix ?? [];
    // Pure Display P3 red in linear sRGB, a published reference value.
    expect(matrix[0]).toBeCloseTo(1.225, 2);
    expect(matrix[3]).toBeCloseTo(-0.042, 2);
    expect(matrix[6]).toBeCloseTo(-0.02, 2);
    // White stays white.
    for (const row of [0, 3, 6]) {
      expect(matrix[row] + matrix[row + 1] + matrix[row + 2]).toBeCloseTo(1, 2);
    }
    expect(profile?.curves?.[0](0.5)).toBeCloseTo(0.5 ** 2.2, 3);
  });

  it("needs no matrix for sRGB, and spots HDR10 by its name", () => {
    expect(
      readColorProfile(createProfile(srgbColumns, gamma22))?.matrix,
    ).toBeUndefined();
    expect(
      readColorProfile(createProfile(displayP3, gamma22, "Rec2020 ST.2084")),
    ).toEqual({ pq: true });
  });

  it("reads tables and the sRGB formula", () => {
    const table = [0x63, 0x75, 0x72, 0x76, 0, 0, 0, 0, 0, 0, 0, 3].concat([
      0, 0, 0x40, 0, 0xff, 0xff,
    ]);
    const curve = readColorProfile(createProfile(srgbColumns, table))
      ?.curves?.[1];
    expect(curve?.(0)).toBe(0);
    expect(curve?.(0.25)).toBeCloseTo(0.125, 3);
    expect(curve?.(1)).toBe(1);

    const formula = new Uint8Array(32);
    const view = new DataView(formula.buffer);
    formula.set([0x70, 0x61, 0x72, 0x61]);
    view.setUint16(8, 3);
    [2.4, 1 / 1.055, 0.055 / 1.055, 1 / 12.92, 0.04045].forEach(
      (value, index) =>
        view.setInt32(12 + index * 4, Math.round(value * 65536)),
    );
    const srgb = readColorProfile(createProfile(srgbColumns, [...formula]))
      ?.curves?.[2];
    for (const value of [0, 0.02, 0.5, 1]) {
      expect(srgb?.(value)).toBeCloseTo(srgbToLinear(value), 3);
    }
  });

  it("survives broken profiles", () => {
    const profile = createProfile(displayP3, gamma22);
    for (let length = 0; length < profile.length - 2; length += 5) {
      expect(readColorProfile(profile.subarray(0, length))).toBeUndefined();
    }
  });
});

describe("light values", () => {
  it("matches the sRGB reference values and returns every code", () => {
    expect(srgbToLinear(0.5)).toBeCloseTo(0.214041, 6);
    expect(linearToSrgb(0.18)).toBeCloseTo(0.461356, 6);
    for (let code = 0; code < 256; code += 1) {
      expect(Math.round(linearToSrgb(srgbToLinear(code / 255)) * 255)).toBe(
        code,
      );
    }
  });

  it("matches the reference values of SMPTE ST 2084", () => {
    expect(pqToNits(0)).toBe(0);
    expect(pqToNits(1)).toBeCloseTo(10_000, 6);
    expect(pqToNits(0.5)).toBeCloseTo(92.2457, 3);
    // Microsoft names 497 of 1023 as the value for 80 nits.
    expect(pqToNits(497 / 1023)).toBeCloseTo(80, 0);
    // ITU-R BT.2408 names 58 percent as the value for 203 nits.
    expect(pqToNits(0.5807)).toBeCloseTo(203, 0);
  });

  it("reads half precision numbers", () => {
    expect(halfToNumber(0x3c00)).toBe(1);
    expect(halfToNumber(0x4100)).toBe(2.5);
    expect(halfToNumber(0xbc00)).toBe(-1);
    expect(halfToNumber(0x0001)).toBe(2 ** -24);
    expect(halfToNumber(0x7bff)).toBe(65_504);
    expect(halfToNumber(0x7c00)).toBe(65_504);
    expect(halfToNumber(0x7e00)).toBe(0);
  });
});

describe("pixel formats", () => {
  it("reads 8 bit pixels in both channel orders", () => {
    const bytes = Uint8Array.of(255, 128, 0, 51).buffer;
    const half = srgbToLinear(128 / 255);
    expectClose(read({}, bytes), [1, half, 0, 1]);
    expectClose(read({ bgr: true, alpha: true, channels: 4 }, bytes), [
      0,
      half,
      1,
      0.2,
    ]);
  });

  it("undoes premultiplied transparency", () => {
    const bytes = Float32Array.of(1, 0.5, 0.25, 0.5).buffer;
    expectClose(
      read(
        {
          bitDepth: 7,
          bitsPerPixel: 128,
          channels: 4,
          alpha: true,
          premultiplied: true,
        },
        bytes,
      ),
      [2, 1, 0.5, 0.5],
    );
  });

  it("shows a picture whose transparency was left empty", () => {
    const bytes = Uint8Array.of(255, 255, 255, 0).buffer;
    expectClose(read({ alpha: true, channels: 4 }, bytes), [1, 1, 1, 1]);
  });

  it("reads packed, fixed point, shared exponent and grey pixels", () => {
    expectClose(
      read({ bitDepth: 9 }, Uint32Array.of((1023 << 20) | 1023).buffer),
      [1, 0, 1, 1],
    );
    expectClose(
      read(
        { bitDepth: 10, bitsPerPixel: 16 },
        Uint16Array.of((31 << 11) | (63 << 5)).buffer,
      ),
      [1, 1, 0, 1],
    );
    expectClose(
      read(
        { bitDepth: 8, bitsPerPixel: 16 },
        Uint16Array.of((31 << 5) | 31).buffer,
      ),
      [0, 1, 1, 1],
    );
    expectClose(
      read(
        { bitDepth: 3, bitsPerPixel: 48 },
        Int16Array.of(8192, -4096, 32767).buffer,
      ),
      [1, -0.5, 3.9999, 1],
    );
    expectClose(
      read(
        { bitDepth: 6, bitsPerPixel: 96 },
        Int32Array.of(2 ** 24, 2 ** 25, -(2 ** 23)).buffer,
      ),
      [1, 2, -0.5, 1],
    );
    expectClose(
      read({ colorFormat: 8 }, Uint8Array.of(128, 64, 0, 130).buffer),
      [2, 1, 0, 1],
    );
    expectClose(
      read(
        { colorFormat: 0, channels: 1, bitDepth: 2, bitsPerPixel: 16 },
        Uint16Array.of(65_535).buffer,
      ),
      [1, 1, 1, 1],
    );
  });

  it("reads black and white pictures with either meaning", () => {
    const options = {
      width: 8,
      bitDepth: 0,
      bitsPerPixel: 1,
      channels: 1,
      colorFormat: 0,
    };
    const bytes = Uint8Array.of(0b01000000).buffer;
    expect(read(options, bytes, 0)[0]).toBe(0);
    expect(read(options, bytes, 1)[0]).toBe(1);
    expect(read({ ...options, zeroIsWhite: true }, bytes, 0)[0]).toBe(1);
  });

  it("keeps values that are not numbers out of the picture", () => {
    expect(
      read(
        { bitDepth: 7, bitsPerPixel: 96 },
        Float32Array.of(NaN, Infinity, 1).buffer,
      ),
    ).toEqual([0, 65_504, 1, 1]);
  });

  it("refuses CMYK", () => {
    expect(
      createPicture(layout({ colorFormat: 4 }), new Uint8Array(16), {
        transform: 0,
      }),
    ).toBeUndefined();
  });

  it("turns pictures the way Windows does", () => {
    // Stored as 1 2 3 / 4 5 6. Expected rows come from the Windows decoder.
    const pixels = new Uint8Array(32);
    pixels.set([1, 2, 3]);
    pixels.set([4, 5, 6], 16);
    const expected = [
      "123/456",
      "456/123",
      "321/654",
      "654/321",
      "41/52/63",
      "63/52/41",
      "14/25/36",
      "36/25/14",
    ];
    expected.forEach((text, transform) => {
      const picture = createPicture(
        layout({
          width: 3,
          height: 2,
          channels: 1,
          colorFormat: 0,
          bitsPerPixel: 8,
        }),
        pixels,
        { transform },
      )!;
      const rows = Array.from({ length: picture.height }, (_, y) =>
        Array.from({ length: picture.width }, (_, x) =>
          Math.round(linearToSrgb(readAt(picture, x, y)[0]) * 255),
        ).join(""),
      );
      expect(rows.join("/")).toBe(text);
    });
  });
});

describe("tone curve", () => {
  it("leaves values below the knee alone and ends at white", () => {
    expect(toneCurve(0.4, 0.8, 5)).toBe(0.4);
    expect(toneCurve(0.8, 0.8, 5)).toBe(0.8);
    expect(toneCurve(5, 0.8, 5)).toBe(1);
    expect(toneCurve(9, 0.8, 5)).toBe(1);
  });

  it("follows the formula, never falls and has no corner", () => {
    // (1 + 1 / 21 ** 2) / 2 of the room above the knee.
    expect(toneCurve(1, 0.8, 5)).toBeCloseTo(0.90023, 5);
    let last = 0;
    for (let value = 0; value <= 5; value += 0.01) {
      const next = toneCurve(value, 0.8, 5);
      expect(next).toBeGreaterThan(last - 1e-9);
      last = next;
    }
    expect((toneCurve(0.8001, 0.8, 5) - 0.8) / 0.0001).toBeCloseTo(1, 2);
  });

  it("changes nothing when there are no highlights", () => {
    for (const value of [0.1, 0.85, 0.95, 1]) {
      expect(toneCurve(value, 0.8, 1)).toBeCloseTo(value, 10);
    }
  });

  it("keeps the hue of bright colors", () => {
    const pixel = Float32Array.of(0.9, 0.45, 0.225, 1);
    toneMapPixel(pixel, { gain: 1, knee: 0.5, peak: 10 });
    expect(pixel[0]).toBeLessThan(0.9);
    expect(pixel[1] / pixel[0]).toBeCloseTo(0.5, 5);
    expect(pixel[2] / pixel[0]).toBeCloseTo(0.25, 5);
  });

  it("lets very bright light turn white, in the same order", () => {
    const pixel = Float32Array.of(20, 10, 2, 1);
    toneMapPixel(pixel, { gain: 1, knee: 0.5, peak: 20 });
    expect(pixel[0]).toBeCloseTo(1, 5);
    expect(pixel[1]).toBeGreaterThan(0.8);
    expect(pixel[2]).toBeGreaterThan(0.6);
    expect(pixel[1]).toBeGreaterThan(pixel[2]);
  });

  it("brings colors outside sRGB back without changing their brightness", () => {
    const pixel = Float32Array.of(0.6, 0.1, -0.05, 1);
    const luminance = 0.2126 * 0.6 + 0.7152 * 0.1 - 0.0722 * 0.05;
    toneMapPixel(pixel, { gain: 1, knee: 1, peak: 1 });
    expect(pixel[2]).toBeCloseTo(0, 6);
    expect(
      0.2126 * pixel[0] + 0.7152 * pixel[1] + 0.0722 * pixel[2],
    ).toBeCloseTo(luminance, 6);
    const black = Float32Array.of(-1, -1, 0.1, 1);
    toneMapPixel(black, { gain: 1, knee: 1, peak: 1 });
    expect([...black.subarray(0, 3)]).toEqual([0, 0, 0]);
  });
});

describe("automatic brightness", () => {
  it.each([80, 200, 240, 300, 480])(
    "gives a desktop at %i nits its normal colors back",
    (nits) => {
      const at = render(
        createColumns([
          [600, ...onScreen(255, 255, 255, nits)],
          [200, ...onScreen(243, 243, 243, nits)],
          [100, ...onScreen(32, 32, 32, nits)],
          [100, ...onScreen(0, 120, 215, nits)],
        ]),
      );
      // The white level is found to within one percent.
      const expected = [255, 243, 32, 0];
      [100, 700, 850, 950].forEach((x, index) =>
        expect(Math.abs(at(x)[0] - expected[index])).toBeLessThanOrEqual(2),
      );
      expect(Math.abs(at(950)[2] - 215)).toBeLessThanOrEqual(2);
    },
  );

  it("keeps windows as they are next to an HDR video", () => {
    const video = Array.from(
      { length: 50 },
      (_, index) =>
        [1, 3 + index / 5, 2 + index / 8, 1] as [
          number,
          number,
          number,
          number,
        ],
    );
    const picture = createColumns([
      [700, ...onScreen(255, 255, 255, 240)],
      [250, ...onScreen(128, 128, 128, 240)],
      ...video,
    ]);
    const light = measureLight(picture);
    expect(light.white * 80).toBeGreaterThan(236);
    expect(light.white * 80).toBeLessThan(244);
    const at = render(picture);
    expect(at(100)[0]).toBeGreaterThanOrEqual(240);
    expect(at(800)[0]).toBeGreaterThanOrEqual(127);
    expect(at(800)[0]).toBeLessThanOrEqual(129);
    expect(at(999)[0]).toBe(255);
    expect(at(960)[0]).toBeLessThan(255);
  });

  it("uses the usual white level for a game, and ignores lamps", () => {
    const scene = Array.from(
      { length: 990 },
      (_, index) =>
        [1, index / 200, index / 300, index / 400] as [
          number,
          number,
          number,
          number,
        ],
    );
    const light = measureLight(createColumns([...scene, [10, 60, 60, 60]]));
    expect(light.white * 80).toBeCloseTo(203, 5);
    expect(light.peak).toBeCloseTo(60, 0);
    expect(light.knee).toBeGreaterThanOrEqual(0.5);
  });

  it("does not touch pictures that are not HDR", () => {
    const codes = [0, 1, 17, 128, 200, 254, 255];
    const picture = createColumns(
      codes.map((code) => [1, ...onScreen(code, code, code, 80)]),
      false,
    );
    const at = render(picture);
    codes.forEach((code, x) => expect(at(x)).toEqual([code, code, code]));
  });

  it("follows the brightness setting without cutting white off early", () => {
    const picture = createColumns(
      [
        [1, 0.2, 0.2, 0.2],
        [1, 0.6, 0.6, 0.6],
        [1, 1, 1, 1],
      ],
      false,
    );
    const brighter = render(picture, 1);
    expect(brighter(0)[0]).toBe(Math.round(linearToSrgb(0.4) * 255));
    expect(brighter(1)[0]).toBeLessThan(brighter(2)[0]);
    expect(brighter(2)[0]).toBe(255);
    const darker = render(picture, -1);
    expect(darker(2)[0]).toBe(Math.round(linearToSrgb(0.5) * 255));
  });

  it("puts transparent pixels on white for JPG only", () => {
    const picture: Picture = {
      width: 1,
      height: 1,
      linear: false,
      read: (_x, _y, out) => out.set([0, 0, 0, 0.5]),
    };
    const tone = createToneSettings(measureLight(picture), 0);
    const out = new Uint8ClampedArray(4);
    renderRows(picture, tone, 0, 1, true, out);
    expect([...out]).toEqual([128, 128, 128, 255]);
    renderRows(picture, tone, 0, 1, false, out);
    expect([...out]).toEqual([0, 0, 0, 128]);
  });

  it("averages light for the preview and covers the last row", () => {
    const values = [0, 2, 4, 6, 8];
    const preview = createPreview(
      {
        width: 5,
        height: 1,
        read: (x, _y, out) => out.set([values[x], 0, 0, 1]),
      },
      7,
      3,
    );
    expect(preview.width).toBe(3);
    const out = new Float32Array(4);
    const reds = [0, 1, 2].map((x) => {
      preview.read(x, 0, out);
      return out[0];
    });
    expect(reds).toEqual([1, 5, 7]);
  });
});

describe("the decoder package", () => {
  async function decode(data: Uint8Array) {
    // The package has no type declarations.
    const name = "@kreijstal/jxrlib-wasm/jxrlib.mjs";
    const { default: createDecoder } = (await import(
      /* @vite-ignore */ name
    )) as {
      default: (options: object) => Promise<{
        HEAPU8: Uint8Array;
        HEAP32: Int32Array;
        _malloc: (bytes: number) => number;
        _jxr_decode: (data: number, size: number, info: number) => number;
      }>;
    };
    const decoder = await createDecoder({ print() {}, printErr() {} });
    const input = decoder._malloc(data.length);
    const info = decoder._malloc(64);
    decoder.HEAPU8.set(data, input);
    const pixels = decoder._jxr_decode(input, data.length, info);
    const words = decoder.HEAP32.slice(info / 4, info / 4 + 16);
    return { pixels, words, memory: decoder.HEAPU8.subarray(pixels) };
  }

  it("returns the light that was written to a half float file", async () => {
    const file = fromBase64(halfFloatFile);
    const { words, memory } = await decode(file);
    const picture = createPicture(
      readPixelLayout(words),
      memory,
      readPictureHeader(file),
    );
    expect(picture?.linear).toBe(true);
    expectClose(readAt(picture, 2, 2), [2.5, 2.5, 2.5, 1]);
    expectClose(readAt(picture, 12, 2), [12.5, 6, 0.5, 1]);
    expectClose(readAt(picture, 2, 12), [-0.125, 0.75, 0.25, 1]);
    expectClose(readAt(picture, 12, 12), [0.5, 0.25, 0.125, 1]);
  });

  it("reads HDR10 pixels", async () => {
    const file = fromBase64(tenBitFile);
    const { words, memory } = await decode(file);
    const picture = createPicture(readPixelLayout(words), memory, {
      transform: 0,
      profile: { pq: true },
    });
    const [dark, bright] = [readAt(picture, 1, 4), readAt(picture, 6, 4)];
    dark.forEach((value) => expect(value).toBeCloseTo(1, 1));
    bright
      .slice(0, 3)
      .forEach((value) =>
        expect(value * 80).toBeCloseTo(pqToNits(769 / 1023), 0),
      );
  });

  it("reports a broken file instead of a picture", async () => {
    const file = fromBase64(halfFloatFile);
    file.fill(0, 170, 260);
    const { pixels, words } = await decode(file);
    expect(pixels).toBe(0);
    expect(words[0]).toBeLessThan(0);
  });
});

describe("texts and names", () => {
  it("names the results", () => {
    const used = new Set<string>();
    expect(createOutputName("Spiel Übersicht.jxr", "image/jpeg", used)).toBe(
      "Spiel Übersicht.jpg",
    );
    expect(createOutputName("Spiel Übersicht.wdp", "image/jpeg", used)).toBe(
      "Spiel Übersicht (2).jpg",
    );
    expect(createOutputName(".jxr", "image/webp")).toBe("picture.webp");
  });

  it("explains what the file is", () => {
    expect(describeProblem("wrong-type", "a PNG picture")).toContain(
      "This file is a PNG picture",
    );
    expect(describeProblem("wrong-type")).toContain(".jxr");
    expect(describePicture(1457.6)).toContain("1,500 nits");
    expect(describePicture(undefined)).toContain("not HDR");
  });

  it("maps the slider to three stops each way", () => {
    expect([-100, 0, 50].map(sliderToStops)).toEqual([-3, 0, 1.5]);
  });
});
