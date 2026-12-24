"use client";

import { useMemo, useRef, useState } from "react";

import {
  ExtractedFiles,
  FilePicker,
  ProcessingStatus,
  ReadableText,
} from "@/components/file-tools";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { CopyButton } from "@/components/tool-shell/copy-button";
import { DownloadButton } from "@/components/tool-shell/download-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import { Select } from "@/components/ui/select";
import type { FileToolStatus } from "@/lib/file-tools/types";

import {
  createOutputName,
  createRepairedName,
  createSheetFiles,
  maxDamagedFileBytes,
  recoverDocument,
  RecoveryError,
  type RecoveredDocument,
} from "./logic";
import { createDocx, createText } from "./output";
import type { RecoveredSheet } from "./result";

const docxType =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const maxPreviewCharacters = 50_000;

interface Outcome {
  readonly filename: string;
  readonly document: RecoveredDocument;
}

function getStatusMessage({ document }: Outcome) {
  if (document.repaired) return "The file is repaired. Nothing was lost.";
  if (document.undamaged) return "The file was read completely.";
  if (document.lost.length === 0) return "The content was recovered.";
  return "Some of the content was recovered. See below what was lost.";
}

function Report({ document }: { document: RecoveredDocument }) {
  const pictures = document.images.length;
  const found = [
    ...document.found,
    ...(pictures > 0
      ? [`${pictures} ${pictures === 1 ? "picture" : "pictures"}`]
      : []),
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <section
        aria-labelledby="recovery-found-title"
        className="rounded-control bg-canvas p-4"
      >
        <h2 className="text-base font-medium" id="recovery-found-title">
          Recovered
        </h2>
        <ul className="mt-2 list-disc pl-5 text-sm leading-6 text-ink-muted">
          {found.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>
      <section
        aria-labelledby="recovery-lost-title"
        className="rounded-control bg-canvas p-4"
      >
        <h2 className="text-base font-medium" id="recovery-lost-title">
          Lost
        </h2>
        {document.lost.length > 0 ? (
          <ul className="mt-2 list-disc pl-5 text-sm leading-6 wrap-anywhere text-ink-muted">
            {document.lost.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm leading-6 text-ink-muted">
            {document.repaired || document.undamaged
              ? "Nothing."
              : "No text that this tool knows of. The layout could not be saved completely, so only the content is offered."}
          </p>
        )}
      </section>
    </div>
  );
}

function TextResult({ filename, document }: Outcome) {
  const text = useMemo(() => createText(document.blocks), [document]);
  const docx = useMemo(
    () => new Blob([createDocx(document.blocks)], { type: docxType }),
    [document],
  );
  const isLong = text.length > maxPreviewCharacters;
  return (
    <section aria-labelledby="recovery-text-title">
      <h2 className="content-title" id="recovery-text-title">
        Recovered text
      </h2>
      <ReadableText
        label="Recovered text"
        text={isLong ? `${text.slice(0, maxPreviewCharacters)}…` : text}
      />
      {isLong ? (
        <p className="mt-2 text-sm text-ink-muted">
          This is only the beginning. The downloads hold the whole text.
        </p>
      ) : null}
      <div className="mt-3">
        <ToolActions label="Recovered text actions">
          <DownloadButton
            analyticsKind="document"
            data={docx}
            filename={createOutputName(filename, "docx")}
            label="Download Word file"
            tone={document.repaired ? "default" : "primary"}
          />
          <DownloadButton
            data={text}
            filename={createOutputName(filename, "txt")}
            label="Download text"
          />
          <CopyButton value={text} />
        </ToolActions>
      </div>
      <p className="mt-3 text-sm leading-6 text-ink-muted">
        The Word file is new and plain. It has headings, lists and tables, but
        no colors, pictures or page layout.
      </p>
    </section>
  );
}

function SheetTable({ sheet }: { sheet: RecoveredSheet }) {
  const columns = Math.max(1, ...sheet.preview.map((row) => row.length));
  return (
    <>
      <div
        aria-label={`Preview of ${sheet.name}`}
        className="mt-3 max-h-96 overflow-auto rounded-control bg-canvas"
        role="region"
        // Keyboard users need focus to scroll a wide table.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
      >
        <table className="w-max min-w-full text-left text-sm">
          <tbody>
            {sheet.preview.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {Array.from({ length: columns }, (_, column) => (
                  <td
                    className="h-9 max-w-80 border-b border-line px-3 py-2 align-top wrap-anywhere"
                    key={column}
                  >
                    {row[column]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sheet.rowCount > sheet.preview.length ? (
        <p className="mt-2 text-sm text-ink-muted">
          The first {sheet.preview.length} of{" "}
          {sheet.rowCount.toLocaleString("en")} rows. The CSV file holds all of
          them.
        </p>
      ) : null}
    </>
  );
}

function SheetsResult({ filename, document }: Outcome) {
  const { sheets } = document;
  const [selected, setSelected] = useState("0");
  const files = useMemo(
    () => createSheetFiles(filename, document),
    [filename, document],
  );
  const sheet = sheets[Number(selected)] ?? sheets[0];
  return (
    <>
      <section aria-labelledby="recovery-sheets-title">
        <h2 className="content-title" id="recovery-sheets-title">
          {sheets.length === 1 ? sheet.name : "Preview"}
        </h2>
        {sheets.length > 1 ? (
          <Select
            className="mt-3 max-w-md"
            id="recovery-sheet"
            label="Sheet"
            onChange={setSelected}
            options={sheets.map(({ name }, index) => ({
              value: String(index),
              label: name,
            }))}
            value={selected}
          />
        ) : null}
        <SheetTable key={selected} sheet={sheet} />
      </section>
      <ExtractedFiles
        files={files}
        id="recovery-csv-title"
        title={
          files.length === 1 ? "Spreadsheet file (CSV)" : "One CSV per sheet"
        }
        zipFilename={createOutputName(filename, "zip")}
      />
      <p className="text-sm leading-6 text-ink-muted">
        CSV files open in Excel, Numbers and Google Sheets. They hold the
        values, without colors, charts or most formulas.
      </p>
    </>
  );
}

// Lost documents are often private, so this tool never records local history.
export default function OfficeRecoveryWorkspace() {
  const [file, setFile] = useState<File>();
  const [outcome, setOutcome] = useState<Outcome>();
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [error, setError] = useState("");
  const latestRequest = useRef(0);

  function reset(nextFile?: File) {
    latestRequest.current += 1;
    setFile(nextFile);
    setOutcome(undefined);
    setError("");
    setStatus(nextFile ? "processing" : "idle");
    return latestRequest.current;
  }

  async function openFile(files: readonly File[]) {
    const nextFile = files[0];
    const request = reset(nextFile);
    if (!nextFile) return;
    try {
      const document = await recoverDocument(
        new Uint8Array(await nextFile.arrayBuffer()),
      );
      if (request !== latestRequest.current) return;
      setOutcome({ filename: nextFile.name, document });
      setStatus("success");
    } catch (cause) {
      if (request !== latestRequest.current) return;
      setError(
        cause instanceof RecoveryError
          ? cause.message
          : "This file could not be read. Copy it to this device first, for example from the USB drive or the cloud folder, and choose it again.",
      );
      setStatus("error");
    }
  }

  const document = outcome?.document;

  return (
    <div>
      <FilePicker
        description="A .docx, .xlsx or .pptx file that Office refuses to open."
        expectedOutput="The text, tables and pictures that can still be read."
        files={file ? [file] : []}
        label="Choose a damaged file or drop it here"
        maxSizeBytes={maxDamagedFileBytes}
        onFilesChange={openFile}
      />
      <ProcessingStatus
        message={
          error ||
          (outcome
            ? getStatusMessage(outcome)
            : "Looking for everything that can still be read.")
        }
        status={status}
      />

      {outcome && document ? (
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6">
          {document.repaired ? (
            <ToolNotice title="Your file is repaired" tone="success">
              <p>
                Only the packaging of this file was damaged, and all its parts
                are unchanged. This copy keeps the layout, pictures and
                formulas. Open it and check it before you delete the original.
              </p>
              <div className="mt-3">
                <DownloadButton
                  analyticsKind="document"
                  data={
                    new Blob([document.repaired], {
                      type: "application/octet-stream",
                    })
                  }
                  filename={createRepairedName(outcome.filename, document.kind)}
                  label="Download repaired file"
                  tone="primary"
                />
              </div>
            </ToolNotice>
          ) : null}
          {document.undamaged ? (
            <ToolNotice title="This file does not look damaged">
              Everything in it can be read. If Office still refuses it, the
              reason may be somewhere else: the name may have the wrong ending,
              or Windows may block a file from the internet. Right-click the
              file, choose Properties and look for Unblock. You can also use the
              content below.
            </ToolNotice>
          ) : null}
          <Report document={document} />
          {document.blocks.length > 0 ? <TextResult {...outcome} /> : null}
          {document.sheets.length > 0 ? <SheetsResult {...outcome} /> : null}
          <ExtractedFiles
            files={document.images}
            id="recovery-images-title"
            title="Pictures"
            zipFilename={createOutputName(outcome.filename, "pictures.zip")}
          />
          <ToolActions label="Recovery actions">
            <ClearButton onClear={() => reset()} />
          </ToolActions>
        </div>
      ) : null}
    </div>
  );
}
