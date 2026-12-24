"use client";

import { useRef, useState } from "react";

import { useToolAnalytics } from "@/components/analytics/tool-analytics-boundary";
import { FilePicker, ProcessingStatus } from "@/components/file-tools";
import { ActionButton } from "@/components/tool-shell/action-button";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import { Checkbox, SegmentedControl } from "@/components/ui/fields";
import { Select } from "@/components/ui/select";
import { Tabs } from "@/components/ui/tabs";
import { sanitizeFilename } from "@/lib/file-tools/attachments";
import { downloadBlob } from "@/lib/file-tools/download";
import type { FileToolStatus } from "@/lib/file-tools/types";
import type { CsvSeparator } from "@/tools/access-database-opener/csv";
import {
  DataTable,
  SeparatorField,
} from "@/tools/access-database-opener/data-table";

import {
  createCodebookCsv,
  createDataCsv,
  describeMissing,
  describeType,
  describeValueLabels,
  formatCell,
  maxSpssBytes,
  readFirstCases,
  readSpssFile,
  SpssFileError,
  type ExportOptions,
  type SpssFile,
  type SpssValue,
} from "./logic";

const previewCases = 50;
const previewVariables = 200;

const encodings = [
  { value: "windows-1252", label: "Western European" },
  { value: "utf-8", label: "Unicode (UTF-8)" },
  { value: "windows-1250", label: "Central European" },
  { value: "windows-1251", label: "Cyrillic" },
  { value: "windows-1253", label: "Greek" },
  { value: "windows-1254", label: "Turkish" },
  { value: "windows-1255", label: "Hebrew" },
  { value: "windows-1256", label: "Arabic" },
  { value: "windows-1257", label: "Baltic" },
  { value: "shift_jis", label: "Japanese" },
  { value: "euc-kr", label: "Korean" },
  { value: "gb18030", label: "Chinese (simplified)" },
  { value: "big5", label: "Chinese (traditional)" },
] as const;

/** Thrown to end long work that belongs to a file no longer on screen. */
class Superseded extends Error {}

interface OpenedData {
  readonly data: SpssFile;
  readonly rows: readonly (readonly SpssValue[])[];
  readonly failed: boolean;
}

function formatCount(count: number, noun: string) {
  return `${count.toLocaleString("en")} ${noun}${count === 1 ? "" : "s"}`;
}

async function openData(
  bytes: Uint8Array<ArrayBuffer>,
  encoding?: string,
): Promise<OpenedData> {
  const data = readSpssFile(bytes, encoding);
  return { data, ...(await readFirstCases(data, previewCases)) };
}

