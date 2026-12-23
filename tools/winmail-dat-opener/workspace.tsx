"use client";

import { useRef, useState } from "react";

import { FilePicker, ProcessingStatus } from "@/components/file-tools";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { CopyButton } from "@/components/tool-shell/copy-button";
import { DownloadButton } from "@/components/tool-shell/download-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import { formatFileSize } from "@/lib/file-tools/format";
import type { FileToolStatus } from "@/lib/file-tools/types";
import { createStoredZip } from "@/lib/file-tools/zip";

import {
  maxWinmailBytes,
  parseWinmail,
  WinmailError,
  type WinmailMessage,
} from "./logic";

interface OpenedMessage {
  readonly message: WinmailMessage;
  readonly zip?: Blob;
}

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
  const [opened, setOpened] = useState<OpenedMessage>();
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [error, setError] = useState("");
  const latestRequest = useRef(0);

  function clearAll() {
    latestRequest.current += 1;
    setFile(undefined);
    setOpened(undefined);
    setError("");
    setStatus("idle");
  }

  async function openFile(files: readonly File[]) {
    const nextFile = files[0];
    if (!nextFile) return clearAll();
    const request = (latestRequest.current += 1);
    setFile(nextFile);
    setOpened(undefined);
    setError("");
    setStatus("processing");
    try {
      const data = new Uint8Array(await nextFile.arrayBuffer());
      if (request !== latestRequest.current) return;
      const message = parseWinmail(data);
      setOpened({
        message,
        zip:
          message.attachments.length > 1
            ? new Blob([createStoredZip(message.attachments)], {
                type: "application/zip",
              })
            : undefined,
      });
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

  const message = opened?.message;
  const hasRiskyFile = message?.attachments.some((item) => item.risky);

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
          {hasRiskyFile ? (
            <ToolNotice title="Check before you open" tone="warning">
              At least one file can run programs or scripts. Only open it if you
              expected it and trust the sender.
            </ToolNotice>
          ) : null}

          {message.attachments.length ? (
            <section aria-labelledby="winmail-files-title">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2
                  className="text-base font-bold text-ink"
                  id="winmail-files-title"
                >
                  Files inside
                </h2>
                {opened.zip ? (
                  <DownloadButton
                    analyticsKind="document"
                    data={opened.zip}
                    filename="winmail-attachments.zip"
                    label="Download all (ZIP)"
                    mimeType="application/zip"
                    tone="primary"
                  />
                ) : null}
              </div>
              <ul className="mt-3 grid gap-2">
                {message.attachments.map((item) => (
                  <li
                    className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-panel px-3.5 py-2.5"
                    key={item.name}
                  >
                    <div className="min-w-0">
                      <p className="break-words text-sm font-semibold text-ink [overflow-wrap:anywhere]">
                        {item.name}
                      </p>
                      <p className="mt-0.5 text-xs text-ink-subtle">
                        {formatFileSize(item.data.length)}
                        {item.risky ? " · Can run programs" : ""}
                      </p>
                    </div>
                    <DownloadButton
                      analyticsKind="document"
                      data={new Blob([item.data], { type: item.mimeType })}
                      filename={item.name}
                      label={
                        <>
                          Download<span className="sr-only"> {item.name}</span>
                        </>
                      }
                      tone={
                        message.attachments.length === 1 ? "primary" : "default"
                      }
                    />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {message.text || message.subject || message.sender ? (
            <section aria-labelledby="winmail-message-title">
              <h2
                className="text-base font-bold text-ink"
                id="winmail-message-title"
              >
                Message
              </h2>
              {message.subject || message.sender ? (
                <dl className="mt-2 grid gap-1 text-sm">
                  {message.subject ? (
                    <div>
                      <dt className="inline text-ink-subtle">Subject: </dt>
                      <dd className="inline break-words font-semibold text-ink">
                        {message.subject}
                      </dd>
                    </div>
                  ) : null}
                  {message.sender ? (
                    <div>
                      <dt className="inline text-ink-subtle">From: </dt>
                      <dd className="inline break-words font-semibold text-ink">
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
                    className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-control border border-line bg-canvas p-3.5 text-sm leading-6 text-ink"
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
