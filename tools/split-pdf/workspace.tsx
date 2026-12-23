"use client";

import { useRef, useState } from "react";

import { FilePicker, ProcessingStatus } from "@/components/file-tools";
import { ActionButton } from "@/components/tool-shell/action-button";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { DownloadButton } from "@/components/tool-shell/download-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { NumberField, RadioCards, TextField } from "@/components/ui/fields";
import { formatFileSize } from "@/lib/file-tools/format";
import type { FileToolStatus } from "@/lib/file-tools/types";
import {
  getPdfOutputFilename,
  parsePdfPageSelection,
  validatePdfPageRange,
} from "@/lib/pdf/file";
import {
  extractPdfPages,
  loadPdfDocument,
  splitPdfIntoPages,
} from "@/lib/pdf/pdf-lib-client";
import { maxPdfFileBytes, pdfAccept } from "@/lib/pdf/types";
import { recordToolHistory } from "@/lib/storage/tool-activity";

type SplitMode = "range" | "specific" | "individual";

const splitModes = [
  {
    value: "range",
    label: "A range",
    description: "One PDF from consecutive pages.",
  },
  {
    value: "specific",
    label: "Chosen pages",
    description: "One PDF from a page list.",
  },
  {
    value: "individual",
    label: "Every page",
    description: "One PDF for each page.",
  },
] as const;

interface SplitOutput {
  readonly blob: Blob;
  readonly filename: string;
  readonly pages: string;
}

function getPdfErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("encrypted") || message.includes("password")) {
    return "This PDF is password-protected or encrypted. Remove its password before splitting.";
  }
  return "This PDF could not be read. Choose a valid, unprotected PDF and try again.";
}

function createPdfBlob(bytes: Uint8Array) {
  return new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
}

