import { sanitizeFilename } from "@/lib/file-tools/attachments";
import type { PDFDocument, PDFPage } from "pdf-lib";

import {
  areaToBox,
  type Box,
  combine,
  getDisplayMatrix,
  getDisplaySize,
  type Matrix,
  type PageArea,
  pointsPerMillimetre,
  type QuarterTurn,
  turnBox,
} from "./geometry";
import {
  createPageSource,
  drawPlacedPage,
  preferActualSize,
  readPageGeometry,
} from "./pdf-pages";

export const maxFiles = 50;
export const maxPages = 300;
export const maxTotalBytes = 100 * 1024 * 1024;
/** Below this, thin bars may become too narrow for some scanners. */
export const smallScale = 0.8;

const mm = pointsPerMillimetre;

export const labelSizes = {
  "4x6": { label: "4 x 6 inch", width: 288, height: 432 },
  "100x150": { label: "100 x 150 mm", width: 100 * mm, height: 150 * mm },
  a6: { label: "A6 (105 x 148 mm)", width: 105 * mm, height: 148 * mm },
} as const;

export type LabelSize = keyof typeof labelSizes;

export interface LabelSettings {
  readonly size: LabelSize;
  readonly marginMillimetres: number;
}

export interface LabelCrop {
  readonly area: PageArea;
  readonly turn: QuarterTurn;
}

interface Size {
  readonly width: number;
  readonly height: number;
}

/** Direction in which text on the page runs, counterclockwise from normal. */
export interface TextDirection {
  readonly x: number;
  readonly y: number;
  readonly angle: QuarterTurn;
  readonly weight: number;
}

/** Turns the label upright, with its long side along the long side. */
export function chooseTurn(
  area: PageArea,
  page: Size,
  directions: readonly TextDirection[] = [],
): QuarterTurn {
  const weights = new Map<QuarterTurn, number>();
  for (const { x, y, angle, weight } of directions) {
    if (
      x >= area.x &&
      x <= area.x + area.width &&
      y >= area.y &&
      y <= area.y + area.height
    ) {
      weights.set(angle, (weights.get(angle) ?? 0) + weight);
    }
  }
  const isWide = area.width * page.width > area.height * page.height;
  const choices: readonly QuarterTurn[] = isWide ? [90, 270] : [0, 180];
  const [first, second] = choices;
  return (weights.get(second) ?? 0) > (weights.get(first) ?? 0)
    ? second
    : first;
}

export interface LabelPlacement {
  /** From the page as shown, in points, to the label. */
  readonly matrix: Matrix;
  readonly clip: Box;
  /** 1 means the label keeps its original size. */
  readonly scale: number;
}

/** Fits the area into the label, keeps its proportions, and centres it. */
export function placeLabel(
  { area, turn }: LabelCrop,
  page: Size,
  { size, marginMillimetres }: LabelSettings,
): LabelPlacement {
  const crop = areaToBox(area, page);
  const isTurned = turn % 180 !== 0;
  const width = crop.right - crop.left;
  const height = crop.top - crop.bottom;
  const label = labelSizes[size];
  const margin = marginMillimetres * mm;
  const scale = Math.min(
    (label.width - 2 * margin) / (isTurned ? height : width),
    (label.height - 2 * margin) / (isTurned ? width : height),
  );
  const shownWidth = (isTurned ? height : width) * scale;
  const shownHeight = (isTurned ? width : height) * scale;
  const left = (label.width - shownWidth) / 2;
  const bottom = (label.height - shownHeight) / 2;
  return {
    matrix: combine(turnBox(crop, turn), [scale, 0, 0, scale, left, bottom]),
    clip: {
      left,
      bottom,
      right: left + shownWidth,
      top: bottom + shownHeight,
    },
    scale,
  };
}

export interface LabelJob {
  readonly document: PDFDocument;
  readonly labels: readonly (LabelCrop & { readonly pageIndex: number })[];
}

/** One page for each label, in the order given. */
export async function createLabelPdf(
  lib: typeof import("pdf-lib"),
  jobs: readonly LabelJob[],
  settings: LabelSettings,
) {
  const output = await lib.PDFDocument.create();
  const { width, height } = labelSizes[settings.size];
  for (const { document, labels } of jobs) {
    const source = createPageSource(lib, document, output);
    const pages: PDFPage[] = document.getPages();
    for (const label of labels) {
      const page = pages[label.pageIndex];
      const geometry = readPageGeometry(lib, page);
      const { matrix, clip } = placeLabel(
        label,
        getDisplaySize(geometry),
        settings,
      );
      drawPlacedPage(
        lib,
        output.addPage([width, height]),
        source.embed(page),
        combine(getDisplayMatrix(geometry), matrix),
        clip,
      );
    }
    source.finish();
  }
  preferActualSize(lib, output);
  return output.save();
}

/** Keeps an area inside the page and large enough to work with. */
export function normalizeArea(area: PageArea): PageArea {
  const minimum = 0.02;
  const limit = (value: number, low: number, high: number) =>
    Math.min(high, Math.max(low, Number.isFinite(value) ? value : low));
  const x = limit(area.x, 0, 1 - minimum);
  const y = limit(area.y, 0, 1 - minimum);
  return {
    x,
    y,
    width: limit(area.width, minimum, 1 - x),
    height: limit(area.height, minimum, 1 - y),
  };
}

export function getLabelFilename(names: readonly string[], size: LabelSize) {
  const stem =
    names.length === 1
      ? sanitizeFilename(names[0].replace(/\.pdf$/i, "")) || "label"
      : "labels";
  return `${stem}-${size}.pdf`;
}
