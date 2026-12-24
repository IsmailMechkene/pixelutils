import { getPdfReadProblem } from "@/lib/pdf/errors";
import { loadPdfLib } from "@/lib/pdf/pdf-lib-client";
import { loadPdfRenderer } from "@/lib/pdf/pdf-renderer-client";
import type { PDFDocument } from "pdf-lib";
import type { PDFDocumentProxy } from "pdfjs-dist";

export type PdfOpenProblem = "password" | "restricted" | "invalid" | "empty";

export class PdfOpenError extends Error {
  constructor(readonly problem: PdfOpenProblem) {
    super(problem);
    this.name = "PdfOpenError";
  }
}

/** Permission bits from the PDF standard. */
export const pdfPermissions = { print: 4, edit: 8, fillForms: 256 } as const;

export interface OpenedPdf {
  readonly document: PDFDocument;
  /** Readable by pdf-lib and PDF.js, with the same object numbers in both. */
  readonly bytes: Uint8Array<ArrayBuffer>;
}

export async function openPdfForDisplay(
  bytes: Uint8Array,
): Promise<PDFDocumentProxy> {
  const pdfjs = await loadPdfRenderer();
  // PDF.js takes the buffer away, so it gets its own copy.
  return pdfjs.getDocument({ data: bytes.slice() }).promise;
}

/**
 * pdf-lib cannot read encrypted files and gives up on some damaged ones. PDF.js
 * can write a clean copy, as long as the author allows what we want to do.
 */
async function rewritePdf(
  bytes: Uint8Array,
  permissions: readonly number[],
): Promise<Uint8Array<ArrayBuffer>> {
  let source: PDFDocumentProxy;
  try {
    source = await openPdfForDisplay(bytes);
  } catch (error) {
    const problem = getPdfReadProblem(error);
    if (problem === "outdated") throw error;
    throw new PdfOpenError(problem === "password" ? "password" : "invalid");
  }
  try {
    const allowed = await source.getPermissions();
    if (allowed && !permissions.some((value) => allowed.has(value))) {
      throw new PdfOpenError("restricted");
    }
    const { PDFDocument } = await loadPdfLib();
    const extra = await PDFDocument.create();
    extra.addPage([10, 10]);
    // PDF.js keeps the encryption if all pages come from one file.
    const rewritten = await source.extractPages([
      { document: null },
      { document: await extra.save() },
    ]);
    if (!rewritten) throw new PdfOpenError("invalid");
    const document = await PDFDocument.load(rewritten, {
      updateMetadata: false,
    });
    document.removePage(document.getPageCount() - 1);
    return new Uint8Array(
      await document.save({ updateFieldAppearances: false }),
    );
  } finally {
    await source.loadingTask.destroy();
  }
}

/** Opens a PDF for editing. `permissions`: any one of these is enough. */
export async function openPdf(
  file: Pick<File, "arrayBuffer">,
  permissions: readonly number[],
): Promise<OpenedPdf> {
  const { PDFDocument } = await loadPdfLib();
  const load = async (bytes: Uint8Array<ArrayBuffer>) => {
    const document = await PDFDocument.load(bytes, { updateMetadata: false });
    if (document.getPageCount() === 0) throw new PdfOpenError("empty");
    return { document, bytes };
  };
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    return await load(bytes);
  } catch (error) {
    if (error instanceof PdfOpenError) throw error;
    const rewritten = await rewritePdf(bytes, permissions);
    try {
      return await load(rewritten);
    } catch {
      throw new PdfOpenError("invalid");
    }
  }
}
