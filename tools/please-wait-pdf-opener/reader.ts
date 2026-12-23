import { loadPdfRenderer } from "@/lib/pdf/pdf-renderer-client";
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from "pdfjs-dist";

import {
  createPrintRules,
  getSafeFormLink,
  isPleaseWaitText,
  type PageSize,
  printScale,
} from "./logic";

const printId = "form-print";

// Many forms expect fonts that only come with Adobe Reader. PDF.js replaces
// them with Liberation Sans, which is fetched from this site when needed.
const fallbackFonts: Readonly<Record<string, URL>> = {
  "LiberationSans-Regular.ttf": new URL(
    "pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf",
    import.meta.url,
  ),
  "LiberationSans-Bold.ttf": new URL(
    "pdfjs-dist/standard_fonts/LiberationSans-Bold.ttf",
    import.meta.url,
  ),
  "LiberationSans-Italic.ttf": new URL(
    "pdfjs-dist/standard_fonts/LiberationSans-Italic.ttf",
    import.meta.url,
  ),
  "LiberationSans-BoldItalic.ttf": new URL(
    "pdfjs-dist/standard_fonts/LiberationSans-BoldItalic.ttf",
    import.meta.url,
  ),
};

class FallbackFontFactory {
  async fetch({ filename }: { kind: string; filename: string }) {
    const url = fallbackFonts[filename];
    if (!url) throw new Error(`No fallback for ${filename}.`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load ${filename}.`);
    return new Uint8Array(await response.arrayBuffer());
  }
}

const linkService = {
  addLinkAttributes(link: HTMLAnchorElement, value: unknown) {
    const href = getSafeFormLink(value);
    if (!href) return;
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer nofollow";
  },
};

type XfaNode = Parameters<
  typeof import("pdfjs-dist").XfaLayer.render
>[0]["xfaHtml"];

interface XfaPage extends PageSize {
  readonly html: XfaNode;
}

export interface AdobeForm {
  readonly pages: readonly XfaPage[];
  readonly document: PDFDocumentProxy;
  readonly task: PDFDocumentLoadingTask;
}

export type OpenedPdf =
  | { readonly type: "form"; readonly form: AdobeForm }
  /** An Adobe form in a variant that PDF.js cannot read. */
  | { readonly type: "unsupported" }
  | { readonly type: "ordinary"; readonly pageCount: number };

async function readPages(document: PDFDocumentProxy): Promise<XfaPage[]> {
  const pages: XfaPage[] = [];
  for (let number = 1; number <= document.numPages; number += 1) {
    const page = await document.getPage(number);
    const html = await page.getXfa();
    if (!html) continue;
    const [left, top, right, bottom] = page.view;
    pages.push({ html, width: right - left, height: bottom - top });
  }
  return pages;
}

export async function openAdobePdf(file: File): Promise<OpenedPdf> {
  const pdfjs = await loadPdfRenderer();
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    enableXfa: true,
    BinaryDataFactory: FallbackFontFactory,
    useWorkerFetch: false,
  });
  let isForm = false;
  try {
    const document = await task.promise;
    if (document.isPureXfa) {
      const pages = await readPages(document);
      if (pages.length === 0) return { type: "unsupported" };
      isForm = true;
      return { type: "form", form: { pages, document, task } };
    }
    const content = await (await document.getPage(1)).getTextContent();
    const text = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ");
    return isPleaseWaitText(text)
      ? { type: "unsupported" }
      : { type: "ordinary", pageCount: document.numPages };
  } finally {
    if (!isForm) await task.destroy();
  }
}

async function createPageElements(
  form: AdobeForm,
  intent: "display" | "print",
) {
  const { XfaLayer } = await loadPdfRenderer();
  return form.pages.map((page, index) => {
    const element = document.createElement("div");
    element.className = "form-page";
    element.style.setProperty("--page-width", String(page.width));
    element.style.setProperty("--page-height", String(page.height));
    if (intent === "display") {
      element.role = "group";
      element.ariaLabel = `Page ${index + 1} of ${form.pages.length}`;
    }
    const layer = document.createElement("div");
    element.append(layer);
    XfaLayer.render({
      div: layer,
      xfaHtml: page.html,
      annotationStorage: form.document.annotationStorage,
      linkService,
      intent,
    } as unknown as Parameters<typeof XfaLayer.render>[0]);
    return element;
  });
}

export async function showForm(form: AdobeForm, container: HTMLElement) {
  container.replaceChildren(...(await createPageElements(form, "display")));
}

export function removePrintCopy() {
  document.getElementById(printId)?.remove();
  document.getElementById(`${printId}-rules`)?.remove();
}

/**
 * Opens the print window with only the form in it, at its true paper size. The
 * browser's "Save as PDF" then creates a normal PDF with real text.
 */
export async function printForm(form: AdobeForm) {
  removePrintCopy();
  const root = document.createElement("div");
  root.id = printId;
  root.style.setProperty("--form-scale", String(printScale));
  root.append(...(await createPageElements(form, "print")));
  const rules = document.createElement("style");
  rules.id = `${printId}-rules`;
  rules.textContent = `@media print { ${createPrintRules(printId, form.pages)} }`;
  document.head.append(rules);
  document.body.append(root);
  await Promise.all(
    Array.from(root.querySelectorAll("img"), (image) =>
      image.decode().catch(() => {}),
    ),
  );
  // The copy stays until the next print: phones build their preview late.
  window.print();
}

/** The same Adobe form with the answers typed into it. */
export async function saveFilledForm(form: AdobeForm) {
  return new Blob([await form.document.saveDocument()], {
    type: "application/pdf",
  });
}
