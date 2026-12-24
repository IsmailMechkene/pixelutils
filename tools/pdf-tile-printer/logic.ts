import { sanitizeFilename } from "@/lib/file-tools/attachments";
import type { GreyImage } from "@/tools/shipping-label-cropper/detect";
import {
  type Box,
  pointsPerMillimetre,
  type QuarterTurn,
} from "@/tools/shipping-label-cropper/geometry";

const mm = pointsPerMillimetre;

export const paperSizes = {
  a4: { label: "A4", width: 210 * mm, height: 297 * mm },
  letter: { label: "Letter", width: 612, height: 792 },
  a3: { label: "A3", width: 297 * mm, height: 420 * mm },
  tabloid: { label: "Tabloid (11 x 17 inch)", width: 792, height: 1224 },
} as const;

export type PaperSize = keyof typeof paperSizes;
export type Orientation = "auto" | "portrait" | "landscape";

export const maxSheets = 500;

export interface TilingOptions {
  readonly paper: PaperSize;
  readonly orientation: Orientation;
  readonly marginMillimetres: number;
  readonly overlapMillimetres: number;
}

/** How large the whole page becomes. */
export type TargetSize =
  | { readonly type: "original" }
  | { readonly type: "width"; readonly millimetres: number }
  | { readonly type: "sheets"; readonly across: number };

export interface Tiling {
  readonly columns: number;
  readonly rows: number;
  /** Size of a sheet of paper, turned as it is printed. */
  readonly sheetWidth: number;
  readonly sheetHeight: number;
  readonly margin: number;
  readonly overlap: number;
  /** The part of the sheet that can be printed on. */
  readonly innerWidth: number;
  readonly innerHeight: number;
  /** How far one sheet is from the next. */
  readonly stepX: number;
  readonly stepY: number;
  /** Size of the finished page. */
  readonly width: number;
  readonly height: number;
  /** 1 is the original size. */
  readonly scale: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

function countTiles(length: number, inner: number, step: number) {
  // Half a point of tolerance, so that rounding does not cost a sheet.
  return Math.max(1, Math.ceil((length - inner - 0.5) / step) + 1);
}

function createTiling(
  page: Size,
  target: TargetSize,
  options: TilingOptions,
  isLandscape: boolean,
): Tiling {
  const paper = paperSizes[options.paper];
  const [sheetWidth, sheetHeight] = isLandscape
    ? [paper.height, paper.width]
    : [paper.width, paper.height];
  const margin = options.marginMillimetres * mm;
  const overlap = options.overlapMillimetres * mm;
  const innerWidth = sheetWidth - 2 * margin;
  const innerHeight = sheetHeight - 2 * margin;
  const stepX = innerWidth - overlap;
  const stepY = innerHeight - overlap;
  const scale =
    target.type === "original"
      ? 1
      : target.type === "width"
        ? (target.millimetres * mm) / page.width
        : (target.across * stepX + overlap) / page.width;
  const width = page.width * scale;
  const height = page.height * scale;
  return {
    columns: countTiles(width, innerWidth, stepX),
    rows: countTiles(height, innerHeight, stepY),
    sheetWidth,
    sheetHeight,
    margin,
    overlap,
    innerWidth,
    innerHeight,
    stepX,
    stepY,
    width,
    height,
    scale,
  };
}

/** The layout, or the one that needs fewer sheets if both are allowed. */
export function getTiling(
  page: Size,
  target: TargetSize,
  options: TilingOptions,
): Tiling {
  const portrait = createTiling(page, target, options, false);
  if (options.orientation === "portrait") return portrait;
  const landscape = createTiling(page, target, options, true);
  if (options.orientation === "landscape") return landscape;
  return landscape.columns * landscape.rows < portrait.columns * portrait.rows
    ? landscape
    : portrait;
}

export interface Tile {
  readonly column: number;
  readonly row: number;
  /** A1, A2 … in the first row, B1, B2 … in the second. */
  readonly name: string;
  /** Position on the finished page in points, from the top left. */
  readonly x: number;
  readonly y: number;
}

export function getRowName(row: number): string {
  const letter = String.fromCharCode(65 + (row % 26));
  return row < 26 ? letter : getRowName(Math.floor(row / 26) - 1) + letter;
}

export function getTiles({ columns, rows, stepX, stepY }: Tiling): Tile[] {
  return Array.from({ length: rows * columns }, (_, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    return {
      column,
      row,
      name: `${getRowName(row)}${column + 1}`,
      x: column * stepX,
      y: row * stepY,
    };
  });
}

/**
 * Names of the sheets with nothing on them. What lies in the overlap is also
 * on the sheet before, so it does not count.
 */
export function findEmptyTiles(tiling: Tiling, image: GreyImage): string[] {
  const pixelsX = image.width / tiling.width;
  const pixelsY = image.height / tiling.height;
  return getTiles(tiling)
    .filter(({ x, y, column, row }) => {
      const startX = column > 0 ? x + tiling.overlap : x;
      const startY = row > 0 ? y + tiling.overlap : y;
      const left = Math.floor(startX * pixelsX);
      const top = Math.floor(startY * pixelsY);
      const right = Math.min(
        image.width,
        Math.ceil((x + tiling.innerWidth) * pixelsX),
      );
      const bottom = Math.min(
        image.height,
        Math.ceil((y + tiling.innerHeight) * pixelsY),
      );
      for (let line = top; line < bottom; line += 1) {
        const from = line * image.width;
        for (let at = from + left; at < from + right; at += 1) {
          if (image.data[at] < 250) return false;
        }
      }
      return true;
    })
    .map((tile) => tile.name);
}

/** The printed part of the page on one sheet, from its bottom left corner. */
export function getTileClip(tiling: Tiling, { x, y }: Tile): Box {
  const { margin, innerWidth, innerHeight } = tiling;
  const top = margin + innerHeight;
  return {
    left: margin,
    right: margin + Math.min(innerWidth, tiling.width - x),
    top,
    bottom: top - Math.min(innerHeight, tiling.height - y),
  };
}

export function formatLength(points: number) {
  const centimetres = points / mm / 10;
  const digits = centimetres < 10 ? 1 : 0;
  return `${centimetres.toFixed(digits)} cm (${(points / 72).toFixed(1)} in)`;
}

export function getTiledFilename(name: string, paper: PaperSize) {
  const stem = sanitizeFilename(name.replace(/\.(pdf|png|jpe?g)$/i, ""));
  return `${stem || "poster"}-${paper}-sheets.pdf`;
}

/** Clockwise turn for a photo's Exif orientation. Mirrored ones are rare. */
export function getPhotoTurn(orientation: string | undefined): QuarterTurn {
  const turns: Readonly<Record<string, QuarterTurn>> = {
    3: 180,
    6: 90,
    8: 270,
  };
  return turns[orientation ?? ""] ?? 0;
}