export default function SplitPdfWorkspace({ slug }: { slug: string }) {
  const [file, setFile] = useState<File>();
  const [pageCount, setPageCount] = useState<number>();
  const [mode, setMode] = useState<SplitMode>("range");
  const [rangeStart, setRangeStart] = useState("1");
  const [rangeEnd, setRangeEnd] = useState("");
  const [specificPages, setSpecificPages] = useState("");
  const [outputs, setOutputs] = useState<SplitOutput[]>([]);
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [error, setError] = useState("");
  const selectionVersion = useRef(0);

  function resetResults() {
    setOutputs([]);
    setError("");
  }

  async function changeFiles(nextFiles: readonly File[]) {
    const nextFile = nextFiles[0];
    const version = ++selectionVersion.current;
    setFile(nextFile);
    setPageCount(undefined);
    resetResults();

    if (!nextFile) {
      setStatus("idle");
      return;
    }

    setStatus("processing");
    try {
      const document = await loadPdfDocument(nextFile);
      if (selectionVersion.current !== version) return;
      const nextPageCount = document.getPageCount();
      setPageCount(nextPageCount);
      setRangeEnd(String(nextPageCount));
      setStatus("ready");
    } catch (fileError) {
      if (selectionVersion.current !== version) return;
      setError(getPdfErrorMessage(fileError));
      setStatus("error");
    }
  }

  function changeMode(nextMode: SplitMode) {
    setMode(nextMode);
    resetResults();
    if (file && pageCount) setStatus("ready");
  }

  function clearAll() {
    selectionVersion.current += 1;
    setFile(undefined);
    setPageCount(undefined);
    setRangeStart("1");
    setRangeEnd("");
    setSpecificPages("");
    resetResults();
    setStatus("idle");
  }

  async function split() {
    if (!file || !pageCount || status === "processing") return;
    resetResults();

    let pageNumbers: readonly number[] = [];
    if (mode === "range") {
      const range = { start: Number(rangeStart), end: Number(rangeEnd) };
      const rangeError = validatePdfPageRange(range, pageCount);
      if (rangeError) {
        setError(rangeError);
        setStatus("error");
        return;
      }
      pageNumbers = Array.from(
        { length: range.end - range.start + 1 },
        (_, index) => range.start + index,
      );
    } else if (mode === "specific") {
      const selection = parsePdfPageSelection(specificPages, pageCount);
      if ("error" in selection) {
        setError(selection.error);
        setStatus("error");
        return;
      }
      pageNumbers = selection.pageNumbers;
    }

    setStatus("processing");
    try {
      const nextOutputs =
        mode === "individual"
          ? (await splitPdfIntoPages(file)).map((bytes, index) => ({
              blob: createPdfBlob(bytes),
              filename: getPdfOutputFilename(file.name, `page-${index + 1}`),
              pages: `Page ${index + 1}`,
            }))
          : [
              {
                blob: createPdfBlob(await extractPdfPages(file, pageNumbers)),
                filename: getPdfOutputFilename(
                  file.name,
                  mode === "range"
                    ? `pages-${rangeStart}-${rangeEnd}`
                    : "selected-pages",
                ),
                pages:
                  mode === "range"
                    ? `Pages ${rangeStart}-${rangeEnd}`
                    : `Pages ${specificPages}`,
              },
            ];
      setOutputs(nextOutputs);
      setStatus("success");
      recordToolHistory(slug, "processed", { sensitive: false });
    } catch (splitError) {
      setError(getPdfErrorMessage(splitError));
      setStatus("error");
    }
  }

  const isBusy = status === "processing";

  return (
    <div>
      <FilePicker
        accept={pdfAccept}
        description="PDF files."
        disabled={isBusy}
        files={file ? [file] : []}
        label="Choose a PDF or drop it here"
        maxSizeBytes={maxPdfFileBytes}
        onFilesChange={changeFiles}
        expectedOutput="One or more new PDFs containing the pages you select."
      />
      <ProcessingStatus
        message={error || (isBusy && file ? "Working on your PDF." : undefined)}
        status={status}
      />

      {file && pageCount ? (
        <section aria-labelledby="split-options-title" className="mt-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="content-title" id="split-options-title">
              Split options
            </h2>
            <p className="text-sm text-ink-muted">
              {pageCount} {pageCount === 1 ? "page" : "pages"}
            </p>
          </div>
          <RadioCards
            className="mt-4"
            disabled={isBusy}
            hideLabel
            label="How to split this PDF"
            onChange={changeMode}
            options={splitModes}
            value={mode}
          />

          {mode === "range" ? (
            <div className="mt-5 grid gap-5 sm:grid-cols-2">
              <NumberField
                disabled={isBusy}
                label="First page"
                max={pageCount}
                min={1}
                onChange={setRangeStart}
                value={rangeStart}
              />
              <NumberField
                disabled={isBusy}
                label="Last page"
                max={pageCount}
                min={1}
                onChange={setRangeEnd}
                value={rangeEnd}
              />
            </div>
          ) : null}

          {mode === "specific" ? (
            <TextField
              className="mt-5"
              disabled={isBusy}
              help={`For example 1-3,6,8-10. This PDF has ${pageCount} ${pageCount === 1 ? "page" : "pages"}.`}
              label="Pages to extract"
              onChange={setSpecificPages}
              placeholder="1-3,6,8-10"
              value={specificPages}
            />
          ) : null}

          <div className="action-bar">
            <ToolActions label="Split PDF actions">
              <ActionButton disabled={isBusy} onClick={split} tone="primary">
                {mode === "individual" ? "Split PDF" : "Extract pages"}
              </ActionButton>
              <ClearButton disabled={isBusy} onClear={clearAll} />
            </ToolActions>
          </div>
        </section>
      ) : null}

      {outputs.length ? (
        <section
          aria-labelledby="split-results-title"
          className="feature-card mt-6 p-5 sm:p-8"
        >
          <h2
            className="content-title text-feature-ink"
            id="split-results-title"
          >
            {outputs.length === 1
              ? "Your PDF is ready to download"
              : `${outputs.length} PDFs are ready to download`}
          </h2>

          <ol className="mt-5 grid gap-2">
            {outputs.map((output) => (
              <li
                className="flex flex-wrap items-center justify-between gap-3 rounded-field border border-feature-line p-3 pl-4"
                key={output.filename}
              >
                <div className="min-w-0">
                  <p className="truncate text-base font-medium">
                    {output.filename}
                  </p>
                  <p className="text-sm text-feature-muted">
                    {output.pages} · {formatFileSize(output.blob.size)}
                  </p>
                </div>
                <DownloadButton
                  analyticsKind="document"
                  data={output.blob}
                  filename={output.filename}
                  label={
                    <>
                      Download
                      <span className="sr-only"> {output.filename}</span>
                    </>
                  }
                  mimeType="application/pdf"
                  onDownloaded={() =>
                    recordToolHistory(slug, "downloaded", { sensitive: false })
                  }
                  tone="mint"
                />
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </div>
  );
}
