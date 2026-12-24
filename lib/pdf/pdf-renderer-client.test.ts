import { afterEach, expect, it, vi } from "vitest";

import { OutdatedBrowserError } from "./errors";
import { loadPdfRenderer } from "./pdf-renderer-client";

const withResolvers = Object.getOwnPropertyDescriptor(Promise, "withResolvers");

afterEach(() => {
  if (withResolvers) {
    Object.defineProperty(Promise, "withResolvers", withResolvers);
  }
  vi.unstubAllGlobals();
});

it("explains the problem in a browser that PDF.js cannot run in", async () => {
  Reflect.deleteProperty(Promise, "withResolvers");
  await expect(loadPdfRenderer()).rejects.toBeInstanceOf(OutdatedBrowserError);
});

it("loads the page and the worker from the build for older browsers", async () => {
  vi.stubGlobal("DOMMatrix", class {});
  const { GlobalWorkerOptions } = await loadPdfRenderer();
  expect(GlobalWorkerOptions.workerSrc).toContain(
    "pdfjs-dist/legacy/build/pdf.worker.mjs",
  );
}, 30_000);
