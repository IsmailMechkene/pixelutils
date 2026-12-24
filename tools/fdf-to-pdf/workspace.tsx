"use client";

import Link from "next/link";
import { useRef, useState } from "react";

import {
  FilePicker,
  FileResult,
  ProcessingStatus,
} from "@/components/file-tools";
import { ActionButton } from "@/components/tool-shell/action-button";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { DownloadButton } from "@/components/tool-shell/download-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import { RadioCards } from "@/components/ui/fields";
import type { FileToolResult, FileToolStatus } from "@/lib/file-tools/types";
import { loadPdfLib } from "@/lib/pdf/pdf-lib-client";
import { maxPdfFileBytes } from "@/lib/pdf/types";
import {
  openPdf,
  PdfOpenError,
  type PdfOpenProblem,
  pdfPermissions,
} from "@/tools/shipping-label-cropper/open-pdf";

import { FillError, fillForm, type FillReport } from "./fill";
import {
  decodeXml,
  detectKind,
  type FormData,
  FormDataError,
  type FormDataProblem,
  formatValue,
  getStem,
  maxDataBytes,
  parseFdf,
  parseXfdf,
  toCsv,
} from "./logic";
import { drawTextPicture } from "./text-picture";

const dataProblems: Record<FormDataProblem, string> = {
  pdf: "This is a PDF.",
  unknown:
    "This file holds no form data. Choose a .fdf or .xfdf file and the PDF form it belongs to.",
  damaged:
    "This form data is damaged or incomplete. Download it again, or ask the sender to export it once more.",
  encrypted:
    "This form data is encrypted. Ask the sender to export it without protection.",
  comments:
    "This file holds comments for a PDF, not form answers. Open the PDF in Adobe Acrobat and import the comments there.",
  "adobe-data":
    "This is data for an Adobe LiveCycle form. Only Adobe Reader or Acrobat can put it into its form.",
  empty:
    "This file has no answers in it. Ask the sender to fill in the form and export the data again.",
};

const pdfProblems: Record<PdfOpenProblem, string> = {
  password:
    "The PDF form needs a password to open. Ask the sender for a copy without a password.",
  restricted:
    "The author of this PDF does not allow filling in the form. Ask for a copy without this restriction.",
  invalid:
    "The PDF form could not be read. Download it again and choose the new copy.",
  empty:
    "The PDF form has no pages. Download it again and choose the new copy.",
};

const shownRows = 500;

interface Sources {
  readonly data?: { readonly file: File; readonly content: FormData };
  readonly pdf?: File;
}

function countFields(count: number) {
  return `${count} ${count === 1 ? "field" : "fields"}`;
}

async function readFormData(file: File): Promise<FormData> {
  if (file.size > maxDataBytes) throw new FormDataError("unknown");
  const bytes = new Uint8Array(await file.arrayBuffer());
  switch (detectKind(bytes)) {
    case "pdf":
      throw new FormDataError("pdf");
    case "xml":
      return parseXfdf(
        new DOMParser().parseFromString(decodeXml(bytes), "application/xml"),
      );
    default:
      return parseFdf(bytes);
  }
}

function NameList({ names }: { names: readonly string[] }) {
  return (
    <p className="wrap-anywhere">
      {names.slice(0, 30).join(", ")}
      {names.length > 30 ? ` and ${names.length - 30} more` : ""}
    </p>
  );
}

function ReportNotices({
  report,
  isFlat,
}: {
  report: FillReport;
  isFlat: boolean;
}) {
  return (
    <div className="mt-4 grid gap-3">
      {report.unmatched.length > 0 ? (
        <ToolNotice
          title={`${countFields(report.unmatched.length)} not found in this PDF`}
          tone="warning"
        >
          <p>
            Maybe this is another version of the form. These answers are not in
            the new PDF:
          </p>
          <NameList names={report.unmatched} />
        </ToolNotice>
      ) : null}
      {report.rejected.length > 0 ? (
        <ToolNotice
          title={`Check ${countFields(report.rejected.length)}`}
          tone="warning"
        >
          <p>
            The answer is too long for the field, or is not one of its choices:
          </p>
          <NameList names={report.rejected} />
        </ToolNotice>
      ) : null}
      {report.pending.length > 0 ? (
        <ToolNotice
          title={`${countFields(report.pending.length)} may look empty`}
          tone="warning"
        >
          <p>
            {isFlat
              ? "These answers could not be drawn. Choose the fillable PDF and open it in Adobe Reader:"
              : "The answers are in the PDF, but some apps will not show them. Open it in Adobe Reader:"}
          </p>
          <NameList names={report.pending} />
        </ToolNotice>
      ) : null}
      {report.drawn.length > 0 ? (
        <ToolNotice title="Some letters are drawn as a picture">
          The standard PDF fonts lack letters in{" "}
          {countFields(report.drawn.length)}, for example Polish, Greek or
          Chinese ones. They look right, but cannot be searched or copied as
          text{isFlat ? "" : " everywhere"}.
        </ToolNotice>
      ) : null}
      {report.wasSigned ? (
        <ToolNotice title="The form was signed" tone="warning">
          A signature only covers the original file. In the filled copy it is no
          longer valid, so keep the original as well.
        </ToolNotice>
      ) : null}
    </div>
  );
}

