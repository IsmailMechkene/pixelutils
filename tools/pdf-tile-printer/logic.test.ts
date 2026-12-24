import * as lib from "pdf-lib";
import { describe, expect, it } from "vitest";

import type { GreyImage } from "@/tools/shipping-label-cropper/detect";
import {
  pointsPerMillimetre as mm,
  transformPoint,
} from "@/tools/shipping-label-cropper/geometry";

import {
  findEmptyTiles,
  formatLength,
  getPhotoTurn,
  getRowName,
  getTileClip,
  getTiledFilename,
  getTiles,
  getTiling,
  type TilingOptions,
} from "./logic";
import { createPicturePdf, createTiledPdf, getPageSize } from "./pdf";

const { PDFDocument, PDFName } = lib;

const options: TilingOptions = {
  paper: "a4",
  orientation: "portrait",
  marginMillimetres: 10,
  overlapMillimetres: 10,
};
const original = { type: "original" } as const;

describe("getTiling", () => {
  it("covers the page at its true size", () => {
    // Printable: 190 x 277 mm. Each further sheet adds 180 x 267 mm.
    const page = { width: 550 * mm, height: 544 * mm };
    const tiling = getTiling(page, original, options);
    expect(tiling).toMatchObject({ columns: 3, rows: 2, scale: 1 });
    const wider = getTiling({ ...page, width: 552 * mm }, original, options);
    expect(wider.columns).toBe(4);
  });

  it("uses one sheet for a small page", () => {
    const page = { width: 100, height: 100 };
    expect(getTiling(page, original, options)).toMatchObject({
      columns: 1,
      rows: 1,
    });
  });

  it("picks the direction with fewer sheets", () => {
    const page = { width: 270 * mm, height: 180 * mm };
    const auto = getTiling(page, original, { ...options, orientation: "auto" });
    expect(auto).toMatchObject({ columns: 1, rows: 1 });
    expect(auto.sheetWidth).toBeGreaterThan(auto.sheetHeight);
  });

  it("scales to a width", () => {
    const page = { width: 200, height: 100 };
    const target = { type: "width", millimetres: 600 } as const;
    const tiling = getTiling(page, target, options);
    expect(tiling.width).toBeCloseTo(600 * mm);
    expect(tiling.height).toBeCloseTo(300 * mm);
  });

  it.each([0, 10, 25])("fills whole sheets with %i mm overlap", (overlap) => {
    const tiling = getTiling(
      { width: 3000, height: 1000 },
      { type: "sheets", across: 4 },
      { ...options, overlapMillimetres: overlap },
    );
    expect(tiling.columns).toBe(4);
    const tiles = getTiles(tiling);
    expect(tiles[3].x + tiling.innerWidth).toBeCloseTo(tiling.width);
    expect(getTileClip(tiling, tiles[3]).right).toBeCloseTo(
      tiling.margin + tiling.innerWidth,
    );
  });
});

describe("sheet names", () => {
  it("counts letters down and numbers across", () => {
    const tiling = getTiling({ width: 1000, height: 1000 }, original, options);
    expect(getTiles(tiling).map((tile) => tile.name)).toEqual([
      "A1",
      "A2",
      "B1",
      "B2",
    ]);
    expect([0, 25, 26, 52, 701].map(getRowName)).toEqual([
      "A",
      "Z",
      "AA",
      "BA",
      "ZZ",
    ]);
  });
});

describe("findEmptyTiles", () => {
  const tiling = getTiling(
    { width: 370 * mm, height: 277 * mm },
    original,
    options,
  );

  function createImage(inkAt: number): GreyImage {
    const data = new Uint8Array(370 * 277).fill(255);
    data[100 * 370 + inkAt] = 120;
    return { data, width: 370, height: 277, pixelsPerMillimetre: 1 };
  }

  it("finds sheets without ink", () => {
    expect(findEmptyTiles(tiling, createImage(20))).toEqual(["A2"]);
    expect(findEmptyTiles(tiling, createImage(300))).toEqual(["A1"]);
  });

  it("counts ink in the overlap only once", () => {
    expect(findEmptyTiles(tiling, createImage(185))).toEqual(["A2"]);
  });
});

function readPage(document: lib.PDFDocument, index: number) {
  const { node } = document.getPage(index);
  const text = (node.Contents() as lib.PDFArray)
    .asArray()
    .map((ref) => {
      const stream = document.context.lookup(ref) as lib.PDFRawStream;
      return new TextDecoder().decode(lib.decodePDFRawStream(stream).decode());
    })
    .join("\n");
  const matrix = (/([-\d. ]+) cm\b/.exec(text)?.[1] ?? "")
    .trim()
    .split(/\s+/)
    .map(Number) as unknown as Parameters<typeof transformPoint>[0];
  return { text, matrix, size: document.getPage(index).getSize() };
}

