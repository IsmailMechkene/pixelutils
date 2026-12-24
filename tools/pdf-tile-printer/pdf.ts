import type { PDFDocument, PDFFont, PDFPage } from "pdf-lib";

import {
  type Box,
  combine,
  getDisplayMatrix,
  getDisplaySize,
  pointsPerMillimetre,
} from "@/tools/shipping-label-cropper/geometry";
import {
  createPageSource,
  drawPlacedPage,
  type PdfLayer,
  type PlacedPage,
  preferActualSize,
  readPageGeometry,
} from "@/tools/shipping-label-cropper/pdf-pages";

import {
  formatLength,
  getTileClip,
  getTiles,
  type PaperSize,
  paperSizes,
  type Tile,
  type Tiling,
} from "./logic";

type PdfLib = typeof import("pdf-lib");

export interface TileJob {
  readonly pageIndex: number;
  readonly tiling: Tiling;
  /** Names of sheets that are not printed. */
  readonly skipped: ReadonlySet<string>;
}

export interface TileDocumentOptions {
  readonly paper: PaperSize;
  readonly marks: boolean;
  /** Starts with a page that shows the plan and the test squares. */
  readonly plan: boolean;
  readonly layers?: readonly PdfLayer[];
}

const grey = 0.35;
const thin = 0.5;

/**
 * Cutting line on the left and top, and a dashed line on the right and bottom
 * that shows where the next sheet begins.
 */
function drawMarks(
  lib: PdfLib,
  page: PDFPage,
  tiling: Tiling,
  tile: Tile,
  names: ReadonlySet<string>,
  neighbours: { readonly right?: string; readonly below?: string },
  font: PDFFont,
) {
  const { margin, innerWidth, innerHeight, stepX, stepY, overlap } = tiling;
  const color = lib.grayscale(grey);
  const right = margin + innerWidth;
  const top = margin + innerHeight;
  const line = (x1: number, y1: number, x2: number, y2: number, dash = false) =>
    page.drawLine({
      start: { x: x1, y: y1 },
      end: { x: x2, y: y2 },
      thickness: thin,
      color,
      dashArray: dash ? [4, 3] : undefined,
    });
  if (tile.column > 0) line(margin, margin, margin, top);
  if (tile.row > 0) line(margin, top, right, top);
  const isLastColumn = tile.column === tiling.columns - 1;
  const isLastRow = tile.row === tiling.rows - 1;
  const seamX = margin + stepX;
  const seamY = top - stepY;
  if (!isLastColumn) line(seamX, margin, seamX, top, overlap > 0);
  if (!isLastRow) line(margin, seamY, right, seamY, overlap > 0);

  // The strips are covered by the next sheet, so notes there do no harm.
  const text = (value: string, x: number, y: number, size: number) =>
    page.drawText(value, { x, y, size, font, color });
  if (overlap >= 12) {
    const size = Math.min(9, overlap * 0.5);
    if (neighbours.right && names.has(neighbours.right)) {
      text(neighbours.right, seamX + 3, margin + innerHeight / 2, size);
    }
    if (neighbours.below && names.has(neighbours.below)) {
      text(
        neighbours.below,
        margin + innerWidth / 2,
        margin + (overlap - size) / 2,
        size,
      );
    }
  }
  const size = isLastRow || overlap < 14 ? 14 : Math.min(14, overlap * 0.7);
  text(tile.name, margin + 5, margin + (overlap >= 14 ? 5 : 4), size);
}