// Survey answers are personal data, so nothing is kept in local history.
export default function SpssSavToCsvWorkspace() {
  const analytics = useToolAnalytics();
  const [file, setFile] = useState<File>();
  const [opened, setOpened] = useState<OpenedData>();
  const [values, setValues] = useState<ExportOptions["values"]>("labels");
  const [blankMissing, setBlankMissing] = useState(false);
  const [separator, setSeparator] = useState<CsvSeparator>(",");
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState<number>();
  const latestRequest = useRef(0);

  const data = opened?.data;
  const busy = status === "processing";
  const options: ExportOptions = { values, blankMissing, separator };
  const baseName =
    sanitizeFilename((file?.name ?? "").replace(/\.[^.]*$/, "")) || "data";

  function reset(nextFile?: File) {
    latestRequest.current += 1;
    setFile(nextFile);
    setOpened(undefined);
    setStatus(nextFile ? "processing" : "idle");
    setMessage(nextFile ? "Reading the file." : "");
    setProgress(undefined);
    return latestRequest.current;
  }

  async function chooseFile(files: readonly File[]) {
    const nextFile = files[0];
    const request = reset(nextFile);
    if (!nextFile) return;
    try {
      const next = await openData(new Uint8Array(await nextFile.arrayBuffer()));
      if (request !== latestRequest.current) return;
      setOpened(next);
      const { variables, caseCount } = next.data;
      setStatus("success");
      setMessage(
        `Opened. The file has ${formatCount(variables.length, "variable")}${
          caseCount === undefined
            ? ""
            : ` and ${formatCount(caseCount, "case")}`
        }.`,
      );
    } catch (cause) {
      if (request !== latestRequest.current) return;
      setStatus("error");
      setMessage(
        cause instanceof SpssFileError
          ? cause.message
          : "This file could not be read. It may be too large for this device. Try a computer, or save the file to your device again and retry.",
      );
    }
  }

  async function changeEncoding(encoding: string) {
    if (!data) return;
    const request = latestRequest.current;
    const next = await openData(data.bytes, encoding);
    if (request === latestRequest.current) setOpened(next);
  }

  function save(content: BlobPart[], filename: string) {
    downloadBlob(
      new Blob(content, { type: "text/csv;charset=utf-8" }),
      filename,
    );
    analytics?.download("document");
  }

  async function downloadData() {
    if (!data) return;
    latestRequest.current += 1;
    const request = latestRequest.current;
    const name = `${baseName}.csv`;
    setStatus("processing");
    setMessage(`Creating ${name}.`);
    try {
      const csv = await createDataCsv(data, options, (percent) => {
        if (request !== latestRequest.current) throw new Superseded();
        setProgress(percent);
      });
      if (request !== latestRequest.current) return;
      if (csv.rowCount === 0) {
        setStatus("error");
        setMessage(
          "No cases could be read. The file holds only variables, or its data is damaged.",
        );
      } else {
        save(csv.parts, name);
        setStatus("success");
        setMessage(
          `Saved ${name} with ${formatCount(csv.rowCount, "case")}.${
            csv.incomplete
              ? " The file is damaged or incomplete, so the last cases are missing."
              : ""
          }`,
        );
      }
    } catch {
      if (request !== latestRequest.current) return;
      setStatus("error");
      setMessage(
        "The CSV could not be created. The file may be too large for this device. Try again on a computer.",
      );
    }
    setProgress(undefined);
  }

  function downloadCodebook() {
    if (!data) return;
    const name = `${baseName}-codebook.csv`;
    save([createCodebookCsv(data, separator)], name);
    setStatus("success");
    setMessage(`Saved ${name}.`);
  }

  return (
    <div>
      <FilePicker
        description="A .sav or .zsav file from SPSS, PSPP or a survey tool."
        disabled={busy}
        expectedOutput="The data as a CSV file, and a codebook with all labels."
        files={file ? [file] : []}
        label="Choose an SPSS file or drop it here"
        maxSizeBytes={maxSpssBytes}
        onFilesChange={chooseFile}
      />
      <ProcessingStatus
        message={message || undefined}
        progress={progress}
        status={status}
      />

      {opened && data ? (
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6">
          {opened.failed ? (
            <ToolNotice title="The data is damaged" tone="warning">
              Only part of the cases can be read. The list of variables is
              complete. Ask for a fresh copy of the file if you can.
            </ToolNotice>
          ) : null}
          {data.fileLabel ? (
            <p className="text-base wrap-anywhere">{data.fileLabel}</p>
          ) : null}

          <Tabs
            label="Preview"
            tabs={[
              {
                label: "Data",
                content: (
                  <>
                    <DataTable
                      columns={data.variables.map((variable) => ({
                        name: variable.name,
                        detail: describeType(variable),
                        numeric:
                          variable.width === 0 &&
                          (values === "codes" ||
                            variable.valueLabels.size === 0),
                      }))}
                      label="First cases of the data"
                      rows={opened.rows.map((row) =>
                        row.map((value, index) =>
                          formatCell(value, data.variables[index], options),
                        ),
                      )}
                    />
                    <p className="mt-2 text-sm text-ink-muted">
                      {opened.rows.length === 0
                        ? "There are no cases to show."
                        : `First ${formatCount(opened.rows.length, "case")}. The CSV has all of them.`}
                    </p>
                  </>
                ),
              },
              {
                label: "Variables",
                content: (
                  <>
                    <DataTable
                      columns={[
                        { name: "Name" },
                        { name: "Label" },
                        { name: "Type" },
                        { name: "Value labels" },
                        { name: "Missing values" },
                      ]}
                      label="Variables in this file"
                      rows={data.variables
                        .slice(0, previewVariables)
                        .map((variable) => [
                          variable.name,
                          variable.label,
                          describeType(variable),
                          describeValueLabels(variable),
                          describeMissing(variable),
                        ])}
                    />
                    {data.variables.length > previewVariables ? (
                      <p className="mt-2 text-sm text-ink-muted">
                        First {previewVariables} variables. The codebook has all
                        of them.
                      </p>
                    ) : null}
                  </>
                ),
              },
            ]}
          />

          {data.encodingKnown ? null : (
            <Select
              description="This file does not say which alphabet it uses. Change this only if letters look wrong."
              disabled={busy}
              id="spss-encoding"
              label="Alphabet"
              onChange={(encoding) => void changeEncoding(encoding)}
              options={encodings}
              value={
                encodings.find(({ value }) => value === data.encoding)?.value ??
                "windows-1252"
              }
            />
          )}
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <SegmentedControl
                disabled={busy}
                label="Answers in the CSV"
                onChange={setValues}
                options={[
                  { value: "labels", label: "Labels" },
                  { value: "codes", label: "Codes" },
                ]}
                value={values}
              />
              <p className="field-help">
                Labels are words such as Female. Codes are the numbers behind
                them, which statistics programs prefer.
              </p>
            </div>
            <SeparatorField
              disabled={busy}
              onChange={setSeparator}
              value={separator}
            />
          </div>
          <Checkbox
            checked={blankMissing}
            disabled={busy}
            label="Leave cells blank for values marked as missing, such as 99 for no answer"
            onChange={setBlankMissing}
          />

          <ToolActions label="SPSS file actions">
            <ActionButton
              disabled={busy}
              icon="download"
              onClick={() => void downloadData()}
              tone="primary"
            >
              Download data (CSV)
            </ActionButton>
            <ActionButton
              disabled={busy}
              icon="download"
              onClick={downloadCodebook}
            >
              Codebook (CSV)
            </ActionButton>
            <ClearButton onClear={() => reset()} />
          </ToolActions>
        </div>
      ) : null}
    </div>
  );
}
