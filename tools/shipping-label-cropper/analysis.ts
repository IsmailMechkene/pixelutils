import type { PDFDocument } from "pdf-lib";

import { loadPdfLib } from "@/lib/pdf/pdf-lib-client";

import { detectLabels } from "./detect";
import {
  fullPage,
  getDisplaySize,
  type PageArea,
  type QuarterTurn,
} from "./geometry";
import { chooseTurn } from "./logic";
import { openPdf, openPdfForDisplay, pdfPermissions } from "./open-pdf";
import { readPageGeometry } from "./pdf-pages";
import {
  readGreyImage,
  readTextDirections,
  releaseCanvas,
  renderPage,
  toPreviewUrl,
} from "./renderer";

export interface EditableLabel {
  readonly area: PageArea;
  readonly turn: QuarterTurn;
}

export interface AnalysedPage {
  readonly id: string;
  readonly file: File;
  readonly document: PDFDocument;
  readonly index: number;
  /** Size of the page as shown, in points. */
  readonly size: { readonly width: number; readonly height: number };
  readonly previewUrl: string;
  /** What the detection found, to go back to it. */
  readonly found: readonly EditableLabel[];
  readonly certain: boolean;
  readonly labels: readonly EditableLabel[];
}

const pointsPerInch = 72;
const scanResolution = 140;
let nextId = 0;

/**
 * Pages without a clear label, such as a packing slip, are left out, unless no
 * page has one.
 */
function leaveOutUncertain(pages: readonly AnalysedPage[]) {
  if (!pages.some((page) => page.certain)) return pages;
  return pages.map((page) => (page.certain ? page : { ...page, labels: [] }));
}

/** Renders each page once and looks for labels. */
export async function analysePdf(
  file: File,
  maxPages: number,
  isCurrent: () => boolean,
  onPage: () => void,
): Promise<readonly AnalysedPage[]> {
  const lib = await loadPdfLib();
  const { document, bytes } = await openPdf(file, [
    pdfPermissions.print,
    pdfPermissions.edit,
  ]);
  if (document.getPageCount() > maxPages) throw new Error("too-many-pages");
  const pdf = await openPdfForDisplay(bytes);
  const pages: AnalysedPage[] = [];
  try {
    for (const [index, page] of document.getPages().entries()) {
      if (!isCurrent()) break;
      const size = getDisplaySize(readPageGeometry(lib, page));
      const { canvas, scale } = await renderPage(pdf, index + 1, {
        scale: scanResolution / pointsPerInch,
        maxPixels: 3_000_000,
      });
      const directions = await readTextDirections(pdf, index + 1);
      // The size from the PDF, since the viewer may treat page units its way.
      const pixelsPerPoint = canvas.width / size.width || scale;
      const { areas, certain } = detectLabels(
        readGreyImage(canvas, pixelsPerPoint),
      );
      const found = areas.map((area) => ({
        area,
        turn: chooseTurn(area, size, directions),
      }));
      pages.push({
        id: `page-${(nextId += 1)}`,
        file,
        document,
        index,
        size,
        previewUrl: await toPreviewUrl(canvas),
        found: found.length > 0 ? found : [{ area: fullPage, turn: 0 }],
        certain,
        labels: found,
      });
      releaseCanvas(canvas);
      onPage();
    }
  } catch (error) {
    releasePages(pages);
    throw error;
  } finally {
    await pdf.loadingTask.destroy();
  }
  return leaveOutUncertain(pages);
}

export function releasePages(pages: readonly AnalysedPage[]) {
  for (const page of pages) URL.revokeObjectURL(page.previewUrl);
}
