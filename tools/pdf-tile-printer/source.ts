import { loadPdfLib } from "@/lib/pdf/pdf-lib-client";
import {
  readImageDimensions,
  validateImageDimensions,
} from "@/tools/image-compressor/logic";
import { inspectImageMetadata } from "@/tools/image-metadata-viewer/logic";
import type { GreyImage } from "@/tools/shipping-label-cropper/detect";
import {
  openPdf,
  openPdfForDisplay,
  pdfPermissions,
} from "@/tools/shipping-label-cropper/open-pdf";
import {
  type PdfLayer,
  readLayers,
} from "@/tools/shipping-label-cropper/pdf-pages";
import {
  readGreyImage,
  releaseCanvas,
  renderPage,
  toPreviewUrl,
} from "@/tools/shipping-label-cropper/renderer";
import type { PDFDocument } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";

import { getPhotoTurn, type Size } from "./logic";
import { createPicturePdf, getPageSize } from "./pdf";

export type SourceProblem = "type" | "picture" | "picture-size" | "pages";

export class SourceError extends Error {
  constructor(readonly problem: SourceProblem) {
    super(problem);
    this.name = "SourceError";
  }
}

export const maxSourcePages = 200;
const maxPicturePixels = 60_000_000;

export interface TileSource {
  readonly document: PDFDocument;
  readonly pdf: PDFDocumentProxy;
  readonly isPicture: boolean;
  readonly pages: readonly Size[];
  readonly layers: readonly PdfLayer[];
}

export interface PageView {
  readonly url: string;
  /** For finding empty sheets. */
  readonly image: GreyImage;
}

function getPictureType(bytes: Uint8Array) {
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return "image/jpeg";
  if (bytes[0] === 0x89 && bytes[1] === 0x50) return "image/png";
  return undefined;
}

async function convertPicture(bytes: Uint8Array) {
  const type = getPictureType(bytes);
  if (!type) throw new SourceError("type");
  const size = readImageDimensions(bytes, type);
  if (!size) throw new SourceError("picture");
  if (
    size.width * size.height > maxPicturePixels ||
    validateImageDimensions(size.width, size.height)
  ) {
    throw new SourceError("picture-size");
  }
  const orientation =
    type === "image/jpeg"
      ? inspectImageMetadata(bytes, type).find(
          (field) => field.label === "Orientation",
        )?.value
      : undefined;
  try {
    return await createPicturePdf(
      await loadPdfLib(),
      bytes,
      type === "image/jpeg",
      getPhotoTurn(orientation),
    );
  } catch {
    throw new SourceError("picture");
  }
}

export async function openSource(file: File): Promise<TileSource> {
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  const isPdf =
    new TextDecoder("latin1").decode(head).includes("%PDF") ||
    /\.pdf$/i.test(file.name);
  const picture = isPdf
    ? undefined
    : await convertPicture(new Uint8Array(await file.arrayBuffer()));
  const { document, bytes } = await openPdf(
    picture ? new Blob([picture]) : file,
    [pdfPermissions.print],
  );
  if (document.getPageCount() > maxSourcePages) throw new SourceError("pages");
  const lib = await loadPdfLib();
  return {
    document,
    pdf: await openPdfForDisplay(bytes),
    isPicture: Boolean(picture),
    pages: document.getPages().map((page) => getPageSize(lib, page)),
    layers: readLayers(lib, document),
  };
}

export async function createView(
  source: TileSource,
  pageIndex: number,
  hiddenLayers: ReadonlySet<string>,
): Promise<PageView> {
  const config = await source.pdf.getOptionalContentConfig();
  for (const { id } of source.layers) {
    config.setVisibility(id, !hiddenLayers.has(id), false);
  }
  const { canvas, scale } = await renderPage(
    source.pdf,
    pageIndex + 1,
    { scale: 2, maxPixels: 2_500_000 },
    config,
  );
  try {
    return {
      image: readGreyImage(canvas, scale),
      url: await toPreviewUrl(canvas),
    };
  } finally {
    releaseCanvas(canvas);
  }
}
