"use client";

/* eslint-disable jsx-a11y/no-noninteractive-element-interactions -- Dragging a row is a shortcut for a mouse. The move buttons do the same with any input. */

import { useState } from "react";

import {
  FilePicker,
  FileResult,
  ProcessingStatus,
} from "@/components/file-tools";
import { ActionButton } from "@/components/tool-shell/action-button";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { IconButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { formatFileSize } from "@/lib/file-tools/format";
import type { FileToolResult, FileToolStatus } from "@/lib/file-tools/types";
import {
  loadPdfDocument,
  reorderAndRotatePdfPages,
} from "@/lib/pdf/pdf-lib-client";
import { maxPdfFileBytes, pdfAccept } from "@/lib/pdf/types";
import { recordToolHistory } from "@/lib/storage/tool-activity";

import {
  createPdfPageEdits,
  getEditedPdfFilename,
  movePdfPageEdit,
  rotatePdfPageEdit,
  type PdfPageEdit,
} from "./logic";

function getPdfErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("encrypted") || message.includes("password")) {
    return "This PDF is password-protected or encrypted. Remove its password before editing pages.";
  }
  return "This PDF could not be read. Check that it is a valid, unprotected PDF.";
}

export default function PdfReorderRotateWorkspace({ slug }: { slug: string }) {
  const [file, setFile] = useState<File>();
  const [pages, setPages] = useState<PdfPageEdit[]>([]);
  const [dragIndex, setDragIndex] = useState<number>();
  const [result, setResult] = useState<FileToolResult>();
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [error, setError] = useState("");

  function resetResult() {
    setResult(undefined);
    if (file && status === "success") setStatus("ready");
  }

  function clearAll() {
    setFile(undefined);
    setPages([]);
    setDragIndex(undefined);
    setResult(undefined);
    setError("");
    setStatus("idle");
  }

  async function selectFile(files: readonly File[]) {
    const nextFile = files[0];
    if (!nextFile) {
      clearAll();
      return;
    }
    setFile(nextFile);
    setPages([]);
    setResult(undefined);
    setError("");
    setStatus("processing");
    try {
      const document = await loadPdfDocument(nextFile);
      const pageCount = document.getPageCount();
      if (!pageCount) throw new Error("empty");
      setPages(createPdfPageEdits(pageCount));
      setStatus("ready");
    } catch (loadError) {
      setError(getPdfErrorMessage(loadError));
      setStatus("error");
    }
  }

  function changePages(nextPages: PdfPageEdit[]) {
    setPages(nextPages);
    resetResult();
  }

  async function saveEditedPdf() {
    if (!file || !pages.length || status === "processing") return;
    setResult(undefined);
    setError("");
    setStatus("processing");
    try {
      const bytes = await reorderAndRotatePdfPages(file, pages);
      const blob = new Blob([new Uint8Array(bytes)], {
        type: "application/pdf",
      });
      const rotatedPages = pages.filter((page) => page.rotation !== 0).length;
      setResult({
        blob,
        filename: getEditedPdfFilename(file.name),
        mimeType: "application/pdf",
        summary: `${pages.length} pages were kept in your selected order${rotatedPages ? `, with ${rotatedPages} rotated` : ""}.`,
        before: [
          { label: "Pages", value: String(pages.length) },
          { label: "File size", value: formatFileSize(file.size) },
        ],
        after: [
          { label: "Pages", value: String(pages.length) },
          { label: "Rotated pages", value: String(rotatedPages) },
          { label: "File size", value: formatFileSize(blob.size) },
        ],
      });
      setStatus("success");
      recordToolHistory(slug, "processed", { sensitive: false });
    } catch (saveError) {
      setError(getPdfErrorMessage(saveError));
      setStatus("error");
    }
  }

  return (
    <div>
      <FilePicker
        accept={pdfAccept}
        description="PDF files."
        disabled={status === "processing"}
        expectedOutput="A new PDF with the page order and rotations you choose."
        files={file ? [file] : []}
        label="Choose a PDF or drop it here"
        maxSizeBytes={maxPdfFileBytes}
        onFilesChange={selectFile}
      />
      <ProcessingStatus message={error || undefined} status={status} />

      {file && pages.length ? (
        <section aria-labelledby="pdf-page-editor-title" className="mt-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="content-title" id="pdf-page-editor-title">
              Page order and rotation
            </h2>
            <p className="text-sm text-ink-muted">
              {pages.length} {pages.length === 1 ? "page" : "pages"} ·{" "}
              {formatFileSize(file.size)}
            </p>
          </div>
          <p className="mt-1 text-sm leading-6 text-ink-muted">
            Move pages with the arrows, or drag them. Each tap on rotate turns a
            page by 90°.
          </p>
          <ol
            className="mt-4 grid gap-2"
            aria-label="PDF pages in output order"
          >
            {pages.map((page, index) => (
              <li
                className="flex items-center gap-2 rounded-control bg-canvas p-2.5 sm:gap-3"
                draggable={status !== "processing"}
                key={page.sourceIndex}
                onDragEnd={() => setDragIndex(undefined)}
                onDragOver={(event) => event.preventDefault()}
                onDragStart={() => setDragIndex(index)}
                onDrop={(event) => {
                  if (dragIndex === undefined) return;
                  event.preventDefault();
                  changePages(movePdfPageEdit(pages, dragIndex, index));
                  setDragIndex(undefined);
                }}
              >
                <Icon
                  className="hidden size-5 shrink-0 cursor-grab text-ink-subtle pointer-fine:block"
                  name="grip-vertical"
                />
                <span
                  aria-hidden="true"
                  className="grid size-11 shrink-0 place-items-center rounded-full bg-panel text-base font-medium tabular-nums"
                >
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-medium">
                    Page {page.sourceIndex + 1}
                  </p>
                  <p className="text-sm text-ink-muted">
                    {page.rotation === 0
                      ? "Not rotated"
                      : `Rotated ${page.rotation}°`}
                  </p>
                </div>
                <div className="flex shrink-0">
                  <IconButton
                    disabled={status === "processing" || index === 0}
                    icon="arrow-up"
                    label={`Move page ${page.sourceIndex + 1} up`}
                    onClick={() =>
                      changePages(movePdfPageEdit(pages, index, index - 1))
                    }
                    tone="quiet"
                  />
                  <IconButton
                    disabled={
                      status === "processing" || index === pages.length - 1
                    }
                    icon="arrow-down"
                    label={`Move page ${page.sourceIndex + 1} down`}
                    onClick={() =>
                      changePages(movePdfPageEdit(pages, index, index + 1))
                    }
                    tone="quiet"
                  />
                  <IconButton
                    disabled={status === "processing"}
                    icon="rotate-cw"
                    label={`Rotate page ${page.sourceIndex + 1} clockwise`}
                    onClick={() =>
                      changePages(rotatePdfPageEdit(pages, page.sourceIndex))
                    }
                    tone="quiet"
                  />
                </div>
              </li>
            ))}
          </ol>
          <div className="action-bar">
            <ToolActions label="PDF page editor actions">
              <ActionButton
                disabled={status === "processing"}
                onClick={saveEditedPdf}
                tone="primary"
              >
                Save edited PDF
              </ActionButton>
              <ClearButton
                disabled={status === "processing"}
                onClear={clearAll}
              />
            </ToolActions>
          </div>
        </section>
      ) : null}
      {result ? (
        <FileResult
          analyticsKind="document"
          onClear={clearAll}
          onDownloaded={() =>
            recordToolHistory(slug, "downloaded", { sensitive: false })
          }
          result={result}
        />
      ) : null}
    </div>
  );
}
