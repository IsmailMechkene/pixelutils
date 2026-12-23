"use client";

import { useRef, useState } from "react";

import {
  ExtractedFiles,
  FilePicker,
  ProcessingStatus,
} from "@/components/file-tools";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { CopyButton } from "@/components/tool-shell/copy-button";
import { DownloadButton } from "@/components/tool-shell/download-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import type { FileToolStatus } from "@/lib/file-tools/types";

import {
  maxWinmailBytes,
  parseWinmail,
  WinmailError,
  type WinmailMessage,
} from "./logic";

function getStatusMessage({ attachments, text }: WinmailMessage) {
  if (attachments.length === 1) return "Found 1 file inside.";
  if (attachments.length > 1) {
    return `Found ${attachments.length} files inside.`;
  }
  return text
    ? "Opened. There are no attachments inside, only message text."
    : "Opened, but there are no attachments or message text inside.";
}

// Email content is sensitive, so this tool never records local history.
export default function WinmailDatOpenerWorkspace() {
  const [file, setFile] = useState<File>();
  const [message, setMessage] = useState<WinmailMessage>();
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [error, setError] = useState("");
  const latestRequest = useRef(0);

  function clearAll() {
    latestRequest.current += 1;
    setFile(undefined);
    setMessage(undefined);
    setError("");
    setStatus("idle");
  }

  async function openFile(files: readonly File[]) {
    const nextFile = files[0];
    if (!nextFile) return clearAll();
    const request = (latestRequest.current += 1);
    setFile(nextFile);
    setMessage(undefined);
    setError("");
    setStatus("processing");
    try {
      const data = new Uint8Array(await nextFile.arrayBuffer());
      if (request !== latestRequest.current) return;
      setMessage(parseWinmail(data));
      setStatus("success");
    } catch (cause) {
      if (request !== latestRequest.current) return;
      setError(
        cause instanceof WinmailError
          ? cause.message
          : "This file could not be read. Save the attachment from your email again and retry.",
      );
      setStatus("error");
    }
  }

  return (
    <div>
      <FilePicker
        description="winmail.dat or another TNEF email file."
        disabled={status === "processing"}
        expectedOutput="The original attachments and message text."
        files={file ? [file] : []}
        label="Choose your winmail.dat file or drop it here"
        maxSizeBytes={maxWinmailBytes}
        onFilesChange={openFile}
      />
      <ProcessingStatus
        message={error || (message ? getStatusMessage(message) : undefined)}
        status={status}
      />

      {message ? (
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6">
          {message.incomplete ? (
            <ToolNotice title="Some content may be missing" tone="warning">
              Part of this file is damaged, cut short, or unsupported.
              Everything that could be read is shown below. If a file is
              missing, ask the sender to send it again.
            </ToolNotice>
          ) : null}
          <ExtractedFiles
            files={message.attachments}
            id="winmail-files-title"
            title="Files inside"
            zipFilename="winmail-attachments.zip"
          />

          {message.text || message.subject || message.sender ? (
            <section aria-labelledby="winmail-message-title">
              <h2 className="content-title" id="winmail-message-title">
                Message
              </h2>
              {message.subject || message.sender ? (
                <dl className="mt-2 grid gap-1 text-sm">
                  {message.subject ? (
                    <div>
                      <dt className="inline text-ink-muted">Subject: </dt>
                      <dd className="inline font-medium wrap-anywhere">
                        {message.subject}
                      </dd>
                    </div>
                  ) : null}
                  {message.sender ? (
                    <div>
                      <dt className="inline text-ink-muted">From: </dt>
                      <dd className="inline font-medium wrap-anywhere">
                        {message.sender}
                      </dd>
                    </div>
                  ) : null}
                </dl>
              ) : null}
              {message.text ? (
                <>
                  <p
                    aria-label="Message text"
                    className="mt-3 max-h-96 overflow-auto rounded-control bg-canvas p-4 text-base leading-7 wrap-anywhere whitespace-pre-wrap"
                    role="region"
                    // Keyboard users need focus to scroll long messages.
                    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
                    tabIndex={0}
                  >
                    {message.text}
                  </p>
                  <div className="mt-2">
                    <ToolActions label="Message actions">
                      <CopyButton value={message.text} />
                      <DownloadButton
                        data={message.text}
                        filename="message.txt"
                        label="Download text"
                      />
                      {message.rtf ? (
                        <DownloadButton
                          analyticsKind="document"
                          data={
                            new Blob([message.rtf], { type: "application/rtf" })
                          }
                          filename="message.rtf"
                          label="Download with formatting (RTF)"
                        />
                      ) : null}
                    </ToolActions>
                  </div>
                </>
              ) : null}
            </section>
          ) : null}

          <ToolActions label="Winmail.dat actions">
            <ClearButton onClear={clearAll} />
          </ToolActions>
        </div>
      ) : null}
    </div>
  );
}
