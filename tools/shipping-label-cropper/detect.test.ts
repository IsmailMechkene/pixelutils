import { describe, expect, it } from "vitest";

import { detectLabels, type GreyImage } from "./detect";
import type { PageArea } from "./geometry";

const scale = 5;

interface Sheet extends GreyImage {
  readonly data: Uint8Array;
}

/** An empty page. All measures below are in millimetres. */
function createSheet(width = 216, height = 279): Sheet {
  return {
    data: new Uint8Array(width * scale * height * scale).fill(255),
    width: width * scale,
    height: height * scale,
    pixelsPerMillimetre: scale,
  };
}

function fill(
  sheet: Sheet,
  x: number,
  y: number,
  width: number,
  height: number,
  value = 0,
) {
  const right = Math.round((x + width) * scale);
  const bottom = Math.round((y + height) * scale);
  for (let row = Math.round(y * scale); row < bottom; row += 1) {
    sheet.data.fill(
      value,
      row * sheet.width + Math.round(x * scale),
      row * sheet.width + right,
    );
  }
}

function drawFrame(
  sheet: Sheet,
  x: number,
  y: number,
  width: number,
  height: number,
  dash?: number,
) {
  const line = (length: number, draw: (at: number, size: number) => void) => {
    if (!dash) return draw(0, length);
    for (let at = 0; at < length; at += dash * 2) {
      draw(at, Math.min(dash, length - at));
    }
  };
  line(width, (at, size) => {
    fill(sheet, x + at, y, size, 0.4);
    fill(sheet, x + at, y + height - 0.4, size, 0.4);
  });
  line(height, (at, size) => {
    fill(sheet, x, y + at, 0.4, size);
    fill(sheet, x + width - 0.4, y + at, 0.4, size);
  });
}

function drawBarcode(sheet: Sheet, x: number, y: number, isSideways = false) {
  let at = 0;
  for (let index = 0; index < 60; index += 1) {
    const bar = [0.4, 0.8, 1.2][index % 3];
    if (isSideways) fill(sheet, x, y + at, 25, bar);
    else fill(sheet, x + at, y, bar, 25);
    at += bar + [0.4, 0.8][index % 2];
  }
}

function drawText(
  sheet: Sheet,
  x: number,
  y: number,
  lines: number,
  letters = 60,
) {
  for (let line = 0; line < lines; line += 1) {
    for (let letter = 0; letter < letters; letter += 1) {
      if ((letter * 7 + line * 3) % 6 !== 0) {
        fill(sheet, x + letter * 2.2, y + line * 5, 0.5, 2.4);
        fill(sheet, x + letter * 2.2, y + line * 5 + 1, 1.2, 0.4);
      }
    }
  }
}

function toMillimetres(sheet: Sheet, area: PageArea) {
  const width = sheet.width / scale;
  const height = sheet.height / scale;
  return [
    area.x * width,
    area.y * height,
    area.width * width,
    area.height * height,
  ];
}

function expectArea(sheet: Sheet, area: PageArea, expected: number[]) {
  toMillimetres(sheet, area).forEach((value, index) => {
    expect(Math.abs(value - expected[index])).toBeLessThan(4);
  });
}

describe("detectLabels", () => {
  it("finds a framed label above instructions", () => {
    const sheet = createSheet();
    drawFrame(sheet, 10, 10, 102, 152);
    drawBarcode(sheet, 20, 110);
    drawText(sheet, 15, 20, 6, 40);
    drawText(sheet, 15, 180, 14);
    const { areas, certain } = detectLabels(sheet);
    expect(certain).toBe(true);
    expect(areas).toHaveLength(1);
    expectArea(sheet, areas[0], [10, 10, 102, 152]);
  });

  it("follows a dashed cutting line", () => {
    const sheet = createSheet(210, 297);
    drawFrame(sheet, 50, 20, 100, 150, 2);
    drawBarcode(sheet, 60, 120);
    drawText(sheet, 20, 200, 8);
    const { areas } = detectLabels(sheet);
    expect(areas).toHaveLength(1);
    expectArea(sheet, areas[0], [50, 20, 100, 150]);
  });

  it("finds two sideways labels and ignores the fold line between them", () => {
    const sheet = createSheet();
    fill(sheet, 0, 139.5, 216, 0.3);
    for (const y of [20, 158]) {
      fill(sheet, 35, y, 150, 0.6);
      fill(sheet, 35, y + 100, 150, 0.6);
      drawBarcode(sheet, 150, y + 5, true);
      drawText(sheet, 40, y + 10, 16, 45);
    }
    const { areas, certain } = detectLabels(sheet);
    expect(certain).toBe(true);
    expect(areas).toHaveLength(2);
    expectArea(sheet, areas[0], [35, 20, 150, 100]);
    expectArea(sheet, areas[1], [35, 158, 150, 100]);
  });

  it("keeps a long label without a frame in one piece", () => {
    const sheet = createSheet(297, 210);
    fill(sheet, 170, 8, 100, 0.6);
    drawText(sheet, 170, 12, 6, 45);
    drawBarcode(sheet, 175, 95);
    fill(sheet, 170, 130, 100, 0.6);
    drawBarcode(sheet, 175, 165);
    const { areas } = detectLabels(sheet);
    expect(areas).toHaveLength(1);
    const [, y, , height] = toMillimetres(sheet, areas[0]);
    expect(y).toBeLessThan(9);
    expect(y + height).toBeGreaterThan(189);
  });

  it("uses the whole page when the page is a label", () => {
    const sheet = createSheet(102, 152);
    drawBarcode(sheet, 10, 100);
    expect(detectLabels(sheet)).toEqual({
      areas: [{ x: 0, y: 0, width: 1, height: 1 }],
      certain: true,
    });
  });

  it("is not certain about a page of text", () => {
    const sheet = createSheet();
    drawText(sheet, 30, 30, 40);
    const { areas, certain } = detectLabels(sheet);
    expect(certain).toBe(false);
    expect(areas).toHaveLength(1);
  });

  it("finds nothing on an empty page", () => {
    expect(detectLabels(createSheet())).toEqual({ areas: [], certain: false });
  });

  it("copes with a page full of dots", () => {
    const sheet = createSheet();
    for (let y = 0; y < 279; y += 3) {
      for (let x = 0; x < 216; x += 3) fill(sheet, x, y, 0.4, 0.4);
    }
    expect(detectLabels(sheet).areas).toHaveLength(1);
  });
});
