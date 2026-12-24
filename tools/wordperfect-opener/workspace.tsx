"use client";

import { useMemo, useRef, useState } from "react";

import { FilePicker, ProcessingStatus } from "@/components/file-tools";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { CopyButton } from "@/components/tool-shell/copy-button";
import { DownloadButton } from "@/components/tool-shell/download-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import type { FileToolStatus } from "@/lib/file-tools/types";

import { documentToText, type WordPerfectDocument } from "./document";
import { BlockList, DocumentPreview, getPreview } from "./document-preview";
import { createDocx, hasMorePageTexts } from "./docx";
import {
  createOutputName,
  maxWordPerfectBytes,
  openWordPerfect,
  WordPerfectError,
} from "./logic";

const docxType =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

interface OpenedDocument {
  readonly name: string;
  readonly content: WordPerfectDocument;
  readonly text: string;
  readonly docx: Blob;
}

function OpenedNotices({ content, text }: OpenedDocument) {
  const { damaged, pictures, version } = content;
  return (
    <>
      {damaged ? (
        <ToolNotice title="Parts of this file are damaged" tone="warning">
          The tool skipped the parts that it could not read. Compare the text
          with a printed copy if you have one, because some words may be
          missing.
        </ToolNotice>
      ) : null}
      {pictures > 0 ? (
        <ToolNotice title="Pictures are not included">
          This document contains{" "}
          {pictures === 1 ? "a picture" : `${pictures} pictures`} or drawings.
          This tool reads only the text. LibreOffice can show many WordPerfect
          pictures.
        </ToolNotice>
      ) : null}
      {version.startsWith("WordPerfect 5") && /[\u0590-\u06ff]/.test(text) ? (
        <ToolNotice title="Check the numbers" tone="warning">
          In some Arabic and Hebrew documents of this age, the digits of a
          number are stored from right to left. Compare numbers and dates with
          another copy.
        </ToolNotice>
      ) : null}
    </>
  );
}

function OtherParts({ content }: { content: WordPerfectDocument }) {
  const { notes, pageTexts, comments } = content;
  return (
    <>
      {pageTexts.length > 0 ? (
        <section aria-labelledby="wordperfect-pages-title">
          <h2 className="content-title" id="wordperfect-pages-title">
            Headers and footers
          </h2>
          <ul className="mt-3 grid gap-2">
            {pageTexts.slice(0, 50).map((item, index) => (
              <li className="rounded-control bg-canvas p-3 pl-4" key={index}>
                <p className="text-sm text-ink-muted">
                  {item.kind === "header" ? "Header" : "Footer"}
                </p>
                <BlockList blocks={item.blocks} />
              </li>
            ))}
          </ul>
          {hasMorePageTexts(content) ? (
            <p className="mt-3 text-sm leading-6 text-ink-muted">
              # stands for the page number. The Word file gets the first header
              and the first footer. The text file has all of them.
            </p>
          ) : null}
        </section>
      ) : null}
      {notes.length > 0 ? (
        <section aria-labelledby="wordperfect-notes-title">
          <h2 className="content-title" id="wordperfect-notes-title">
            Notes
          </h2>
          <ol className="mt-3 grid gap-2">
            {notes.slice(0, 500).map((note, index) => (
              <li
                className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 rounded-control bg-canvas p-3 pl-4"
                key={index}
              >
                <span className="text-ink-muted">[{index + 1}]</span>
                <div>
                  <BlockList blocks={note.blocks} />
                </div>
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      {comments.length > 0 ? (
        <section aria-labelledby="wordperfect-comments-title">
          <h2 className="content-title" id="wordperfect-comments-title">
            Comments
          </h2>
          <ul className="mt-3 grid gap-2">
            {comments.slice(0, 200).map((comment, index) => (
              <li
                className="rounded-control bg-canvas p-3 pl-4 whitespace-pre-wrap wrap-anywhere"
                key={index}
              >
                {comment}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm leading-6 text-ink-muted">
            Comments are in the text file, but not in the Word file.
          </p>
        </section>
      ) : null}
    </>
  );
}

// Old letters and contracts are private, so this tool keeps no history.
export default function WordPerfectOpenerWorkspace() {
  const [file, setFile] = useState<File>();
  const [opened, setOpened] = useState<OpenedDocument>();
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [error, setError] = useState("");
  const latestRequest = useRef(0);
  const preview = useMemo(
    () => (opened ? getPreview(opened.content.blocks) : undefined),
    [opened],
  );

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
      const data = new Uint8Array(await nextFile.arrayBuffer());
      // Lets the page show that work has started.
      await new Promise((resolve) => setTimeout(resolve));
      if (request !== latestRequest.current) return;
      const content = openWordPerfect(data);
      setOpened({
        name: nextFile.name,
        content,
        text: documentToText(content),
        docx: new Blob([createDocx(content) as BlobPart], { type: docxType }),
      });
      setStatus("success");
    } catch (cause) {
      if (request !== latestRequest.current) return;
      setError(
        cause instanceof WordPerfectError
          ? cause.message
          : "This file could not be read. Save it to your device again and retry.",
      );
      setStatus("error");
    }
  }

  return (
    <div>
      <FilePicker
        description="A .wpd, .wp, .wp5 or .wp6 file. Files without an ending and old .doc files from WordPerfect work too."
        disabled={status === "processing"}
        expectedOutput="The text on this page, and a copy for Word."
        files={file ? [file] : []}
        label="Choose a WordPerfect file or drop it here"
        maxSizeBytes={maxWordPerfectBytes}
        onFilesChange={openFile}
      />
      <ProcessingStatus
        message={
          error ||
          (opened
            ? opened.content.version === "Plain text"
              ? "Opened. This file is plain text without WordPerfect formatting."
              : `Opened. The document was saved in ${opened.content.version}.`
            : undefined)
        }
        status={status}
      />

      {opened && preview ? (
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6">
          <OpenedNotices {...opened} />
          <section aria-labelledby="wordperfect-text-title">
            <h2 className="content-title" id="wordperfect-text-title">
              Document
            </h2>
            <div className="mt-3">
              <ToolActions label="Document actions">
                <DownloadButton
                  analyticsKind="document"
                  data={opened.docx}
                  filename={createOutputName(opened.name, "docx")}
                  label="Download for Word"
                  mimeType={docxType}
                  tone="primary"
                />
                <DownloadButton
                  data={opened.text}
                  filename={createOutputName(opened.name, "txt")}
                  label="Download text"
                />
                <CopyButton value={opened.text} />
                <ClearButton onClear={() => reset()} />
              </ToolActions>
            </div>
            <DocumentPreview blocks={preview.blocks} />
            {preview.shortened ? (
              <p className="mt-3 text-sm leading-6 text-ink-muted">
                This is the beginning of a long document. The downloads contain
                all of it.
              </p>
            ) : null}
          </section>
          <OtherParts content={opened.content} />
        </div>
      ) : null}
    </div>
  );
}
