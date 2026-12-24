"use client";

/* eslint-disable @next/next/no-img-element -- previews use local object URLs only. */

import { useEffect, useMemo, useRef, useState } from "react";
import ReactCrop from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";

import {
  FilePicker,
  FileResult,
  ProcessingStatus,
} from "@/components/file-tools";
import { ActionButton } from "@/components/tool-shell/action-button";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import { IconButton } from "@/components/ui/button";
import { Slider } from "@/components/ui/fields";
import { Select } from "@/components/ui/select";
import type { FileToolResult, FileToolStatus } from "@/lib/file-tools/types";
import { OutdatedBrowserError } from "@/lib/pdf/errors";
import { loadPdfLib } from "@/lib/pdf/pdf-lib-client";
import { maxPdfFileBytes, pdfAccept } from "@/lib/pdf/types";

import {
  type AnalysedPage,
  analysePdf,
  type EditableLabel,
  releasePages,
} from "./analysis";
import { fullPage, pointsPerMillimetre, type QuarterTurn } from "./geometry";
import {
  createLabelPdf,
  getLabelFilename,
  type LabelJob,
  type LabelSize,
  labelSizes,
  maxFiles,
  maxPages,
  maxTotalBytes,
  normalizeArea,
  placeLabel,
  smallScale,
} from "./logic";
import { PdfOpenError, type PdfOpenProblem } from "./open-pdf";
import { drawLabelPreview } from "./renderer";

const problems: Record<PdfOpenProblem, string> = {
  password:
    "is protected with a password. Open it in a PDF app, print it to a new PDF, and choose that one.",
  restricted:
    "does not allow printing. Download the label again from the shop or carrier.",
  invalid:
    "could not be read as a PDF. Download the label again and choose the new file.",
  empty: "has no pages. Download the label again and choose the new file.",
};

const sizeOptions = Object.entries(labelSizes).map(([value, { label }]) => ({
  value: value as LabelSize,
  label,
}));

const percent = (value: number) => Math.round(value * 1000) / 10;

function getProblem(file: File, error: unknown) {
  if (error instanceof OutdatedBrowserError) return error.message;
  if (error instanceof PdfOpenError) {
    return `${file.name} ${problems[error.problem]}`;
  }
  return error instanceof Error && error.message === "too-many-pages"
    ? `Choose PDFs with up to ${maxPages} pages in total.`
    : `${file.name} could not be shown. Try again, or use another browser.`;
}

function countLabels(count: number) {
  return `${count} ${count === 1 ? "label" : "labels"}`;
}

