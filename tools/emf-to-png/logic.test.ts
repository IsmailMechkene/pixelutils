import { gzipSync } from "node:zlib";

import { DOMParser } from "@xmldom/xmldom";
import { describe, expect, it } from "vitest";

import { snapRects } from "./canvas";
import { decodeDib } from "./dib";
import {
  createBudget,
  isEncoded,
  MetafileError,
  spreadStops,
  type Drawing,
  type ImageOperation,
  type PathOperation,
  type TextOperation,
} from "./drawing";
import { getPathBox, invert, multiply, rectPath, transform } from "./geometry";
import {
  getOtherFormat,
  getOutputName,
  getOutputSize,
  getProblemMessage,
  joinList,
  parseMetafile,
  readMetafile,
  unpackGzip,
} from "./logic";
import { createSvg } from "./svg";

const u16 = (...values: number[]) =>
  values.flatMap((value) => [value & 255, (value >> 8) & 255]);
const u32 = (...values: number[]) =>
  values.flatMap((value) => [
    value & 255,
    (value >>> 8) & 255,
    (value >>> 16) & 255,
    (value >>> 24) & 255,
  ]);
const f32 = (...values: number[]) => [
  ...new Uint8Array(new Float32Array(values).buffer),
];
const ascii = (text: string) => [...text].map((sign) => sign.charCodeAt(0));
const utf16 = (text: string) =>
  u16(...Array.from({ length: text.length }, (_, at) => text.charCodeAt(at)));
const pad = (bytes: readonly number[], size: number) => [
  ...bytes,
  ...new Array<number>((size - (bytes.length % size)) % size).fill(0),
];

const wmfRecord = (code: number, data: readonly number[] = []) => {
  const body = pad(data, 2);
  return [...u32(3 + body.length / 2), ...u16(code), ...body];
};
const wmfEnd = [...u32(3), ...u16(0)];
const wmfHeader = [
  ...u16(1, 9, 0x300),
  ...u32(0),
  ...u16(8),
  ...u32(0),
  ...u16(0),
];

function createWmf(
  records: readonly (readonly number[])[],
  { placeable = true, end = true } = {},
) {
  return new Uint8Array([
    ...(placeable
      ? [
          ...u32(0x9ac6cdd7),
          ...u16(0, 0, 0, 1440, 720, 1440),
          ...u32(0),
          ...u16(0),
        ]
      : []),
    ...wmfHeader,
    ...records.flat(),
    ...(end ? wmfEnd : []),
  ]);
}

const wmfWindow = [
  wmfRecord(0x20b, u16(0, 0)),
  wmfRecord(0x20c, u16(720, 1440)),
];
const wmfRedBrush = [
  wmfRecord(0x2fc, [...u16(0), ...u32(0x0000ff), ...u16(0)]),
  wmfRecord(0x12d, u16(0)),
];
const wmfRectangle = wmfRecord(0x41b, u16(360, 720, 0, 0));

const emfRecord = (type: number, data: readonly number[] = []) => {
  const body = pad(data, 4);
  return [...u32(type, 8 + body.length), ...body];
};
const emfEnd = emfRecord(14, u32(0, 0, 20));

/** A screen of 1000 by 1000 dots with 4 dots for each millimetre. */
function createEmf(
  records: readonly (readonly number[])[],
  { frame = [0, 0, 5000, 2500], end = true } = {},
) {
  const header = [
    ...u32(0, 0, 199, 99),
    ...u32(...frame),
    ...u32(0x464d4520, 0x10000, 0, records.length + 2),
    ...u16(4, 0),
    ...u32(0, 0, 0),
    ...u32(1000, 1000),
    ...u32(250, 250),
    ...u32(0, 0, 0),
  ];
  return new Uint8Array([
    ...emfRecord(1, header),
    ...records.flat(),
    ...(end ? emfEnd : []),
  ]);
}

const emfPlus = (records: readonly (readonly number[])[]) => {
  const body = [...ascii("EMF+"), ...records.flat()];
  return emfRecord(70, [...u32(body.length), ...body]);
};
const plusRecord = (type: number, flags: number, data: readonly number[]) => [
  ...u16(type, flags),
  ...u32(12 + data.length, data.length),
  ...data,
];

