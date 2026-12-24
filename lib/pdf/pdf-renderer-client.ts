import type * as PdfJs from "pdfjs-dist";

import { OutdatedBrowserError } from "./errors";

let rendererPromise: Promise<typeof import("pdfjs-dist")> | undefined;

/**
 * Loads PDF.js only after a client-side rendering tool is used. The worker URL
 * is emitted by Next as a same-origin asset, which keeps document contents
 * entirely in the browser.
 *
 * The standard build of PDF.js only runs in browsers from about 2026. The
 * "legacy" build brings the missing functions along, for the page and for the
 * worker. Always take both files from the same build.
 */
export async function loadPdfRenderer(): Promise<typeof PdfJs> {
  // The one function that PDF.js always needs and the legacy build leaves out.
  if (!("withResolvers" in Promise)) throw new OutdatedBrowserError();
  rendererPromise ??= import("pdfjs-dist/legacy/build/pdf.mjs").then(
    (pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        "pdfjs-dist/legacy/build/pdf.worker.mjs",
        import.meta.url,
      ).toString();
      return pdfjs;
    },
  );
  return rendererPromise;
}