function LabelPreview({
  page,
  label,
  size,
  margin,
}: {
  page: AnalysedPage;
  label: EditableLabel;
  size: LabelSize;
  margin: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<HTMLImageElement>();
  const placement = placeLabel(label, page.size, {
    size,
    marginMillimetres: margin,
  });

  useEffect(() => {
    const next = new Image();
    next.onload = () => setImage(next);
    next.src = page.previewUrl;
    return () => {
      next.onload = null;
    };
  }, [page.previewUrl]);

  useEffect(() => {
    if (canvasRef.current && image) {
      drawLabelPreview(
        canvasRef.current,
        image,
        page.size,
        labelSizes[size],
        placement,
      );
    }
  });

  const original = Math.round(placement.scale * 100);
  return (
    <div className="grid justify-items-center gap-3">
      <div aria-label="Preview of the finished label" role="img">
        <canvas
          aria-hidden="true"
          className="max-h-80 max-w-full rounded-small bg-white"
          ref={canvasRef}
        />
      </div>
      <p className="text-center text-sm text-ink-muted" role="status">
        Prints at {original}% of its original size.
        {placement.scale < smallScale
          ? " Small bar codes can be hard to scan, so test one first."
          : ""}
      </p>
    </div>
  );
}

// Labels show names and addresses, so this tool never records local history.
export default function ShippingLabelCropperWorkspace() {
  const [files, setFiles] = useState<readonly File[]>([]);
  const [pages, setPages] = useState<readonly AnalysedPage[]>([]);
  const [pageIndex, setPageIndex] = useState(0);
  const [labelIndex, setLabelIndex] = useState(0);
  const [size, setSize] = useState<LabelSize>("4x6");
  const [margin, setMargin] = useState(2);
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<FileToolResult>();
  const latestRequest = useRef(0);
  const shownPages = useRef(pages);

  useEffect(() => {
    shownPages.current = pages;
  }, [pages]);
  useEffect(
    () => () => {
      latestRequest.current += 1;
      releasePages(shownPages.current);
    },
    [],
  );

  const page = pages.at(pageIndex);
  const label = page?.labels.at(labelIndex);
  const labelCount = useMemo(
    () => pages.reduce((total, item) => total + item.labels.length, 0),
    [pages],
  );
  const leftOut = pages.flatMap((item, index) =>
    item.labels.length === 0 ? [index + 1] : [],
  );
  const isBusy = status === "processing";

  function clearAll() {
    latestRequest.current += 1;
    releasePages(pages);
    setFiles([]);
    setPages([]);
    setPageIndex(0);
    setLabelIndex(0);
    setResult(undefined);
    setMessage("");
    setStatus("idle");
  }

  async function changeFiles(nextFiles: readonly File[]) {
    if (nextFiles.length === 0) return clearAll();
    const total = nextFiles.reduce((sum, file) => sum + file.size, 0);
    if (nextFiles.length > maxFiles || total > maxTotalBytes) {
      setMessage(
        `Choose up to ${maxFiles} PDFs with 100 MB in total. Finish these first and start again for the rest.`,
      );
      setStatus("error");
      return;
    }
    const request = (latestRequest.current += 1);
    const isCurrent = () => request === latestRequest.current;
    const kept = pages.filter((item) => nextFiles.includes(item.file));
    releasePages(pages.filter((item) => !kept.includes(item)));
    setPages(kept);
    setFiles(nextFiles);
    setPageIndex(0);
    setLabelIndex(0);
    setResult(undefined);
    setStatus("processing");

    const known = new Set(kept.map((item) => item.file));
    const failed: string[] = [];
    const readable: File[] = [];
    let all = kept;
    for (const file of nextFiles) {
      if (known.has(file)) {
        readable.push(file);
        continue;
      }
      let done = 0;
      setMessage(`Looking for labels in ${file.name}…`);
      try {
        const added = await analysePdf(
          file,
          maxPages - all.length,
          isCurrent,
          () => {
            done += 1;
            if (isCurrent()) {
              setMessage(`Looking for labels in ${file.name}, page ${done}…`);
            }
          },
        );
        if (!isCurrent()) return releasePages(added);
        all = [...all, ...added];
        readable.push(file);
        setPages(all);
      } catch (error) {
        if (!isCurrent()) return;
        failed.push(getProblem(file, error));
      }
    }
    if (!isCurrent()) return;
    setFiles(readable);
    const count = all.reduce((sum, item) => sum + item.labels.length, 0);
    setMessage(
      failed.length > 0
        ? failed.join(" ")
        : all.some((item) => item.certain)
          ? `Found ${countLabels(count)}. Check the frame before you create the PDF.`
          : "No clear label was found. If the page has one, set the frame yourself.",
    );
    setStatus(failed.length > 0 ? "error" : "ready");
  }

  function changePages(change: (item: AnalysedPage) => AnalysedPage) {
    setPages(pages.map(change));
    setResult(undefined);
  }

  function changeLabels(labels: readonly EditableLabel[]) {
    changePages((item) => (item === page ? { ...item, labels } : item));
  }

  function changeLabel(change: Partial<EditableLabel>) {
    if (!page || !label) return;
    changeLabels(
      page.labels.map((item) =>
        item === label
          ? {
              ...item,
              ...change,
              area: normalizeArea(change.area ?? item.area),
            }
          : item,
      ),
    );
  }

  function goToPage(index: number) {
    setPageIndex(index);
    setLabelIndex(0);
  }

  async function createPdf() {
    const request = (latestRequest.current += 1);
    setStatus("processing");
    setMessage("Creating your labels…");
    setResult(undefined);
    try {
      const jobs = new Map<File, LabelJob>();
      for (const item of pages) {
        const labels = item.labels.map((entry) => ({
          ...entry,
          pageIndex: item.index,
        }));
        jobs.set(item.file, {
          document: item.document,
          labels: [...(jobs.get(item.file)?.labels ?? []), ...labels],
        });
      }
      const bytes = await createLabelPdf(
        await loadPdfLib(),
        Array.from(jobs.values()).filter((job) => job.labels.length > 0),
        { size, marginMillimetres: margin },
      );
      if (request !== latestRequest.current) return;
      setResult({
        blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
        filename: getLabelFilename(
          files.map((file) => file.name),
          size,
        ),
        mimeType: "application/pdf",
        summary:
          "In the print window, choose your label size as the paper and 100% or “Actual size”. “Fit to page” can shrink the bar codes.",
        after: [
          { label: "Labels", value: String(labelCount) },
          { label: "Label size", value: labelSizes[size].label },
        ],
      });
      setMessage("Your labels are ready.");
      setStatus("success");
    } catch {
      if (request !== latestRequest.current) return;
      setMessage(
        "The labels could not be created. Try the files one at a time, or download them again.",
      );
      setStatus("error");
    }
  }

  const area = label?.area;
  const sides = page &&
    area && {
      width: Math.round((area.width * page.size.width) / pointsPerMillimetre),
      height: Math.round(
        (area.height * page.size.height) / pointsPerMillimetre,
      ),
    };

  return (
    <div>
      <FilePicker
        accept={pdfAccept}
        description="One or more PDFs from a shop, marketplace or carrier."
        disabled={isBusy}
        expectedOutput="One PDF with a label on each page, ready for a label printer."
        files={files}
        label="Choose label PDFs or drop them here"
        maxSizeBytes={maxPdfFileBytes}
        multiple
        onFilesChange={changeFiles}
      />
      <ProcessingStatus message={message || undefined} status={status} />

      {page ? (
        <div className="editor-layout mt-6">
          <section aria-labelledby="label-page-title" className="min-w-0">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="content-title" id="label-page-title">
                  Page {pageIndex + 1} of {pages.length}
                </h2>
                <p className="mt-1 truncate text-sm text-ink-muted">
                  {page.file.name}
                </p>
              </div>
              {pages.length > 1 ? (
                <ToolActions label="Pages">
                  <IconButton
                    disabled={pageIndex === 0}
                    icon="chevron-left"
                    label="Previous page"
                    onClick={() => goToPage(pageIndex - 1)}
                  />
                  <IconButton
                    disabled={pageIndex >= pages.length - 1}
                    icon="chevron-right"
                    label="Next page"
                    onClick={() => goToPage(pageIndex + 1)}
                  />
                </ToolActions>
              ) : null}
            </div>
            <div className="preview-frame mt-3">
              <ReactCrop
                ariaLabels={{
                  cropArea: "Label area. Use the arrow keys to move it.",
                  nwDragHandle: "Top left corner",
                  nDragHandle: "Top edge",
                  neDragHandle: "Top right corner",
                  eDragHandle: "Right edge",
                  seDragHandle: "Bottom right corner",
                  sDragHandle: "Bottom edge",
                  swDragHandle: "Bottom left corner",
                  wDragHandle: "Left edge",
                }}
                crop={
                  area && {
                    unit: "%",
                    x: area.x * 100,
                    y: area.y * 100,
                    width: area.width * 100,
                    height: area.height * 100,
                  }
                }
                disabled={isBusy || !label}
                keepSelection
                onChange={(_, crop) =>
                  changeLabel({
                    area: {
                      x: crop.x / 100,
                      y: crop.y / 100,
                      width: crop.width / 100,
                      height: crop.height / 100,
                    },
                  })
                }
              >
                <img
                  alt={`Page ${page.index + 1} of ${page.file.name}`}
                  className="max-h-140 max-w-full bg-white object-contain"
                  src={page.previewUrl}
                />
              </ReactCrop>
            </div>
            {page.labels.length === 0 ? (
              <p className="mt-3 text-sm leading-6 text-ink-muted">
                No clear label on this page, so it is left out.
              </p>
            ) : (
              <p className="field-help">
                Drag the frame or its handles. With a keyboard, use the arrow
                keys or the sliders.
              </p>
            )}
            <div className="mt-3">
              <ToolActions label="Labels on this page">
                {page.labels.length > 1
                  ? page.labels.map((_, index) => (
                      <ActionButton
                        aria-pressed={index === labelIndex}
                        key={index}
                        onClick={() => setLabelIndex(index)}
                        tone={index === labelIndex ? "mint" : "default"}
                      >
                        Label {index + 1}
                      </ActionButton>
                    ))
                  : null}
                <ActionButton
                  disabled={isBusy}
                  icon="plus"
                  onClick={() => {
                    changeLabels([
                      ...page.labels,
                      page.labels.length === 0
                        ? page.found[0]
                        : { area: fullPage, turn: 0 },
                    ]);
                    setLabelIndex(page.labels.length);
                  }}
                >
                  Add label
                </ActionButton>
                {label ? (
                  <ActionButton
                    disabled={isBusy}
                    icon="x"
                    onClick={() => {
                      changeLabels(
                        page.labels.filter((item) => item !== label),
                      );
                      setLabelIndex(0);
                    }}
                  >
                    Leave out
                  </ActionButton>
                ) : null}
                {page.labels !== page.found ? (
                  <ActionButton
                    disabled={isBusy}
                    icon="rotate-ccw"
                    onClick={() => {
                      changeLabels(page.found);
                      setLabelIndex(0);
                    }}
                  >
                    Find again
                  </ActionButton>
                ) : null}
              </ToolActions>
            </div>
            {label && area ? (
              <div className="mt-5 grid gap-x-6 gap-y-3 sm:grid-cols-2">
                <Slider
                  disabled={isBusy}
                  label="Left"
                  max={98}
                  min={0}
                  onChange={(value) =>
                    changeLabel({ area: { ...area, x: value / 100 } })
                  }
                  step={0.5}
                  suffix="%"
                  value={percent(area.x)}
                />
                <Slider
                  disabled={isBusy}
                  label="Top"
                  max={98}
                  min={0}
                  onChange={(value) =>
                    changeLabel({ area: { ...area, y: value / 100 } })
                  }
                  step={0.5}
                  suffix="%"
                  value={percent(area.y)}
                />
                <Slider
                  disabled={isBusy}
                  label="Width"
                  max={100}
                  min={2}
                  onChange={(value) =>
                    changeLabel({ area: { ...area, width: value / 100 } })
                  }
                  step={0.5}
                  suffix="%"
                  value={percent(area.width)}
                />
                <Slider
                  disabled={isBusy}
                  label="Height"
                  max={100}
                  min={2}
                  onChange={(value) =>
                    changeLabel({ area: { ...area, height: value / 100 } })
                  }
                  step={0.5}
                  suffix="%"
                  value={percent(area.height)}
                />
              </div>
            ) : null}
          </section>

          <section
            aria-labelledby="label-settings-title"
            className="inset-panel min-w-0"
          >
            <h2 className="content-title" id="label-settings-title">
              Your label
            </h2>
            {label ? (
              <div className="mt-4">
                <LabelPreview
                  label={label}
                  margin={margin}
                  page={page}
                  size={size}
                />
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm text-ink-muted">
                    Area: {sides?.width} x {sides?.height} mm
                  </p>
                  <ActionButton
                    disabled={isBusy}
                    icon="rotate-cw"
                    onClick={() =>
                      changeLabel({
                        turn: ((label.turn + 90) % 360) as QuarterTurn,
                      })
                    }
                    tone="panel"
                  >
                    Rotate
                  </ActionButton>
                </div>
              </div>
            ) : null}
            <Select
              className="mt-5"
              disabled={isBusy}
              id="label-size"
              label="Label size"
              onChange={(value) => {
                setSize(value);
                setResult(undefined);
              }}
              options={sizeOptions}
              value={size}
            />
            <Slider
              className="mt-5"
              disabled={isBusy}
              label="White margin"
              max={10}
              min={0}
              onChange={(value) => {
                setMargin(value);
                setResult(undefined);
              }}
              suffix=" mm"
              value={margin}
            />
            {pages.length > 1 && page.labels.length > 0 ? (
              <ActionButton
                className="mt-4"
                disabled={isBusy}
                icon="copy"
                onClick={() => {
                  const { labels } = page;
                  changePages((item) =>
                    item.labels.length > 0 ? { ...item, labels } : item,
                  );
                }}
                tone="panel"
              >
                Use this area on all pages
              </ActionButton>
            ) : null}
            {leftOut.length > 0 && pages.length > 1 ? (
              <div className="mt-5">
                <ToolNotice title="Some pages are left out">
                  No label is set on {leftOut.length === 1 ? "page" : "pages"}{" "}
                  {leftOut.slice(0, 20).join(", ")}
                  {leftOut.length > 20 ? " and more" : ""}. Go to a page and
                  choose Add label to include it.
                </ToolNotice>
              </div>
            ) : null}
            <div className="action-bar">
              <ToolActions label="Label actions">
                <ActionButton
                  disabled={isBusy || labelCount === 0}
                  onClick={createPdf}
                  tone="primary"
                >
                  Create {labelCount === 0 ? "labels" : countLabels(labelCount)}
                </ActionButton>
                <ClearButton onClear={clearAll} />
              </ToolActions>
            </div>
          </section>
        </div>
      ) : null}

      {result ? (
        <FileResult onClear={() => setResult(undefined)} result={result} />
      ) : null}
    </div>
  );
}