function drawPlan(
  lib: PdfLib,
  page: PDFPage,
  placed: PlacedPage,
  geometry: ReturnType<typeof readPageGeometry>,
  { tiling, skipped }: TileJob,
  fonts: { readonly normal: PDFFont; readonly bold: PDFFont },
) {
  const { width, height } = page.getSize();
  const border = 42;
  const black = lib.grayscale(0);
  const color = lib.grayscale(grey);
  const write = (
    value: string,
    x: number,
    y: number,
    size = 10,
    bold = false,
  ) =>
    page.drawText(value, {
      x,
      y,
      size,
      font: bold ? fonts.bold : fonts.normal,
      color: black,
    });
  const count = tiling.columns * tiling.rows - skipped.size;
  let y = height - border - 16;
  write(
    `Your plan: ${count} ${count === 1 ? "sheet" : "sheets"}`,
    border,
    y,
    18,
    true,
  );
  y -= 18;
  write(
    `Finished size: ${formatLength(tiling.width)} wide, ${formatLength(tiling.height)} high`,
    border,
    y,
  );
  for (const step of [
    '1. Print this page first, at 100% or "Actual size". Measure the squares below.',
    "2. Print the other sheets with the same settings.",
    ...(tiling.columns * tiling.rows > 1
      ? [
          "3. Cut each sheet along the solid lines on its left and top edge.",
          tiling.overlap > 0
            ? "4. Lay it on the dashed line of the sheet before it, and tape the sheets together."
            : "4. Put the edges together and tape them.",
        ]
      : []),
  ]) {
    y -= 15;
    write(step, border, y);
  }

  // Squares at the bottom, the plan in the space that is left.
  const centimetres = 50 * pointsPerMillimetre;
  const inches = 144;
  const squares = [
    { x: border, size: centimetres, label: "5 x 5 cm" },
    { x: border + centimetres + 30, size: inches, label: "2 x 2 in" },
  ];
  for (const square of squares) {
    page.drawRectangle({
      x: square.x,
      y: border,
      width: square.size,
      height: square.size,
      borderColor: black,
      borderWidth: thin,
    });
    write(square.label, square.x + 8, border + square.size - 18, 11, true);
    write("Measure this square", square.x + 8, border + square.size - 32, 9);
  }

  const room = {
    width: width - 2 * border,
    height: y - 20 - (border + inches + 24),
  };
  const zoom = Math.min(
    room.width / tiling.width,
    room.height / tiling.height,
    1,
  );
  const left = (width - tiling.width * zoom) / 2;
  const top = y - 20;
  const area: Box = {
    left,
    right: left + tiling.width * zoom,
    top,
    bottom: top - tiling.height * zoom,
  };
  const scale = tiling.scale * zoom;
  drawPlacedPage(
    lib,
    page,
    placed,
    combine(getDisplayMatrix(geometry), [
      scale,
      0,
      0,
      scale,
      area.left,
      area.bottom,
    ]),
    area,
  );
  for (const tile of getTiles(tiling)) {
    const tileWidth = Math.min(tiling.innerWidth, tiling.width - tile.x) * zoom;
    const tileHeight =
      Math.min(tiling.innerHeight, tiling.height - tile.y) * zoom;
    const x = left + tile.x * zoom;
    const bottom = top - tile.y * zoom - tileHeight;
    const isSkipped = skipped.has(tile.name);
    page.drawRectangle({
      x,
      y: bottom,
      width: tileWidth,
      height: tileHeight,
      borderColor: color,
      borderWidth: thin,
      borderDashArray: isSkipped ? [2, 3] : undefined,
    });
    const label = isSkipped ? "empty" : tile.name;
    const size = Math.max(
      3,
      Math.min(12, tileHeight / 3, tileWidth / (label.length * 0.8)),
    );
    page.drawText(label, {
      x: x + tileWidth / 2 - fonts.bold.widthOfTextAtSize(label, size) / 2,
      y: bottom + tileHeight / 2 - size / 3,
      size,
      font: fonts.bold,
      color: isSkipped ? color : black,
    });
  }
}

/** Cuts pages into sheets. Lines and text stay sharp at any size. */
export async function createTiledPdf(
  lib: PdfLib,
  document: PDFDocument,
  jobs: readonly TileJob[],
  { paper, marks, plan, layers }: TileDocumentOptions,
) {
  const output = await lib.PDFDocument.create();
  const fonts = {
    normal: await output.embedFont(lib.StandardFonts.Helvetica),
    bold: await output.embedFont(lib.StandardFonts.HelveticaBold),
  };
  const source = createPageSource(lib, document, output, layers);
  for (const job of jobs) {
    const page = document.getPage(job.pageIndex);
    const geometry = readPageGeometry(lib, page);
    const placed = source.embed(page);
    const { tiling, skipped } = job;
    if (plan) {
      const { width, height } = paperSizes[paper];
      drawPlan(
        lib,
        output.addPage([width, height]),
        placed,
        geometry,
        job,
        fonts,
      );
    }
    const tiles = getTiles(tiling);
    const names = new Set(
      tiles.map((tile) => tile.name).filter((name) => !skipped.has(name)),
    );
    // From page coordinates to the finished page, measured from the bottom.
    const enlarged = combine(getDisplayMatrix(geometry), [
      tiling.scale,
      0,
      0,
      tiling.scale,
      0,
      0,
    ]);
    for (const [index, tile] of tiles.entries()) {
      if (!names.has(tile.name)) continue;
      const sheet = output.addPage([tiling.sheetWidth, tiling.sheetHeight]);
      const top = tiling.margin + tiling.innerHeight;
      drawPlacedPage(
        lib,
        sheet,
        placed,
        combine(enlarged, [
          1,
          0,
          0,
          1,
          tiling.margin - tile.x,
          top - tiling.height + tile.y,
        ]),
        getTileClip(tiling, tile),
      );
      if (marks) {
        drawMarks(
          lib,
          sheet,
          tiling,
          tile,
          names,
          {
            right:
              tile.column < tiling.columns - 1
                ? tiles[index + 1].name
                : undefined,
            below: tiles[index + tiling.columns]?.name,
          },
          fonts.bold,
        );
      }
    }
  }
  source.finish();
  preferActualSize(lib, output);
  return output.save();
}

/** Puts a picture on a page of its own, so it is handled like a PDF. */
export async function createPicturePdf(
  lib: PdfLib,
  bytes: Uint8Array,
  isJpeg: boolean,
  turn: number,
) {
  const document = await lib.PDFDocument.create();
  const image = isJpeg
    ? await document.embedJpg(bytes)
    : await document.embedPng(bytes);
  const page = document.addPage([image.width, image.height]);
  page.drawImage(image, { width: image.width, height: image.height });
  page.setRotation(lib.degrees(turn));
  return new Uint8Array(await document.save());
}

export function getPageSize(lib: PdfLib, page: PDFPage) {
  return getDisplaySize(readPageGeometry(lib, page));
}
