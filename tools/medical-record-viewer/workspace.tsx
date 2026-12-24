"use client";

import { useMemo, useRef, useState } from "react";

import { FilePicker, ProcessingStatus } from "@/components/file-tools";
import { ActionButton } from "@/components/tool-shell/action-button";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { CopyButton } from "@/components/tool-shell/copy-button";
import { DownloadButton } from "@/components/tool-shell/download-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import { Select } from "@/components/ui/select";
import type { FileToolStatus } from "@/lib/file-tools/types";

import {
  getResults,
  RecordError,
  recordToText,
  resultsToCsv,
  type MedicalRecord,
} from "./logic";
import { openRecords, type OpenedRecords } from "./reader";
import { SectionView } from "./record-view";

const recordId = "medical-record-page";
const allSections = "all";
const maxFileBytes = 1024 * 1024 * 1024;

/** Leaves only the record on paper, in black, whatever the theme is. */
const printRules = `@media print {
  body *:not(:has(#${recordId})):not(#${recordId}):not(#${recordId} *) { display: none !important; }
  #${recordId}, #${recordId} * { color: black !important; background: transparent !important; }
  #${recordId} tr { break-inside: avoid; }
}`;

function RecordView({ record }: { record: MedicalRecord }) {
  const [shown, setShown] = useState(allSections);
  const { file, sections } = record;
  const { text, csv } = useMemo(
    () => ({
      text: recordToText(record),
      csv: getResults(record).length > 0 ? resultsToCsv(record) : "",
    }),
    [record],
  );
  const chosen =
    shown === allSections ? sections : sections.slice(+shown, +shown + 1);

  return (
    <>
      {sections.length > 1 ? (
        <Select
          id="medical-record-section"
          label="Section"
          onChange={setShown}
          options={[
            { value: allSections, label: `All ${sections.length} sections` },
            ...sections.map(({ title }, index) => ({
              value: String(index),
              label: title,
            })),
          ]}
          value={shown}
        />
      ) : null}
      <ToolActions label="Record actions">
        <ActionButton onClick={() => window.print()} tone="primary">
          Print or save as PDF
        </ActionButton>
        <DownloadButton
          data={text}
          filename="health-record.txt"
          label="Download text"
        />
        {csv ? (
          <DownloadButton
            data={csv}
            filename="health-record-results.csv"
            label="Download results (CSV)"
            mimeType="text/csv;charset=utf-8"
          />
        ) : null}
        <CopyButton value={text} />
      </ToolActions>
      {file ? (
        <ToolNotice title="The record is a separate document">
          <p>
            This XML file is only a cover around a {file.name.split(".").pop()}{" "}
            document. Download it to read the content.
          </p>
          <div className="mt-3">
            <DownloadButton
              analyticsKind="document"
              data={new Blob([file.data], { type: file.mimeType })}
              filename={file.name}
              label="Download the document"
              tone="primary"
            />
          </div>
        </ToolNotice>
      ) : null}
      <style>{printRules}</style>
      <article className="grid grid-cols-[minmax(0,1fr)] gap-6" id={recordId}>
        <header>
          <h2 className="content-title wrap-anywhere">{record.title}</h2>
          <dl className="mt-3 grid gap-x-6 gap-y-2 rounded-control bg-canvas p-4 sm:grid-cols-2">
            {record.facts.map(({ label, value }) => (
              <div key={label}>
                <dt className="text-sm text-ink-muted">{label}</dt>
                <dd className="text-base wrap-anywhere">{value}</dd>
              </div>
            ))}
          </dl>
        </header>
        {chosen.map((section, index) => (
          <SectionView key={`${shown}-${index}`} section={section} />
        ))}
      </article>
    </>
  );
}

// Health records are as private as it gets: no history, no names in messages.
export default function MedicalRecordViewerWorkspace() {
  const [files, setFiles] = useState<readonly File[]>([]);
  const [opened, setOpened] = useState<OpenedRecords>();
  const [chosen, setChosen] = useState(0);
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState<number>();
  const latestRequest = useRef(0);

  function reset(nextFiles: readonly File[] = []) {
    latestRequest.current += 1;
    setFiles(nextFiles);
    setOpened(undefined);
    setChosen(0);
    setMessage("");
    setProgress(undefined);
    setStatus(nextFiles.length > 0 ? "processing" : "idle");
    return latestRequest.current;
  }

  async function openFiles(nextFiles: readonly File[]) {
    const request = reset(nextFiles);
    if (nextFiles.length === 0) return;
    const isCancelled = () => request !== latestRequest.current;
    try {
      const next = await openRecords(
        nextFiles,
        (done, total) => {
          if (isCancelled() || total < 2) return;
          setMessage(`Opening record ${done + 1} of ${total}`);
          setProgress((done / total) * 100);
        },
        isCancelled,
      );
      if (isCancelled()) return;
      const count = next.records.length;
      setOpened(next);
      setMessage(
        `${count === 1 ? "Opened 1 record." : `Opened ${count} records, newest first.`}${
          next.skipped === 1
            ? " Skipped 1 file that is not a record or could not be read."
            : next.skipped > 1
              ? ` Skipped ${next.skipped} files that are not records or could not be read.`
              : ""
        }`,
      );
      setStatus("success");
    } catch (cause) {
      if (isCancelled()) return;
      setMessage(
        cause instanceof RecordError
          ? cause.message
          : "This file could not be read. Save it to your device again and retry.",
      );
      setStatus("error");
    }
  }

  const current = opened?.records[chosen];

  return (
    <div>
      <FilePicker
        description="The XML file or the whole ZIP from your patient portal. You can choose several."
        disabled={status === "processing"}
        expectedOutput="A readable page that you can print."
        files={files}
        label="Choose a health record or drop it here"
        maxSizeBytes={maxFileBytes}
        multiple
        onFilesChange={openFiles}
      />
      <ProcessingStatus
        message={message || undefined}
        progress={progress}
        status={status}
      />

      {opened && current ? (
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6">
          <ToolNotice title="This page only shows what the file says">
            It does not check or explain anything. If a value or a word worries
            you, or something looks wrong or missing, ask the clinic that wrote
            the record.
          </ToolNotice>
          {opened.records.length > 1 ? (
            <Select
              id="medical-record-choice"
              label="Record"
              onChange={(value) => setChosen(Number(value))}
              options={opened.records.map(({ filename, record }, index) => ({
                value: String(index),
                label:
                  [record.date, record.title].filter(Boolean).join(", ") ||
                  filename,
                description: [record.patientName, filename]
                  .filter(Boolean)
                  .join(", "),
              }))}
              value={String(chosen)}
            />
          ) : null}
          <RecordView key={chosen} record={current.record} />
          <ToolActions label="Page actions">
            <ClearButton onClear={() => reset()} />
          </ToolActions>
        </div>
      ) : null}
    </div>
  );
}