function createDib(
  depth: number,
  width: number,
  height: number,
  bits: readonly number[],
  { compression = 0, palette = [] as readonly number[] } = {},
) {
  return new Uint8Array([
    ...u32(40, width, height),
    ...u16(1, depth),
    ...u32(compression, bits.length, 0, 0, palette.length, 0),
    ...u32(...palette),
    ...bits,
  ]);
}

function decodePixels(dib: Uint8Array) {
  const image = decodeDib(dib, undefined, createBudget());
  if (!image || isEncoded(image)) throw new Error("not decoded");
  return Array.from({ length: image.data.length / 4 }, (_, index) =>
    [...image.data.subarray(index * 4, index * 4 + 3)].join(","),
  );
}

const getPaths = (drawing: Drawing) =>
  drawing.operations.filter(
    (operation): operation is PathOperation => operation.type === "path",
  );

/** Behind text, Windows paints a paper colour by default. */
function getText(drawing: Drawing) {
  const text = drawing.operations.find(
    (operation): operation is TextOperation => operation.type === "text",
  );
  if (!text) throw new Error("no text");
  return text;
}

function getProblem(action: () => unknown) {
  try {
    action();
  } catch (error) {
    return error instanceof MetafileError ? error.problem : error;
  }
  return undefined;
}

const red = { r: 255, g: 0, b: 0, a: 1 };

describe("WMF", () => {
  it("draws a filled shape at the size in the header", () => {
    const drawing = parseMetafile(
      createWmf([...wmfWindow, ...wmfRedBrush, wmfRectangle]),
    );
    expect([drawing.width, drawing.height]).toEqual([96, 48]);
    const [shape] = getPaths(drawing);
    expect(shape.fill).toEqual({ type: "solid", color: red });
    const box = getPathBox(shape.path);
    expect(box?.width).toBeCloseTo(720, -1);
    expect(box?.height).toBeCloseTo(360, -1);
    expect(drawing.missing).toEqual([]);
  });

  it("opens files without a size header", () => {
    const drawing = parseMetafile(
      createWmf([...wmfWindow, wmfRectangle], { placeable: false }),
    );
    expect(drawing.width / drawing.height).toBeCloseTo(2);
    expect(getPaths(drawing)).toHaveLength(1);
  });

  it("reads text with its widths and code page", () => {
    const font = [
      ...u16(-240, 0, 0, 0, 700),
      1,
      0,
      0,
      204,
      ...u16(0, 0),
      ...ascii("Arial"),
      0,
    ];
    const drawing = parseMetafile(
      createWmf([
        ...wmfWindow,
        wmfRecord(0x2fb, font),
        wmfRecord(0x12d, u16(0)),
        wmfRecord(0xa32, [
          ...u16(100, 200, 3, 0),
          ...[0xc4, 0xe0, 0x21, 0],
          ...u16(150, 120, 60),
        ]),
      ]),
    );
    const text = getText(drawing);
    expect(text.cells.join("")).toBe("\u0414\u0430!");
    expect(text.font).toMatchObject({
      family: "Arial",
      weight: 700,
      italic: true,
    });
    const scale = Math.hypot(text.matrix[0], text.matrix[1]);
    expect(text.positions?.map((value) => Math.round(value * scale))).toEqual([
      0, 150, 270,
    ]);
  });

  it("joins a mask and a picture into one transparent picture", () => {
    const stretch = (rop: number, dib: Uint8Array) =>
      wmfRecord(0xf43, [
        ...u32(rop),
        ...u16(0, 1, 2, 0, 0, 100, 200, 0, 0),
        ...dib,
      ]);
    const drawing = parseMetafile(
      createWmf([
        ...wmfWindow,
        stretch(0x8800c6, createDib(24, 2, 1, [0, 0, 0, 255, 255, 255, 0, 0])),
        stretch(0xee0086, createDib(24, 2, 1, [0, 0, 255, 0, 0, 0, 0, 0])),
      ]),
    );
    expect(drawing.operations).toHaveLength(1);
    const { image, blend } = drawing.operations[0] as ImageOperation;
    expect(blend).toBe("normal");
    if (isEncoded(image)) throw new Error("not decoded");
    expect([...image.data]).toEqual([255, 0, 0, 255, 0, 0, 0, 0]);
  });

  it("keeps what is left of a file that was cut off", () => {
    const whole = createWmf([...wmfWindow, wmfRectangle, wmfRectangle]);
    const drawing = parseMetafile(whole.subarray(0, whole.length - 12));
    expect(getPaths(drawing).length).toBeGreaterThan(0);
    expect(drawing.missing).toContain("the end of the file, which is cut off");
  });

  it("tells an empty picture from a damaged one", () => {
    expect(getProblem(() => parseMetafile(createWmf(wmfWindow)))).toBe("empty");
    expect(getProblem(() => parseMetafile(createWmf([], { end: false })))).toBe(
      "damaged",
    );
  });
});