// Forms hold personal details, so this tool never records local history.
export default function FdfToPdfWorkspace() {
  const [sources, setSources] = useState<Sources>({});
  const [output, setOutput] = useState<"form" | "flat">("form");
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [message, setMessage] = useState("");
  const [isAdobeForm, setIsAdobeForm] = useState(false);
  const [report, setReport] = useState<FillReport>();
  const [result, setResult] = useState<FileToolResult>();
  const latestRequest = useRef(0);
  const { data, pdf } = sources;
  const isBusy = status === "processing";

  function resetResult() {
    setResult(undefined);
    setReport(undefined);
    setIsAdobeForm(false);
  }

  function clearAll() {
    latestRequest.current += 1;
    setSources({});
    setStatus("idle");
    setMessage("");
    resetResult();
  }

  async function changeFiles(files: readonly File[]) {
    const request = (latestRequest.current += 1);
    resetResult();
    if (files.length === 0) return clearAll();
    setStatus("processing");
    setMessage("Reading your files…");
    // The last file of each kind wins, so a wrong one can be replaced.
    const next: { data?: Sources["data"]; pdf?: File } = {};
    let problem = "";
    for (const file of files) {
      if (file === data?.file) {
        next.data = data;
        continue;
      }
      if (file === pdf) {
        next.pdf = pdf;
        continue;
      }
      try {
        const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
        if (detectKind(head) === "pdf") {
          next.pdf = file;
        } else {
          next.data = { file, content: await readFormData(file) };
        }
      } catch (error) {
        problem =
          error instanceof FormDataError
            ? dataProblems[error.problem]
            : `${file.name} could not be read. Choose it again.`;
      }
      if (request !== latestRequest.current) return;
    }
    setSources(next);
    setMessage(
      problem ||
        (next.data && next.pdf
          ? "Both files are ready. Create the filled PDF below."
          : next.data
            ? "Now add the PDF form that belongs to this data."
            : "Now add the .fdf or .xfdf file with the answers."),
    );
    setStatus(problem ? "error" : "ready");
  }

  async function createPdf() {
    if (!data || !pdf) return;
    const request = (latestRequest.current += 1);
    const isFlat = output === "flat";
    resetResult();
    setStatus("processing");
    setMessage("Filling in the form…");
    try {
      const { document } = await openPdf(pdf, [
        pdfPermissions.fillForms,
        pdfPermissions.edit,
      ]);
      const filled = await fillForm(
        await loadPdfLib(),
        document,
        data.content.fields,
        { flatten: isFlat, drawText: drawTextPicture },
      );
      if (request !== latestRequest.current) return;
      setReport(filled);
      setResult({
        blob: new Blob([new Uint8Array(filled.bytes)], {
          type: "application/pdf",
        }),
        filename: `${getStem(pdf.name)}-filled.pdf`,
        mimeType: "application/pdf",
        summary: isFlat
          ? "The answers are now part of the page and open in any app."
          : "The form can still be changed. Totals are not calculated again.",
        after: [
          {
            label: "Filled in",
            value: `${filled.filled} of ${countFields(data.content.fields.length)}`,
          },
        ],
      });
      setMessage("The form is filled in. Check it before you send it.");
      setStatus("success");
    } catch (error) {
      if (request !== latestRequest.current) return;
      const problem = error instanceof FillError ? error.problem : undefined;
      setIsAdobeForm(problem === "adobe-form");
      setMessage(
        problem === "adobe-form"
          ? "This PDF is an Adobe-only form, so the answers cannot be filled in here. You can still download them as a table."
          : problem === "no-form"
            ? "This PDF has no form fields. It may be a printed or flattened copy. Look for the original form."
            : problem === "no-match"
              ? "None of the answers fit this PDF, so it is probably another form. Choose the PDF that this data came from."
              : error instanceof PdfOpenError
                ? pdfProblems[error.problem]
                : "The form could not be filled in. Download the PDF again, or import the data with Adobe Acrobat.",
      );
      setStatus("error");
    }
  }

  const files = [data?.file, pdf].filter((file) => file !== undefined);
  const fields = data?.content.fields ?? [];

  return (
    <div>
      <FilePicker
        accept=".fdf,.xfdf,.xml,.xdp,application/vnd.fdf,application/vnd.adobe.xfdf,application/pdf,.pdf"
        description="The .fdf or .xfdf file, and the PDF form it belongs to."
        disabled={isBusy}
        expectedOutput="The PDF form with the answers filled in, or a table of the answers."
        files={files}
        label="Choose your files or drop them here"
        maxSizeBytes={maxPdfFileBytes}
        multiple
        onFilesChange={changeFiles}
      />
      <ProcessingStatus message={message || undefined} status={status} />
      {isAdobeForm ? (
        <p className="mt-3 px-1 text-sm">
          <Link className="underline" href="/tools/please-wait-pdf-opener">
            Open the form with the “Please wait” PDF opener
          </Link>
        </p>
      ) : null}

      {data && !pdf ? (
        <div className="mt-4">
          <ToolNotice title="Which PDF do I need?">
            {data.content.pdfName ? (
              <span className="wrap-anywhere">
                The answers belong to {data.content.pdfName}. Look for this file
                in the same email or folder, or ask the sender for it.
              </span>
            ) : (
              "The file does not name its PDF. Ask the sender for the empty form that was filled in."
            )}
          </ToolNotice>
        </div>
      ) : null}
      {data?.content.isCutOff ? (
        <div className="mt-4">
          <ToolNotice title="The file ends too early" tone="warning">
            Some answers may be missing. Download the file again if you can.
          </ToolNotice>
        </div>
      ) : null}

      {data && pdf ? (
        <section aria-labelledby="fill-title" className="mt-6">
          <h2 className="content-title" id="fill-title">
            Fill in the form
          </h2>
          <RadioCards
            className="mt-4"
            disabled={isBusy}
            hideLabel
            label="Kind of PDF"
            onChange={(value) => {
              setOutput(value);
              resetResult();
            }}
            options={[
              {
                value: "form",
                label: "Fillable PDF",
                description: "The answers can still be changed.",
              },
              {
                value: "flat",
                label: "Flattened PDF",
                description: "The answers become part of the page.",
              },
            ]}
            value={output}
          />
          <div className="action-bar">
            <ToolActions label="Form actions">
              <ActionButton
                disabled={isBusy}
                onClick={createPdf}
                tone="primary"
              >
                Create filled PDF
              </ActionButton>
              <ClearButton onClear={clearAll} />
            </ToolActions>
          </div>
        </section>
      ) : null}

      {result && report ? (
        <>
          <FileResult onClear={resetResult} result={result} />
          <ReportNotices isFlat={output === "flat"} report={report} />
        </>
      ) : null}

      {data ? (
        <section aria-labelledby="answers-title" className="mt-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="content-title" id="answers-title">
              Answers in the file ({fields.length})
            </h2>
            <DownloadButton
              data={toCsv(fields)}
              filename={`${getStem(data.file.name)}.csv`}
              label="Download CSV"
              mimeType="text/csv;charset=utf-8"
            />
          </div>
          <div
            aria-labelledby="answers-title"
            className="mt-3 max-h-120 overflow-auto rounded-control bg-canvas"
            role="group"
            // Keyboard users need focus to scroll the table.
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
            tabIndex={0}
          >
            <table className="w-full min-w-md text-left text-sm">
              <thead>
                <tr className="border-b border-line">
                  <th className="p-3 font-medium" scope="col">
                    Field
                  </th>
                  <th className="p-3 font-medium" scope="col">
                    Value
                  </th>
                </tr>
              </thead>
              <tbody>
                {fields.slice(0, shownRows).map((field, index) => (
                  <tr
                    className="border-b border-line align-top last:border-0"
                    key={index}
                  >
                    <th
                      className="w-1/2 p-3 font-normal wrap-anywhere text-ink-muted"
                      scope="row"
                    >
                      {field.name}
                    </th>
                    <td className="w-1/2 p-3 wrap-anywhere whitespace-pre-wrap">
                      {formatValue(field.values)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {fields.length > shownRows ? (
            <p className="field-help">
              Showing the first {shownRows}. The CSV has all of them.
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
