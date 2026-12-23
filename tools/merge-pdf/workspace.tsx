"use client";

import { useState } from "react";

import {
  FilePicker,
  FileResult,
  ProcessingStatus,
  ReorderableFileList,
} from "@/components/file-tools";
import { ActionButton } from "@/components/tool-shell/action-button";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { formatFileSize } from "@/lib/file-tools/format";
import type { FileToolResult, FileToolStatus } from "@/lib/file-tools/types";
import { mergePdfFiles } from "@/lib/pdf/pdf-lib-client";
import { maxPdfFileBytes, pdfAccept } from "@/lib/pdf/types";
import { recordToolHistory } from "@/lib/storage/tool-activity";

function getMergeErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("encrypted") || message.includes("password")) {
    return "One of these PDFs is password-protected or encrypted. Remove its password before merging.";
  }
  return "One of these PDFs could not be read. Check that every file is a valid, unprotected PDF.";
}

export default function MergePdfWorkspace({ slug }: { slug: string }) {
  const [files, setFiles] = useState<File[]>([]);
  const [result, setResult] = useState<FileToolResult>();
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [error, setError] = useState("");

  function clearResult() {
    setResult(undefined);
  }

  function changeFiles(nextFiles: readonly File[]) {
    setFiles([...nextFiles]);
    clearResult();
    setError("");
    setStatus(nextFiles.length ? "ready" : "idle");
  }

  function clearAll() {
    setFiles([]);
    clearResult();
    setError("");
    setStatus("idle");
  }

  async function merge() {
    if (files.length < 2 || status === "processing") return;
    clearResult();
    setError("");
    setStatus("processing");
    try {
      const bytes = await mergePdfFiles(files);
      const blob = new Blob([new Uint8Array(bytes)], {
        type: "application/pdf",
      });
      setResult({
        blob,
        filename: "merged.pdf",
        mimeType: "application/pdf",
        summary: `${files.length} PDFs were merged in the selected order.`,
        before: [
          { label: "Files", value: String(files.length) },
          {
            label: "Total size",
            value: formatFileSize(
              files.reduce((total, file) => total + file.size, 0),
            ),
          },
        ],
        after: [{ label: "File size", value: formatFileSize(blob.size) }],
      });
      setStatus("success");
      recordToolHistory(slug, "processed", { sensitive: false });
    } catch (mergeError) {
      setError(getMergeErrorMessage(mergeError));
      setStatus("error");
    }
  }

  const totalSize = files.reduce((total, file) => total + file.size, 0);

  return (
    <div>
      <FilePicker
        accept={pdfAccept}
        description="PDF files."
        disabled={status === "processing"}
        expectedOutput="One merged PDF in the order you choose."
        files={files}
        label="Choose PDFs or drop them here"
        maxSizeBytes={maxPdfFileBytes}
        multiple
        onFilesChange={changeFiles}
        showList={false}
      />
      <ProcessingStatus message={error || undefined} status={status} />

      {files.length ? (
        <section aria-labelledby="merge-files-title" className="mt-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="content-title" id="merge-files-title">
              Files to merge
            </h2>
            <p className="text-sm text-ink-muted">
              {files.length} {files.length === 1 ? "file" : "files"} ·{" "}
              {formatFileSize(totalSize)}
            </p>
          </div>
          <p className="mt-1 text-sm leading-6 text-ink-muted">
            Use the arrows to change the order, or drag the rows.
          </p>
          <ReorderableFileList
            disabled={status === "processing"}
            fileDetails={(file) => `PDF · ${formatFileSize(file.size)}`}
            files={files}
            onFilesChange={changeFiles}
          />
          <div className="action-bar">
            <ToolActions label="Merge PDF actions">
              <ActionButton
                disabled={files.length < 2 || status === "processing"}
                onClick={merge}
                tone="primary"
              >
                Merge PDFs
              </ActionButton>
              <ClearButton
                disabled={status === "processing" || !files.length}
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