describe("EMF", () => {
  const polygon16 = emfRecord(86, [
    ...u32(0, 0, 100, 50, 3),
    ...u16(0, 0, 100, 0, 100, 50),
  ]);

  it("uses the frame for the size and draws polygons", () => {
    const drawing = parseMetafile(
      createEmf([
        emfRecord(39, u32(1, 0, 0x0000ff, 0)),
        emfRecord(37, u32(1)),
        polygon16,
        emfRecord(3, u32(0, 0, 100, 50, 3, 0, 0, 100, 0, 100, 50)),
      ]),
    );
    // 50 by 25 millimetres.
    expect(drawing.width).toBeCloseTo((50 / 25.4) * 96, 0);
    expect(drawing.height).toBeCloseTo((25 / 25.4) * 96, 0);
    const paths = getPaths(drawing);
    expect(paths).toHaveLength(2);
    expect(paths[0].path).toEqual(paths[1].path);
    expect(paths[0].path.slice(0, 9)).toEqual([
      "M",
      0,
      0,
      "L",
      100,
      0,
      "L",
      100,
      50,
    ]);
    expect(paths[0].fill).toEqual({ type: "solid", color: red });
  });

  it("applies window and viewport sizes and clips", () => {
    const drawing = parseMetafile(
      createEmf([
        emfRecord(17, u32(8)),
        emfRecord(9, u32(1000, 1000)),
        emfRecord(11, u32(100, 200)),
        emfRecord(30, u32(0, 0, 500, 500)),
        polygon16,
      ]),
    );
    const [shape] = getPaths(drawing);
    expect(shape.path.slice(3, 9)).toEqual(["L", 10, 0, "L", 10, 10]);
    expect(shape.clip).toHaveLength(1);
    expect(getPathBox(shape.clip[0].path)).toMatchObject({
      width: 50,
      height: 100,
    });
  });

  it("reads Unicode text with the widths from the file", () => {
    const text = "\u00c4\u65e5x";
    const drawing = parseMetafile(
      createEmf([
        emfRecord(84, [
          ...u32(0, 0, 100, 20, 1),
          ...f32(1, 1),
          ...u32(10, 20, text.length, 76, 0, 0, 0, 0, 0, 84),
          ...pad(utf16(text), 4),
          ...u32(12, 16, 8),
        ]),
      ]),
    );
    const operation = getText(drawing);
    expect(operation.cells.join("")).toBe(text);
    expect(operation.positions).toEqual([0, 12, 28]);
  });

  it("skips damaged records and wild object numbers", () => {
    const drawing = parseMetafile(
      createEmf([
        emfRecord(37, u32(0xfffffff0)),
        emfRecord(37, u32(77)),
        emfRecord(86, [...u32(0, 0, 100, 50, 0x7fffffff), ...u16(1, 1)]),
        emfRecord(4242, u32(1, 2, 3)),
        polygon16,
      ]),
    );
    expect(getPaths(drawing).length).toBeGreaterThan(0);
  });

  it("reports a file that was cut off", () => {
    const drawing = parseMetafile(createEmf([polygon16], { end: false }));
    expect(drawing.missing).toContain("the end of the file, which is cut off");
  });

  it("stops at more commands than a browser can draw", () => {
    const budget = { ...createBudget(), operations: 3 };
    const bytes = createEmf(new Array<number[]>(5).fill(polygon16));
    expect(getProblem(() => parseMetafile(bytes, budget))).toBe("too-complex");
  });
});

