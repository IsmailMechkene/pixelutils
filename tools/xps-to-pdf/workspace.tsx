"use client";

import { useEffect, useRef, useState } from "react";

import {
  FilePicker,
  FileResult,
  ProcessingStatus,
} from "@/components/file-tools";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import { formatFileSize } from "@/lib/file-tools/format";
import type { FileToolResult, FileToolStatus } from "@/lib/file-tools/types";

import { convertFile } from "./browser";
import {
  getOutputName,
  getProblemMessage,
  maxXpsBytes,
  xpsAccept,
} from "./logic";

interface Progress {
  readonly page: number;
  readonly pageCount: number;
}

// Printed documents are often private, so this tool never keeps a history.
export default function XpsToPdfWorkspace() {
  const [file, setFile] = useState<File>();
  const [result, setResult] = useState<FileToolResult>();
  const [warnings, setWarnings] = useState<readonly string[]>([]);
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [error, setError] = useState("");
  const [progress, setProgress] = useState<Progress>();
  const latestRequest = useRef(0);

  useEffect(
    () => () => {
      latestRequest.current += 1;
    },
    [],
  );

  async function openFile(files: readonly File[]) {
    latestRequest.current += 1;
    const request = latestRequest.current;
    const isWanted = () => request === latestRequest.current;
    const nextFile = files[0];
    setFile(nextFile);
    setResult(undefined);
    setWarnings([]);
    setError("");
    setProgress(undefined);
    setStatus(nextFile ? "processing" : "idle");
    if (!nextFile) return;
    try {
      const converted = await convertFile(
        nextFile,
        isWanted,
        (page, pageCount) => {
          if (isWanted()) setProgress({ page, pageCount });
        },
      );
      if (!converted || !isWanted()) return;
      const { bytes, pageCount } = converted;
      setResult({
        blob: new Blob([bytes.slice()], { type: "application/pdf" }),
        filename: getOutputName(nextFile.name),
        mimeType: "application/pdf",
        summary:
          converted.warnings.length > 0
            ? "Please compare it with the original. The notes below say why."
            : "The text can be searched and copied.",
        before: [
          { label: "Name", value: nextFile.name },
          { label: "File size", value: formatFileSize(nextFile.size) },
        ],
        after: [{ label: "Pages", value: String(pageCount) }],
      });
      setWarnings(converted.warnings);
      setStatus("success");
    } catch (cause) {
      if (!isWanted()) return;
      setError(getProblemMessage(cause));
      setStatus("error");
    }
  }

  const message =
    status === "error"
      ? error
      : status === "success"
        ? "Converted. Your PDF is below."
        : progress && progress.pageCount > 1
          ? `Converting page ${progress.page} of ${progress.pageCount}.`
          : "Converting the document.";

  return (
    <div>
      <FilePicker
        accept={xpsAccept}
        description="One XPS or OXPS document. It is converted right away."
        expectedOutput="A PDF with text that can be searched and copied."
        files={file ? [file] : []}
        label="Choose an XPS file or drop it here"
        maxSizeBytes={maxXpsBytes}
        onFilesChange={(files) => void openFile(files)}
      />
      <ProcessingStatus
        message={message}
        progress={
          status === "processing" && progress && progress.pageCount > 1
            ? Math.round((progress.page / progress.pageCount) * 100)
            : undefined
        }
        status={status}
      />
      {result ? (
        <FileResult onClear={() => void openFile([])} result={result} />
      ) : null}
      {warnings.length > 0 ? (
        <div className="mt-4">
          <ToolNotice title="Compare with the original" tone="warning">
            <ul className="grid gap-1">
              {warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </ToolNotice>
        </div>
      ) : null}
    </div>
  );
}
