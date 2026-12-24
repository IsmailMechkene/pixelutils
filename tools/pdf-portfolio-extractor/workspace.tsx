"use client";

import { useRef, useState } from "react";

import {
  ExtractedFiles,
  FilePicker,
  ProcessingStatus,
} from "@/components/file-tools";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import type { FileToolStatus } from "@/lib/file-tools/types";
import {
  getPdfReadProblem,
  outdatedBrowserMessage,
  type PdfReadProblem,
} from "@/lib/pdf/errors";
import { pdfAccept } from "@/lib/pdf/types";

import {
  getAttachmentsZipName,
  maxPortfolioBytes,
  type PdfAttachments,
} from "./logic";
import { readPdfAttachments } from "./reader";

const problems: Record<PdfReadProblem, string> = {
  password:
    "This PDF is protected with a password. Open it with the password, save a copy without one, and choose that copy.",
  invalid:
    "This file is not a readable PDF. It may be damaged or cut short, so ask the sender for a new copy.",
  outdated: outdatedBrowserMessage,
  unknown:
    "The files inside this PDF could not be read. Try again, or ask the sender to send them separately.",
};

function getStatusMessage({ files, skipped }: PdfAttachments) {
  if (files.length === 1) return "Found 1 file inside.";
  if (files.length > 1) return `Found ${files.length} files inside.`;
  return skipped > 0
    ? "This PDF lists files, but none of them could be saved."
    : "There are no files inside this PDF. It only contains its own pages.";
}

// Attachments are private, so this tool never records local history.
export default function PdfPortfolioExtractorWorkspace() {
  const [file, setFile] = useState<File>();
  const [result, setResult] = useState<PdfAttachments>();
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [error, setError] = useState("");
  const latestRequest = useRef(0);

  function reset(nextFile?: File) {
    latestRequest.current += 1;
    setFile(nextFile);
    setResult(undefined);
    setError("");
    setStatus(nextFile ? "processing" : "idle");
    return latestRequest.current;
  }

  async function openFile(files: readonly File[]) {
    const nextFile = files[0];
    const request = reset(nextFile);
    if (!nextFile) return;
    try {
      const attachments = await readPdfAttachments(nextFile);
      if (request !== latestRequest.current) return;
      setResult(attachments);
      setStatus("success");
    } catch (cause) {
      if (request !== latestRequest.current) return;
      setError(problems[getPdfReadProblem(cause)]);
      setStatus("error");
    }
  }

  return (
    <div>
      <FilePicker
        accept={pdfAccept}
        description="A PDF Portfolio or any PDF with attached files."
        disabled={status === "processing"}
        expectedOutput="The original files, one by one or as a ZIP."
        files={file ? [file] : []}
        label="Choose a PDF or drop it here"
        maxSizeBytes={maxPortfolioBytes}
        onFilesChange={openFile}
      />
      <ProcessingStatus
        message={
          error ||
          (result ? getStatusMessage(result) : "Looking for files inside…")
        }
        status={status}
      />

      {file && result ? (
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6">
          {result.skipped > 0 ? (
            <ToolNotice title="Some files are missing" tone="warning">
              {result.skipped === 1
                ? "1 file is damaged, too large, or listed without its content."
                : `${result.skipped} files are damaged, too large, or listed without their content.`}{" "}
              Ask the sender for them if you need them.
            </ToolNotice>
          ) : null}
          <ExtractedFiles
            files={result.files}
            id="portfolio-files-title"
            title="Files inside"
            zipFilename={getAttachmentsZipName(file.name)}
          />
          <ToolActions label="PDF Portfolio actions">
            <ClearButton onClear={() => reset()} />
          </ToolActions>
        </div>
      ) : null}
    </div>
  );
}
