import * as lib from "pdf-lib";
import { describe, expect, it } from "vitest";

import {
  combine,
  getDisplayMatrix,
  getDisplaySize,
  type PageGeometry,
  pointsPerMillimetre,
  toQuarterTurn,
  transformPoint,
} from "./geometry";
import {
  chooseTurn,
  createLabelPdf,
  getLabelFilename,
  normalizeArea,
  placeLabel,
} from "./logic";
import { findAppearance, readLayers, readPageGeometry } from "./pdf-pages";

const { PDFDocument, PDFName } = lib;
const box = { left: 10, bottom: 20, right: 210, top: 320 };

function readText(document: lib.PDFDocument, ref: lib.PDFRef | undefined) {
  const stream = document.context.lookup(ref) as lib.PDFRawStream;
  return new TextDecoder().decode(lib.decodePDFRawStream(stream).decode());
}

function readPage(document: lib.PDFDocument, index: number) {
  const { node } = document.getPage(index);
  const contents = node.Contents() as lib.PDFArray;
  const text = contents
    .asArray()
    .map((ref) => readText(document, ref as lib.PDFRef))
    .join("\n");
  const numbers = (operator: string) =>
    (new RegExp(`([-\\d. ]+) ${operator}\\b`).exec(text)?.[1] ?? "")
      .trim()
      .split(/\s+/)
      .map(Number);
  const forms = node.Resources()?.lookup(PDFName.of("XObject"), lib.PDFDict);
  const [ref] = forms?.values() ?? [];
  return {
    clip: numbers("re"),
    matrix: numbers("cm") as unknown as Parameters<typeof transformPoint>[0],
    form: document.context.lookup(ref) as lib.PDFRawStream,
    formRef: ref as lib.PDFRef,
  };
}

describe("page geometry", () => {
  it.each([
    [0, [0, 0], [200, 300]],
    [90, [0, 200], [300, 0]],
    [180, [200, 300], [0, 0]],
    [270, [300, 0], [0, 200]],
  ] as const)("shows a page turned by %i degrees", (rotation, low, high) => {
    const matrix = getDisplayMatrix({ box, rotation, unit: 1 });
    expect(transformPoint(matrix, 10, 20)).toEqual(low);
    expect(transformPoint(matrix, 210, 320)).toEqual(high);
  });

  it("applies the unit of large pages", () => {
    const geometry: PageGeometry = { box, rotation: 90, unit: 2 };
    expect(getDisplaySize(geometry)).toEqual({ width: 600, height: 400 });
    expect(transformPoint(getDisplayMatrix(geometry), 210, 320)).toEqual([
      600, 0,
    ]);
  });

  it("reads turned boxes, negative rotation and units from a PDF", async () => {
    const document = await PDFDocument.create();
    const page = document.addPage([600, 800]);
    page.node.set(PDFName.MediaBox, document.context.obj([600, 800, 0, 0]));
    page.node.set(PDFName.CropBox, document.context.obj([50, 60, 900, 700]));
    page.node.set(PDFName.of("Rotate"), document.context.obj(-90));
    page.node.set(PDFName.of("UserUnit"), document.context.obj(1.5));
    expect(readPageGeometry(lib, page)).toEqual({
      box: { left: 50, bottom: 60, right: 600, top: 700 },
      rotation: 270,
      unit: 1.5,
    });
  });

  it("falls back to Letter for a broken page size", async () => {
    const document = await PDFDocument.create();
    const page = document.addPage();
    page.node.set(PDFName.MediaBox, document.context.obj([0, 0, 0]));
    expect(readPageGeometry(lib, page).box.right).toBe(612);
  });

  it("rounds odd angles", () => {
    expect([360, 450, -180, 0].map(toQuarterTurn)).toEqual([0, 90, 180, 0]);
  });
});