describe("EMF+", () => {
  const header = plusRecord(0x4001, 0, u32(0xdbc01002, 0, 96, 96));

  it("draws half transparent colours", () => {
    const drawing = parseMetafile(
      createEmf([
        emfPlus([
          header,
          plusRecord(0x400a, 0x8000, [
            ...u32(0x80ff0000, 1),
            ...f32(10, 20, 30, 40),
          ]),
        ]),
      ]),
    );
    const [shape] = getPaths(drawing);
    expect(getPathBox(shape.path)).toEqual({
      x: 10,
      y: 20,
      width: 30,
      height: 40,
    });
    expect(shape.fill).toMatchObject({ color: { r: 255, g: 0, b: 0 } });
    if (shape.fill?.type !== "solid") throw new Error("no colour");
    expect(shape.fill.color.a).toBeCloseTo(0.5, 2);
  });

  it("draws linear gradients from a stored brush", () => {
    const brush = [
      ...u32(0xdbc01002, 4, 0, 0),
      ...f32(0, 0, 100, 50),
      ...u32(0xffff0000, 0xff0000ff, 0, 0),
    ];
    const drawing = parseMetafile(
      createEmf([
        emfPlus([
          header,
          plusRecord(0x4008, 0x100 | 3, brush),
          plusRecord(0x400a, 0, [...u32(3, 1), ...f32(0, 0, 100, 50)]),
        ]),
      ]),
    );
    const [{ fill }] = getPaths(drawing);
    if (fill?.type !== "linear") throw new Error("no gradient");
    expect(fill.stops[0].color).toEqual(red);
    expect(fill.stops.at(-1)?.color).toEqual({ r: 0, g: 0, b: 255, a: 1 });
    expect(fill.x2 - fill.x1).toBeCloseTo(100);
  });

  it("survives damaged records", () => {
    const drawing = parseMetafile(
      createEmf([
        emfPlus([
          header,
          plusRecord(0x400a, 0x8000, u32(0xffff0000, 900)),
          plusRecord(0x400a, 0x8000, [
            ...u32(0xffff0000, 1),
            ...f32(0, 0, 5, 5),
          ]),
        ]),
      ]),
    );
    expect(getPaths(drawing)).toHaveLength(1);
    expect(drawing.missing).toContain("damaged drawing commands");
  });
});

describe("bitmaps", () => {
  const palette = [0x000000, 0xff0000, 0x00ff00, 0x0000ff];

  it("reads palettes, bottom row first", () => {
    expect(
      decodePixels(
        createDib(1, 2, 2, [0x40, 0, 0, 0, 0x80, 0, 0, 0], {
          palette: [0, 0xffffff],
        }),
      ),
    ).toEqual(["255,255,255", "0,0,0", "0,0,0", "255,255,255"]);
    expect(
      decodePixels(createDib(4, 2, 1, [0x12, 0, 0, 0], { palette })),
    ).toEqual(["255,0,0", "0,255,0"]);
    expect(decodePixels(createDib(8, 2, 1, [3, 1, 0, 0], { palette }))).toEqual(
      ["0,0,255", "255,0,0"],
    );
  });

  it("reads 16, 24 and 32 bits", () => {
    expect(decodePixels(createDib(16, 2, 1, u16(0x7c00, 0x1f)))).toEqual([
      "255,0,0",
      "0,0,255",
    ]);
    expect(decodePixels(createDib(24, 1, 1, [1, 2, 3, 0]))).toEqual(["3,2,1"]);
    expect(decodePixels(createDib(32, 1, -1, [1, 2, 3, 0]))).toEqual(["3,2,1"]);
  });

  it("unpacks run lengths", () => {
    const bits = [2, 1, 1, 2, 0, 0, 0, 3, 1, 2, 3, 0, 0, 1];
    expect(
      decodePixels(createDib(8, 3, 2, bits, { palette, compression: 1 })),
    ).toEqual([
      "255,0,0",
      "0,255,0",
      "0,0,255",
      "255,0,0",
      "255,0,0",
      "0,255,0",
    ]);
  });

  it("refuses sizes that would fill the memory", () => {
    const huge = createDib(24, 30_000, 30_000, [0]);
    expect(getProblem(() => decodeDib(huge, undefined, createBudget()))).toBe(
      "too-complex",
    );
    expect(
      decodeDib(createDib(24, 0x7fffffff, 1, [0]), undefined, createBudget()),
    ).toBeUndefined();
    expect(
      decodeDib(new Uint8Array(5), undefined, createBudget()),
    ).toBeUndefined();
  });
});

