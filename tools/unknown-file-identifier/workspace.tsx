"use client";

/* eslint-disable @next/next/no-img-element -- The preview is a local object URL, not a network image. */

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { FilePicker, ProcessingStatus } from "@/components/file-tools";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { DownloadButton } from "@/components/tool-shell/download-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import { buttonClass } from "@/components/ui/button";
import { htmlToText } from "@/lib/file-tools/text";
import type { FileToolStatus } from "@/lib/file-tools/types";

import {
  getCorrectName,
  getMisleadingExtension,
  hasMatchingName,
  type Identification,
  identifyFile,
  maxUnknownFileBytes,
  UnknownFileError,
} from "./logic";
import { nextTools } from "./types";

const maxPreviewCharacters = 4000;

interface Result extends Identification {
  readonly name: string;
  readonly previewUrl?: string;
  readonly previewText?: string;
}

function createResult(name: string, data: Uint8Array<ArrayBuffer>): Result {
  const identification = identifyFile(data);
  const { kind, text } = identification;
  const readable = kind?.preview === "html" && text ? htmlToText(text) : text;
  return {
    ...identification,
    name,
    previewUrl:
      kind?.preview === "image"
        ? URL.createObjectURL(
            new Blob([identification.data], { type: kind.mimeType }),
          )
        : undefined,
    previewText:
      kind?.preview === "text" || kind?.preview === "html"
        ? readable?.slice(0, maxPreviewCharacters)
        : undefined,
  };
}

function getStatusMessage({ kind, decoded }: Result) {
  if (!kind) return "This file type is not one this tool knows.";
  return decoded
    ? `This is ${kind.label}. It was still packed as email text, and has been unpacked.`
    : `This is ${kind.label}.`;
}

// Attachments are private, so this tool never records local history.
export default function UnknownFileIdentifierWorkspace() {
  const [file, setFile] = useState<File>();
  const [result, setResult] = useState<Result>();
  const [imageFailed, setImageFailed] = useState(false);
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [error, setError] = useState("");
  const latestRequest = useRef(0);

  const previewUrl = result?.previewUrl;
  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );

  function reset(nextFile?: File) {
    latestRequest.current += 1;
    setFile(nextFile);
    setResult(undefined);
    setImageFailed(false);
    setError("");
    setStatus(nextFile ? "processing" : "idle");
    return latestRequest.current;
  }

  async function openFile(files: readonly File[]) {
    const nextFile = files[0];
    const request = reset(nextFile);
    if (!nextFile) return;
    try {
      const data = new Uint8Array(await nextFile.arrayBuffer());
      if (request !== latestRequest.current) return;
      setResult(createResult(nextFile.name, data));
      setStatus("success");
    } catch (cause) {
      if (request !== latestRequest.current) return;
      setError(
        cause instanceof UnknownFileError
          ? cause.message
          : "This file could not be read. Save the attachment from your email again and retry.",
      );
      setStatus("error");
    }
  }

  const kind = result?.kind;
  const isProgram = kind?.risk === "program";
  const misleading =
    result && kind ? getMisleadingExtension(result.name, kind) : undefined;
  const correctName = result && kind ? getCorrectName(result.name, kind) : "";
  const isRenamed =
    result && kind && kind.extensions.length > 0
      ? result.decoded || !hasMatchingName(result.name, kind)
      : false;

  return (
    <div>
      <FilePicker
        description="ATT00001.bin, a file without an ending, or anything that will not open."
        disabled={status === "processing"}
        expectedOutput="What the file really is, how to open it, and a copy with the right name."
        files={file ? [file] : []}
        label="Choose the file you cannot open or drop it here"
        maxSizeBytes={maxUnknownFileBytes}
        onFilesChange={openFile}
      />
      <ProcessingStatus
        message={error || (result ? getStatusMessage(result) : undefined)}
        status={status}
      />

      {result ? (
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6">
          {isProgram ? (
            <ToolNotice title="Do not open this file" tone="danger">
              {misleading
                ? `Its name ends in .${misleading}, but it is ${kind.label}. Hiding a program behind another name is a common trick.`
                : `It is ${kind.label}.`}{" "}
              {kind.advice}
            </ToolNotice>
          ) : null}
          {kind?.risk === "code" ? (
            <ToolNotice title="Check before you open" tone="warning">
              This type of file can hold programs, scripts or links to fake
              sign-in pages. Only open it if you expected it and trust the
              sender.
            </ToolNotice>
          ) : null}

          {kind && !isProgram ? (
            <section aria-labelledby="identified-title">
              <h2 className="content-title" id="identified-title">
                How to open it
              </h2>
              <p className="mt-2 text-base leading-7">{kind.advice}</p>
              {misleading ? (
                <p className="mt-2 text-base leading-7">
                  Its name ends in .{misleading}, which does not match the
                  content. That is probably why it would not open.
                </p>
              ) : null}
              <div className="mt-4">
                <ToolActions label="File actions">
                  {isRenamed ? (
                    <DownloadButton
                      analyticsKind="document"
                      data={new Blob([result.data], { type: kind.mimeType })}
                      filename={correctName}
                      label={
                        <span className="block max-w-56 truncate sm:max-w-sm">
                          Save as {correctName}
                        </span>
                      }
                      tone="primary"
                    />
                  ) : null}
                  {kind.toolSlug ? (
                    <Link
                      className={buttonClass("default", "large")}
                      href={`/tools/${kind.toolSlug}`}
                    >
                      {nextTools[kind.toolSlug]}
                    </Link>
                  ) : null}
                </ToolActions>
              </div>
              {!isRenamed && kind.extensions.length > 0 ? (
                <p className="mt-3 text-sm text-ink-muted">
                  The name is already right. If the file still does not open, it
                  may be damaged, so ask the sender for a new copy.
                </p>
              ) : null}
            </section>
          ) : null}

          {!kind ? (
            <section aria-labelledby="unidentified-title">
              <h2 className="content-title" id="unidentified-title">
                What you can try
              </h2>
              <ul className="mt-2 grid list-disc gap-1 pl-5 text-base leading-7">
                <li>
                  Save the attachment from your email again, in case it was cut
                  short.
                </li>
                <li>
                  Ask the sender which program made the file, or for a PDF copy.
                </li>
                <li>
                  If you did not expect the email, delete it without opening
                  anything.
                </li>
              </ul>
            </section>
          ) : null}

          {result.previewUrl && !imageFailed ? (
            <img
              alt="Preview of the identified file"
              className="max-h-112 w-full rounded-field bg-white object-contain p-2"
              onError={() => setImageFailed(true)}
              src={result.previewUrl}
            />
          ) : null}
          {result.previewText ? (
            <section aria-labelledby="content-preview-title">
              <h2 className="content-title" id="content-preview-title">
                What it says
              </h2>
              <p
                aria-label="Text in the file"
                className="mt-3 max-h-96 overflow-auto rounded-control bg-canvas p-4 text-base leading-7 wrap-anywhere whitespace-pre-wrap"
                role="region"
                // Keyboard users need focus to scroll long text.
                // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
                tabIndex={0}
              >
                {result.previewText}
              </p>
            </section>
          ) : null}

          <ToolActions label="Unknown file actions">
            <ClearButton onClear={() => reset()} />
          </ToolActions>
        </div>
      ) : null}
    </div>
  );
}