describe("createTiledPdf", () => {
  async function createPattern() {
    const document = await PDFDocument.create();
    // 600 x 400 mm with a page unit of 2, cropped, and turned to 400 x 600.
    const page = document.addPage([(620 * mm) / 2, (420 * mm) / 2]);
    page.drawText("Front", { x: 100, y: 100 });
    page.setCropBox(5 * mm, 5 * mm, 300 * mm, 200 * mm);
    page.setRotation(lib.degrees(90));
    page.node.set(PDFName.of("UserUnit"), document.context.obj(2));
    return PDFDocument.load(await document.save());
  }

  it("keeps the true size across sheets", async () => {
    const document = await createPattern();
    const size = getPageSize(lib, document.getPage(0));
    expect(size.width).toBeCloseTo(400 * mm);
    expect(size.height).toBeCloseTo(600 * mm);
    const tiling = getTiling(size, original, options);
    expect(tiling).toMatchObject({ columns: 3, rows: 3 });
    const bytes = await createTiledPdf(
      lib,
      document,
      [{ pageIndex: 0, tiling, skipped: new Set(["C3"]) }],
      { paper: "a4", marks: true, plan: true },
    );
    const output = await PDFDocument.load(bytes);
    expect(output.getPageCount()).toBe(1 + 8);

    const tiles = getTiles(tiling);
    const first = readPage(output, 1);
    expect(first.size.width).toBeCloseTo(210 * mm);
    // The top left corner as shown is the bottom left corner of the page.
    const corner = transformPoint(first.matrix, 5 * mm, 5 * mm);
    expect(corner[0]).toBeCloseTo(10 * mm, 2);
    expect(corner[1]).toBeCloseTo(287 * mm, 2);
    // 50 mm on the page are 50 mm on paper.
    const [, end] = transformPoint(first.matrix, 30 * mm, 5 * mm);
    expect(corner[1] - end).toBeCloseTo(50 * mm, 2);
    // The same point on the next sheet is exactly one step further.
    const second = transformPoint(readPage(output, 2).matrix, 5 * mm, 5 * mm);
    expect(corner[0] - second[0]).toBeCloseTo(180 * mm, 2);
    const below = transformPoint(readPage(output, 4).matrix, 5 * mm, 5 * mm);
    expect(below[1] - corner[1]).toBeCloseTo(267 * mm, 2);
    expect(tiles[3].name).toBe("B1");
  });

  it("tells PDF apps not to scale", async () => {
    const document = await createPattern();
    const tiling = getTiling({ width: 500, height: 500 }, original, options);
    const bytes = await createTiledPdf(
      lib,
      document,
      [{ pageIndex: 0, tiling, skipped: new Set() }],
      { paper: "a4", marks: false, plan: false },
    );
    const output = await PDFDocument.load(bytes);
    expect(output.getPageCount()).toBe(1);
    expect(output.catalog.getViewerPreferences()?.getPrintScaling()).toBe(
      "None",
    );
  });
});

describe("pictures", () => {
  // One white pixel.
  const png = Uint8Array.from(
    atob(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
    ),
    (letter) => letter.charCodeAt(0),
  );

  it("puts a picture on a turned page", async () => {
    const document = await PDFDocument.load(
      await createPicturePdf(lib, png, false, 90),
    );
    expect(document.getPage(0).getRotation().angle).toBe(90);
    expect(getPageSize(lib, document.getPage(0))).toEqual({
      width: 1,
      height: 1,
    });
  });

  it("knows the usual photo turns", () => {
    expect(["1", "3", "6", "8", undefined].map(getPhotoTurn)).toEqual([
      0, 180, 90, 270, 0,
    ]);
  });
});

describe("texts", () => {
  it("gives lengths in both units", () => {
    expect(formatLength(50 * mm)).toBe("5.0 cm (2.0 in)");
    expect(formatLength(600 * mm)).toBe("60 cm (23.6 in)");
  });

  it("names the output", () => {
    expect(getTiledFilename("Dress <A0>.pdf", "a4")).toBe(
      "Dress _A0_-a4-sheets.pdf",
    );
    expect(getTiledFilename(".jpg", "letter")).toBe("poster-letter-sheets.pdf");
  });
});