describe("chooseTurn", () => {
  const page = { width: 600, height: 800 };
  const wide = { x: 0, y: 0, width: 1, height: 0.5 };
  const text = (angle: 0 | 90 | 180 | 270, y = 0.2) => ({
    x: 0.5,
    y,
    angle,
    weight: 10,
  });

  it("turns wide labels and follows the text", () => {
    expect(chooseTurn(wide, page)).toBe(90);
    expect(chooseTurn(wide, page, [text(270)])).toBe(270);
    expect(chooseTurn(wide, page, [text(90), text(270, 0.9)])).toBe(90);
  });

  it("leaves tall labels upright unless they are upside down", () => {
    const tall = { x: 0, y: 0, width: 0.4, height: 0.5 };
    expect(chooseTurn(tall, page)).toBe(0);
    expect(chooseTurn({ ...tall, width: 0.5 }, page, [text(180)])).toBe(180);
  });
});

describe("placeLabel", () => {
  it("centres a 4 x 6 inch area at its original size", () => {
    const page = { width: 612, height: 792 };
    const area = { x: 0.1, y: 0.2, width: 288 / 612, height: 432 / 792 };
    const { scale, matrix, clip } = placeLabel({ area, turn: 0 }, page, {
      size: "4x6",
      marginMillimetres: 0,
    });
    expect(scale).toBeCloseTo(1);
    expect(clip.left).toBeCloseTo(0);
    expect(clip.bottom).toBeCloseTo(0);
    const [x, y] = transformPoint(matrix, 61.2, 792 * 0.8);
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(432);
  });

  it("keeps the proportions and the margin", () => {
    const { clip, scale } = placeLabel(
      { area: { x: 0, y: 0, width: 1, height: 1 }, turn: 90 },
      { width: 600, height: 300 },
      { size: "100x150", marginMillimetres: 5 },
    );
    const width = clip.right - clip.left;
    const height = clip.top - clip.bottom;
    expect(height / width).toBeCloseTo(2);
    expect(height).toBeCloseTo(140 * pointsPerMillimetre);
    expect(scale).toBeCloseTo((140 * pointsPerMillimetre) / 600);
  });
});

