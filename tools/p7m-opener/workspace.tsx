"use client";

import { useRef, useState } from "react";

import {
  ExtractedFiles,
  FilePicker,
  ProcessingStatus,
  ReadableText,
} from "@/components/file-tools";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { CopyButton } from "@/components/tool-shell/copy-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import type { ExtractedFile } from "@/lib/file-tools/attachments";
import { htmlToText } from "@/lib/file-tools/text";
import type { FileToolStatus } from "@/lib/file-tools/types";

import type { Signer } from "./cms";
import {
  createAttachments,
  createDocument,
  isEmailContent,
  maxSignedFileBytes,
  openSignature,
  SignedFileError,
} from "./logic";

interface SignedEmail {
  readonly subject: string;
  readonly sender: string;
  readonly text: string;
}

interface OpenedFile {
  readonly files: readonly ExtractedFile[];
  readonly signers: readonly Signer[];
  readonly email?: SignedEmail;
  /** What the document is, with its article. */
  readonly label?: string;
  readonly misleadingExtension?: string;
  readonly signatureOnly: boolean;
}

async function openSignedFile(file: File): Promise<OpenedFile> {
  const { content, signers } = openSignature(
    new Uint8Array(await file.arrayBuffer()),
  );
  if (!content) return { files: [], signers, signatureOnly: true };

  if (isEmailContent(content)) {
    // Only signed emails need the mail parser.
    const { default: PostalMime } = await import("postal-mime");
    const email = await PostalMime.parse(content);
    return {
      files: createAttachments(email.attachments),
      signers,
      signatureOnly: false,
      email: {
        subject: email.subject ?? "",
        sender: [email.from?.name, email.from?.address]
          .filter(Boolean)
          .join(" · "),
        text: (email.text ?? htmlToText(email.html ?? "")).trim(),
      },
    };
  }
  const document = createDocument(file.name, content);
  return {
    files: [document],
    signers,
    signatureOnly: false,
    label: document.label,
    misleadingExtension: document.misleadingExtension,
  };
}

function getStatusMessage({ files, email, label, signatureOnly }: OpenedFile) {
  if (signatureOnly) return "This file holds only a signature.";
  if (!email) {
    return label
      ? `Opened. Inside is ${label}.`
      : "Opened. The document is below.";
  }
  if (files.length === 0) return "Opened a signed email without attachments.";
  return `Opened a signed email with ${files.length} ${
    files.length === 1 ? "attachment" : "attachments"
  }.`;
}

function formatTime(date: Date) {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "long",
    timeStyle: "short",
  }).format(date);
}

function SignerList({ signers }: { signers: readonly Signer[] }) {
  if (signers.length === 0) return null;
  return (
    <section aria-labelledby="p7m-signers-title">
      <h2 className="content-title" id="p7m-signers-title">
        Signed by
      </h2>
      <ul className="mt-3 grid gap-2">
        {signers.map((signer, index) => (
          <li className="rounded-control bg-canvas p-3 pl-4" key={index}>
            <p className="text-base font-medium wrap-anywhere">
              {signer.name || "Name not given"}
            </p>
            <p className="mt-0.5 text-sm wrap-anywhere text-ink-muted">
              {[
                signer.organization,
                signer.signedAt && formatTime(signer.signedAt),
                signer.issuer && `Certificate from ${signer.issuer}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm leading-6 text-ink-muted">
        These details are read from the file. This tool does not check that the
        signature is genuine or still valid. If that matters, use an official
        verification service.
      </p>
    </section>
  );
}

// Signed documents are sensitive, so this tool never records local history.
export default function P7mOpenerWorkspace() {
  const [file, setFile] = useState<File>();
  const [opened, setOpened] = useState<OpenedFile>();
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [error, setError] = useState("");
  const latestRequest = useRef(0);

  function reset(nextFile?: File) {
    latestRequest.current += 1;
    setFile(nextFile);
    setOpened(undefined);
    setError("");
    setStatus(nextFile ? "processing" : "idle");
    return latestRequest.current;
  }

  async function openFile(files: readonly File[]) {
    const nextFile = files[0];
    const request = reset(nextFile);
    if (!nextFile) return;
    try {
      const next = await openSignedFile(nextFile);
      if (request !== latestRequest.current) return;
      setOpened(next);
      setStatus("success");
    } catch (cause) {
      if (request !== latestRequest.current) return;
      setError(
        cause instanceof SignedFileError
          ? cause.message
          : "This file could not be read. Save it to your device again and retry.",
      );
      setStatus("error");
    }
  }

  const email = opened?.email;

  return (
    <div>
      <FilePicker
        description="A .p7m or .p7s file, such as contract.pdf.p7m or smime.p7m."
        disabled={status === "processing"}
        expectedOutput="The original document or email, and the names of the signers."
        files={file ? [file] : []}
        label="Choose a signed file or drop it here"
        maxSizeBytes={maxSignedFileBytes}
        onFilesChange={openFile}
      />
      <ProcessingStatus
        message={error || (opened ? getStatusMessage(opened) : undefined)}
        status={status}
      />

      {opened ? (
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6">
          {opened.signatureOnly ? (
            <ToolNotice title="The document is a separate file">
              This signature was sent next to the document it belongs to. Look
              in the same email or folder for a file with the same name but
              without the .p7s or .p7m ending, and open that one.
            </ToolNotice>
          ) : null}
          {opened.misleadingExtension ? (
            <ToolNotice title="The name does not match" tone="warning">
              The name ends in .{opened.misleadingExtension}, but inside is{" "}
              {opened.label}. The copy below has the right name.
            </ToolNotice>
          ) : null}
          <ExtractedFiles
            files={opened.files}
            id="p7m-files-title"
            title={email ? "Attachments" : "Document"}
            zipFilename="signed-email-attachments.zip"
          />
          {email ? (
            <section aria-labelledby="p7m-message-title">
              <h2
                className="content-title wrap-anywhere"
                id="p7m-message-title"
              >
                {email.subject || "Message"}
              </h2>
              {email.sender ? (
                <p className="mt-1 text-sm wrap-anywhere text-ink-muted">
                  From: {email.sender}
                </p>
              ) : null}
              {email.text ? (
                <>
                  <ReadableText label="Message text" text={email.text} />
                  <div className="mt-2">
                    <ToolActions label="Message actions">
                      <CopyButton value={email.text} />
                    </ToolActions>
                  </div>
                </>
              ) : null}
            </section>
          ) : null}
          <SignerList signers={opened.signers} />
          <ToolActions label="Signed file actions">
            <ClearButton onClear={() => reset()} />
          </ToolActions>
        </div>
      ) : null}
    </div>
  );
}