describe("files", () => {
  const wmf = createWmf([...wmfWindow, wmfRectangle]);

  it("opens packed files, also when their end is missing", async () => {
    const packed = new Uint8Array(gzipSync(wmf));
    expect((await readMetafile(packed)).operations).toHaveLength(1);
    expect(await unpackGzip(packed.slice(0, -6))).toHaveLength(wmf.length);
  });

  it("stops unpacking at the limit", async () => {
    const bomb = new Uint8Array(gzipSync(new Uint8Array(200_000)));
    await expect(unpackGzip(bomb, 100_000)).rejects.toMatchObject({
      problem: "too-large",
    });
  });

  it("names the real type of a wrong file", () => {
    const png = new Uint8Array([0x89, ...ascii("PNG\r\n\x1a\n0000")]);
    expect(getProblem(() => parseMetafile(png))).toBe("not-metafile");
    expect(getOtherFormat(png)).toBe("a PNG picture");
    expect(getProblemMessage(new MetafileError("not-metafile"), png)).toContain(
      "a PNG picture",
    );
    expect(getProblem(() => parseMetafile(new Uint8Array()))).toBe(
      "not-metafile",
    );
  });

  it("limits the output to what a canvas can hold", () => {
    const drawing = { width: 400, height: 200 };
    expect(getOutputSize(drawing, { scale: 2 })).toEqual({
      width: 800,
      height: 400,
      limited: false,
    });
    expect(getOutputSize(drawing, { width: 1000 })).toMatchObject({
      height: 500,
    });
    const large = getOutputSize(drawing, { width: 100_000 });
    expect(large.limited).toBe(true);
    expect(large.width).toBeLessThanOrEqual(8192);
    expect(large.width * large.height).toBeLessThanOrEqual(16_010_000);
    expect(getOutputSize({ width: 0, height: 0 }, { scale: 1 }).width).toBe(1);
  });

  it("names the results", () => {
    expect(getOutputName("Logo.EMZ", "png")).toBe("Logo.png");
    expect(getOutputName("a/b\u202e.wmf", "svg")).not.toMatch(/[/\u202e]/);
    expect(joinList(["a", "b", "c"])).toBe("a, b and c");
  });
});

describe("drawing helpers", () => {
  it("inverts matrices", () => {
    const matrix = [2, 1, -1, 3, 5, 7] as const;
    const back = invert(matrix);
    if (!back) throw new Error("no inverse");
    const point = transform(multiply(matrix, back), 11, 13);
    expect(point.x).toBeCloseTo(11);
    expect(point.y).toBeCloseTo(13);
    expect(invert([1, 1, 1, 1, 0, 0])).toBeUndefined();
  });

  it("moves upright rectangles to whole pixels and leaves other shapes", () => {
    expect(snapRects(rectPath(0.4, 0.4, 1.6, 1.6), [1, 0, 0, 1, 0, 0])).toEqual(
      rectPath(0, 0, 2, 2),
    );
    expect(
      snapRects(["M", 0, 0, "L", 5, 5, "Z"], [1, 0, 0, 1, 0, 0]),
    ).toBeUndefined();
  });

  it("writes repeated gradients out", () => {
    const stops = [
      { offset: 0, color: red },
      { offset: 1, color: { ...red, g: 255 } },
    ];
    expect(spreadStops(stops, "repeat", 0, 3).stops).toHaveLength(6);
    const mirrored = spreadStops(stops, "reflect", 0, 2);
    expect(mirrored.stops.map(({ color }) => color.g)).toEqual([
      0, 255, 255, 0,
    ]);
    expect(spreadStops(stops, "repeat", -1e9, 1e9).stops.length).toBeLessThan(
      500,
    );
  });
});

describe("SVG", () => {
  it("escapes text from the file", async () => {
    const evil = '<script>&"\u0001';
    const drawing = parseMetafile(
      createEmf([
        emfRecord(84, [
          ...u32(0, 0, 100, 20, 1),
          ...f32(1, 1),
          ...u32(10, 20, evil.length, 76, 0, 0, 0, 0, 0, 0),
          ...pad(utf16(evil), 4),
        ]),
      ]),
    );
    const svg = await createSvg(drawing, async () => undefined, "#ffffff");
    expect(svg).not.toContain("<script");
    const document = new DOMParser().parseFromString(svg, "image/svg+xml");
    expect(document.getElementsByTagName("text")).toHaveLength(1);
    expect(document.documentElement?.getAttribute("viewBox")).toBeTruthy();
  });
});