describe("createLabelPdf", () => {
  it("clips a turned page with an offset without making it a picture", async () => {
    const source = await PDFDocument.create();
    const page = source.addPage([500, 700]);
    page.drawRectangle({ x: 100, y: 100, width: 50, height: 60 });
    page.setMediaBox(-20, -30, 500, 700);
    page.setCropBox(0, 0, 400, 600);
    page.setRotation(lib.degrees(90));
    // The rectangle as shown: x 100 to 160 of 600, y 100 to 150 of 400.
    const area = { x: 100 / 600, y: 0.25, width: 0.1, height: 0.125 };
    const document = await PDFDocument.load(await source.save());
    const bytes = await createLabelPdf(
      lib,
      [
        {
          document,
          labels: [
            { area, turn: 90, pageIndex: 0 },
            { area, turn: 0, pageIndex: 0 },
          ],
        },
      ],
      { size: "4x6", marginMillimetres: 2 },
    );
    const output = await PDFDocument.load(bytes);
    expect(output.getPageCount()).toBe(2);
    expect(output.getPage(0).getSize()).toEqual({ width: 288, height: 432 });
    const first = readPage(output, 0);
    const [left, bottom, width, height] = first.clip;
    const corners = [
      transformPoint(first.matrix, 100, 100),
      transformPoint(first.matrix, 150, 160),
    ];
    expect(Math.min(corners[0][0], corners[1][0])).toBeCloseTo(left, 3);
    expect(Math.max(corners[0][0], corners[1][0])).toBeCloseTo(left + width, 3);
    expect(Math.min(corners[0][1], corners[1][1])).toBeCloseTo(bottom, 3);
    expect(Math.max(corners[0][1], corners[1][1])).toBeCloseTo(
      bottom + height,
      3,
    );
    // The page is stored once, as drawing instructions.
    expect(first.formRef).toBe(readPage(output, 1).formRef);
    expect(readText(output, first.formRef)).toContain("100 100");
    expect(first.form.dict.lookup(PDFName.of("BBox"))?.toString()).toBe(
      "[ 0 0 400 600 ]",
    );
  });

  it("keeps filled form fields and hidden layers", async () => {
    const source = await PDFDocument.create();
    const page = source.addPage([300, 400]);
    const field = source.getForm().createTextField("name");
    field.setText("Mia");
    field.addToPage(page, { x: 20, y: 30, width: 100, height: 20 });
    const context = source.context;
    const layer = (name: string) =>
      context.register(
        context.obj({ Type: "OCG", Name: lib.PDFString.of(name) }),
      );
    const [shown, hidden] = [layer("Size 12"), layer("Size 14")];
    source.catalog.set(
      PDFName.of("OCProperties"),
      context.obj({ OCGs: [shown, hidden], D: { OFF: [hidden] } }),
    );
    const document = await PDFDocument.load(await source.save());
    const bytes = await createLabelPdf(
      lib,
      [
        {
          document,
          labels: [
            {
              area: { x: 0, y: 0, width: 1, height: 1 },
              turn: 0,
              pageIndex: 0,
            },
          ],
        },
      ],
      { size: "a6", marginMillimetres: 0 },
    );
    const output = await PDFDocument.load(bytes);
    const { form, formRef } = readPage(output, 0);
    expect(readText(output, formRef)).toContain("/Note0 Do");
    const drawings = form.dict
      .lookup(PDFName.of("Resources"), lib.PDFDict)
      .lookup(PDFName.of("XObject"), lib.PDFDict);
    expect(drawings.keys()).toHaveLength(2);
    expect(
      readLayers(lib, output).map(({ name, visible }) => [name, visible]),
    ).toEqual([
      ["Size 12", true],
      ["Size 14", false],
    ]);
  });

  it("handles an empty page", async () => {
    const document = await PDFDocument.create();
    document.addPage([300, 400]);
    const bytes = await createLabelPdf(
      lib,
      [
        {
          document,
          labels: [
            {
              area: { x: 0, y: 0, width: 1, height: 1 },
              turn: 0,
              pageIndex: 0,
            },
          ],
        },
      ],
      { size: "4x6", marginMillimetres: 0 },
    );
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
});

describe("findAppearance", () => {
  it("fits the picture into its place and skips hidden notes", async () => {
    const { context } = await PDFDocument.create();
    const ref = context.register(
      context.stream("", { BBox: [0, 0, 10, 20], Matrix: [2, 0, 0, 2, 0, 0] }),
    );
    const note = (extra: Record<string, number>) =>
      context.obj({ Rect: [100, 100, 140, 160], AP: { N: ref }, ...extra });
    const found = findAppearance(lib, note({}));
    expect(found?.matrix).toEqual([2, 0, 0, 1.5, 100, 100]);
    expect(findAppearance(lib, note({ F: 2 }))).toBeUndefined();
  });
});

describe("helpers", () => {
  it("combines transforms from left to right", () => {
    const moved = combine([1, 0, 0, 1, 5, 0], [2, 0, 0, 2, 0, 0]);
    expect(transformPoint(moved, 1, 1)).toEqual([12, 2]);
  });

  it("keeps areas on the page", () => {
    expect(
      normalizeArea({ x: 0.9, y: -1, width: 0.5, height: Number.NaN }),
    ).toEqual({ x: 0.9, y: 0, width: expect.closeTo(0.1), height: 0.02 });
  });

  it("names the output", () => {
    expect(getLabelFilename(["Return 12.PDF"], "4x6")).toBe(
      "Return 12-4x6.pdf",
    );
    expect(getLabelFilename(["a.pdf", "b.pdf"], "a6")).toBe("labels-a6.pdf");
  });
});
