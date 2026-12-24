"use client";

import { useEffect, useRef, useState } from "react";

import { useToolAnalytics } from "@/components/analytics/tool-analytics-boundary";
import { ReadableText } from "@/components/file-tools";
import { ActionButton } from "@/components/tool-shell/action-button";
import { CopyButton } from "@/components/tool-shell/copy-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import { downloadBlob } from "@/lib/file-tools/download";
import { formatFileSize } from "@/lib/file-tools/format";

import type { OlmArchive } from "./archive";
import {
  createEmlFile,
  createMailName,
  getAttachments,
  readAttachment,
  type AttachmentEntry,
} from "./export";
import type { MailAddress, OlmMessage } from "./message";
import { formatTime } from "./message-list";

const formatPeople = (people: readonly MailAddress[]) =>
  people
    .map(({ name, address }) =>
      name && address ? `${name} (${address})` : name || address,
    )
    .join(", ");

interface MessageViewProps {
  archive: OlmArchive;
  message: OlmMessage;
  onBack: () => void;
}

export function MessageView({ archive, message, onBack }: MessageViewProps) {
  const analytics = useToolAnalytics();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [notice, setNotice] = useState("");
  const [isBusy, setIsBusy] = useState(false);
  const attachments = getAttachments(archive, message);

  // The list is replaced by the email, so the focus has to move along.
  useEffect(() => headingRef.current?.focus(), [message]);

  async function save(work: () => Promise<string>) {
    setNotice("");
    setIsBusy(true);
    try {
      setNotice(await work());
      analytics?.download("document");
    } catch {
      setNotice(
        "This could not be saved. The browser may be out of memory. Close other tabs and try again.",
      );
    }
    setIsBusy(false);
  }

  const saveAttachment = (attachment: AttachmentEntry) =>
    save(async () => {
      const file = await readAttachment(archive, attachment);
      if (!file) {
        return `${attachment.name} is damaged in this archive and cannot be saved.`;
      }
      downloadBlob(new Blob([file.data], { type: file.mimeType }), file.name);
      return `${attachment.name} was saved.`;
    });

  const saveEmail = () =>
    save(async () => {
      const { blob, missingFiles } = await createEmlFile(archive, message);
      downloadBlob(blob, createMailName(message.subject, "eml"));
      return missingFiles > 0
        ? `The email was saved without ${missingFiles} attachments that are missing or damaged in this archive.`
        : "The email was saved.";
    });

  const details = [
    ["From", formatPeople(message.from)],
    ["To", formatPeople(message.to)],
    ["Cc", formatPeople(message.cc)],
    ["Bcc", formatPeople(message.bcc)],
    ["Date", formatTime(message.date)],
  ].filter(([, value]) => value);

  return (
    <section aria-labelledby="olm-message-title">
      <ActionButton icon="chevron-left" onClick={onBack}>
        Back to the list
      </ActionButton>
      <h2
        className="content-title mt-4 wrap-anywhere outline-none"
        id="olm-message-title"
        ref={headingRef}
        tabIndex={-1}
      >
        {message.subject || "No subject"}
      </h2>
      <dl className="mt-2 grid gap-1 text-sm leading-6">
        {details.map(([label, value]) => (
          <div className="flex gap-2" key={label}>
            <dt className="w-12 shrink-0 text-ink-muted">{label}</dt>
            <dd className="max-h-24 min-w-0 overflow-y-auto wrap-anywhere">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {message.text ? (
        <ReadableText label="Message text" text={message.text} />
      ) : (
        <p className="mt-3 text-sm text-ink-muted">This email has no text.</p>
      )}
      <div className="mt-3">
        <ToolActions label="Email actions">
          <ActionButton
            disabled={isBusy}
            icon="download"
            onClick={saveEmail}
            tone="primary"
          >
            Save email (.eml)
          </ActionButton>
          <CopyButton label="Copy text" value={message.text} />
        </ToolActions>
      </div>
      {attachments.length > 0 ? (
        <section aria-labelledby="olm-attachments-title" className="mt-6">
          <h3 className="text-base font-medium" id="olm-attachments-title">
            Attachments
          </h3>
          {attachments.some(({ risky }) => risky) ? (
            <div className="mt-3">
              <ToolNotice title="Check before you open" tone="warning">
                At least one file can run programs or scripts. Only open it if
                you expected it and trust the sender.
              </ToolNotice>
            </div>
          ) : null}
          <ul className="mt-3 grid gap-2">
            {attachments.map((attachment) => (
              <li
                className="flex flex-wrap items-center justify-between gap-3 rounded-control bg-canvas p-3 pl-4"
                key={attachment.name}
              >
                <div className="min-w-0">
                  <p className="text-base font-medium wrap-anywhere">
                    {attachment.name}
                  </p>
                  <p className="mt-0.5 text-sm text-ink-muted">
                    {attachment.entry
                      ? formatFileSize(
                          attachment.entry.size ||
                            attachment.entry.compressedSize,
                        )
                      : "Missing in this archive"}
                    {attachment.risky ? " · Can run programs" : ""}
                  </p>
                </div>
                {attachment.entry ? (
                  <ActionButton
                    disabled={isBusy}
                    icon="download"
                    onClick={() => saveAttachment(attachment)}
                  >
                    Download<span className="sr-only"> {attachment.name}</span>
                  </ActionButton>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <p className="mt-3 text-sm wrap-anywhere text-ink-muted" role="status">
        {notice}
      </p>
    </section>
  );
}
