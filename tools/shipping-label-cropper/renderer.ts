import type { PDFDocumentProxy } from "pdfjs-dist";

import type { GreyImage } from "./detect";
import {
  combine,
  type Matrix,
  pointsPerMillimetre,
  toQuarterTurn,
} from "./geometry";
import type { LabelPlacement, TextDirection } from "./logic";

export type LayerConfig = Awaited<
  ReturnType<PDFDocumentProxy["getOptionalContentConfig"]>
>;

/** Draws a page. `scale` is limited so that phones do not run out of memory. */
export async function renderPage(
  document: PDFDocumentProxy,
  pageNumber: number,
  { scale, maxPixels }: { readonly scale: number; readonly maxPixels: number },
  layers?: LayerConfig,
) {
  const page = await document.getPage(pageNumber);
  const { width, height } = page.getViewport({ scale: 1 });
  const usedScale = Math.min(scale, Math.sqrt(maxPixels / (width * height)));
  const viewport = page.getViewport({ scale: usedScale });
  const canvas = window.document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  try {
    await page.render({
      canvas,
      viewport,
      optionalContentConfigPromise: layers && Promise.resolve(layers),
    }).promise;
    return { canvas, scale: usedScale };
  } finally {
    page.cleanup();
  }
}

/** Frees the memory now instead of whenever the browser gets to it. */
export function releaseCanvas(canvas: HTMLCanvasElement) {
  canvas.width = 1;
  canvas.height = 1;
}

export function readGreyImage(
  canvas: HTMLCanvasElement,
  pixelsPerPoint: number,
): GreyImage {
  const { width, height } = canvas;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas available.");
  const { data: pixels } = context.getImageData(0, 0, width, height);
  const data = new Uint8Array(width * height);
  for (let index = 0; index < data.length; index += 1) {
    const at = index * 4;
    data[index] =
      (pixels[at] * 77 + pixels[at + 1] * 151 + pixels[at + 2] * 28) >> 8;
  }
  return {
    data,
    width,
    height,
    pixelsPerMillimetre: pixelsPerPoint * pointsPerMillimetre,
  };
}

/** Which way the text on a page runs, to turn labels upright. */
export async function readTextDirections(
  document: PDFDocumentProxy,
  pageNumber: number,
): Promise<TextDirection[]> {
  const page = await document.getPage(pageNumber);
  const { width, height, transform } = page.getViewport({ scale: 1 });
  const { items } = await page.getTextContent();
  return items.flatMap((item) => {
    if (!("str" in item) || !item.str.trim()) return [];
    const [a, b, , , x, y] = combine(
      item.transform as unknown as Matrix,
      transform as unknown as Matrix,
    );
    return {
      x: x / width,
      y: y / height,
      angle: toQuarterTurn((Math.atan2(-b, a) * 180) / Math.PI),
      weight: item.str.length,
    };
  });
}

export async function toPreviewUrl(canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.85),
  );
  if (!blob) throw new Error("No preview available.");
  return URL.createObjectURL(blob);
}

/** Shows how the finished label will look, from the picture of its page. */
export function drawLabelPreview(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  page: { readonly width: number; readonly height: number },
  label: { readonly width: number; readonly height: number },
  { matrix, clip }: LabelPlacement,
) {
  const context = canvas.getContext("2d");
  if (!context) return;
  const zoom = 2;
  canvas.width = Math.round(label.width * zoom);
  canvas.height = Math.round(label.height * zoom);
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  // Both the page and the label measure from the bottom, the canvas does not.
  context.setTransform(zoom, 0, 0, -zoom, 0, canvas.height);
  context.beginPath();
  context.rect(
    clip.left,
    clip.bottom,
    clip.right - clip.left,
    clip.top - clip.bottom,
  );
  context.clip();
  context.transform(...matrix);
  context.transform(1, 0, 0, -1, 0, page.height);
  context.drawImage(image, 0, 0, page.width, page.height);
}
