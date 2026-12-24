"use client";

import "./xfa-layer.css";

import { useEffect, useRef, useState } from "react";

import { useToolAnalytics } from "@/components/analytics/tool-analytics-boundary";
import { FilePicker, ProcessingStatus } from "@/components/file-tools";
import { ActionButton } from "@/components/tool-shell/action-button";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import { IconButton } from "@/components/ui/button";
import { downloadBlob } from "@/lib/file-tools/download";
import type { FileToolStatus } from "@/lib/file-tools/types";
import {
  getPdfReadProblem,
  outdatedBrowserMessage,
  type PdfReadProblem,
} from "@/lib/pdf/errors";
import { getPdfOutputFilename } from "@/lib/pdf/file";
import { pdfAccept } from "@/lib/pdf/types";

import { getFitScale, maxFormBytes } from "./logic";
import {
  type AdobeForm,
  openAdobePdf,
  printForm,
  removePrintCopy,
  saveFilledForm,
  showForm,
} from "./reader";

const problems: Record<PdfReadProblem, string> = {
  password:
    "This PDF is protected with a password. Only Adobe Reader can open it, or the sender can give you a copy without a password.",
  invalid:
    "This file is not a readable PDF. If you saved it from a web page, download it again: right-click the link and choose Save link as.",
  outdated: outdatedBrowserMessage,
  unknown:
    "This PDF could not be opened. Try again, or ask the sender for a flattened copy of the form.",
};

const unsupportedMessage =
  "This is an Adobe form, but in a variant this tool cannot read yet. Open it in Adobe Reader, or ask the sender for a flattened copy.";

const zoomSteps = [1, 1.5, 2, 3];

// Forms hold personal details, so this tool never records local history.
export default function PleaseWaitPdfOpenerWorkspace() {
  const analytics = useToolAnalytics();
  const [file, setFile] = useState<File>();
  const [form, setForm] = useState<AdobeForm>();
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [message, setMessage] = useState("");
  const [zoom, setZoom] = useState(0);
  const [fitScale, setFitScale] = useState(1);
  const [busy, setBusy] = useState<"print" | "save">();
  const [actionError, setActionError] = useState("");
  const pagesRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const latestRequest = useRef(0);

  useEffect(() => {
    const container = pagesRef.current;
    const viewport = viewportRef.current;
    if (!form || !container || !viewport) return;
    const widest = Math.max(...form.pages.map((page) => page.width));
    const observer = new ResizeObserver(([entry]) =>
      setFitScale(getFitScale(widest, entry.contentRect.width)),
    );
    observer.observe(viewport);
    void showForm(form, container);
    return () => {
      observer.disconnect();
      container.replaceChildren();
      removePrintCopy();
      void form.task.destroy();
    };
  }, [form]);

  function reset(nextFile?: File) {
    latestRequest.current += 1;
    setFile(nextFile);
    setForm(undefined);
    setMessage("");
    setActionError("");
    setZoom(0);
    setStatus(nextFile ? "processing" : "idle");
    return latestRequest.current;
  }

  async function openFile(files: readonly File[]) {
    const nextFile = files[0];
    const request = reset(nextFile);
    if (!nextFile) return;
    try {
      const opened = await openAdobePdf(nextFile);
      if (request !== latestRequest.current) {
        if (opened.type === "form") await opened.form.task.destroy();
        return;
      }
      if (opened.type === "form") {
        const { length } = opened.form.pages;
        setForm(opened.form);
        setMessage(
          `Opened an Adobe form with ${length} ${length === 1 ? "page" : "pages"}.`,
        );
        setStatus("success");
      } else if (opened.type === "ordinary") {
        setMessage(
          "This is a normal PDF, not an Adobe-only form. It should open in any browser or PDF app.",
        );
        setStatus("success");
      } else {
        setMessage(unsupportedMessage);
        setStatus("error");
      }
    } catch (cause) {
      if (request !== latestRequest.current) return;
      setMessage(problems[getPdfReadProblem(cause)]);
      setStatus("error");
    }
  }

  async function run(action: "print" | "save") {
    if (!form || !file) return;
    setBusy(action);
    setActionError("");
    try {
      if (action === "print") {
        await printForm(form);
      } else {
        downloadBlob(
          await saveFilledForm(form),
          getPdfOutputFilename(file.name, "filled"),
        );
        analytics?.download("document");
      }
    } catch {
      setActionError(
        action === "print"
          ? "The print window could not be opened. Try again, or use another browser."
          : "The filled form could not be saved. Use Print or save as PDF instead.",
      );
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <div>
      <FilePicker
        accept={pdfAccept}
        description="The PDF that only says “Please wait…”."
        disabled={status === "processing"}
        expectedOutput="The real form, which you can read, fill in and save as a normal PDF."
        files={file ? [file] : []}
        label="Choose your PDF or drop it here"
        maxSizeBytes={maxFormBytes}
        onFilesChange={openFile}
      />
      <ProcessingStatus
        message={message || "Opening the form…"}
        status={status}
      />

      {form ? (
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-4">
          <ToolNotice title="Some features only work in Adobe Reader">
            Buttons, automatic calculations, barcodes and “Validate” do not run
            here. If the form must be validated before you send it, finish it in
            Adobe Reader.
          </ToolNotice>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <ToolActions label="Form actions">
              <ActionButton
                disabled={Boolean(busy)}
                loading={busy === "print"}
                onClick={() => run("print")}
                tone="primary"
              >
                Print or save as PDF
              </ActionButton>
              <ActionButton
                disabled={Boolean(busy)}
                icon="download"
                loading={busy === "save"}
                onClick={() => run("save")}
                size="large"
              >
                Save filled Adobe form
              </ActionButton>
              <ClearButton onClear={() => reset()} />
            </ToolActions>
            <ToolActions label="Zoom">
              <IconButton
                disabled={zoom === 0}
                icon="minus"
                label="Zoom out"
                onClick={() => setZoom((value) => value - 1)}
              />
              <IconButton
                disabled={zoom === zoomSteps.length - 1}
                icon="plus"
                label="Zoom in"
                onClick={() => setZoom((value) => value + 1)}
              />
            </ToolActions>
          </div>
          <p className="text-sm leading-6 text-ink-muted">
            To get a PDF that opens everywhere, choose Print or save as PDF and
            pick “Save as PDF” as the printer. On an iPhone, tap the share
            button in the print preview.
          </p>
          {actionError ? (
            <ProcessingStatus message={actionError} status="error" />
          ) : null}
          <div
            aria-label="Form pages"
            className="overflow-x-auto rounded-control bg-canvas p-2 sm:p-4"
            role="region"
            // Keyboard users need focus to scroll a zoomed form.
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
            tabIndex={0}
          >
            <div ref={viewportRef}>
              <div
                className="mx-auto grid w-max gap-3"
                ref={pagesRef}
                style={
                  {
                    "--form-scale": fitScale * zoomSteps[zoom],
                  } as React.CSSProperties
                }
              />
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
