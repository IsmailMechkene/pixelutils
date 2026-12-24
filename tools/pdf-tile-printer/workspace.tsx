"use client";

/* eslint-disable @next/next/no-img-element -- previews use local object URLs only. */

import { useEffect, useMemo, useRef, useState } from "react";

import {
  FilePicker,
  FileResult,
  ProcessingStatus,
} from "@/components/file-tools";
import { ActionButton } from "@/components/tool-shell/action-button";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import {
  Checkbox,
  NumberField,
  SegmentedControl,
} from "@/components/ui/fields";
import { Select } from "@/components/ui/select";
import type { FileToolResult, FileToolStatus } from "@/lib/file-tools/types";
import { OutdatedBrowserError } from "@/lib/pdf/errors";
import { loadPdfLib } from "@/lib/pdf/pdf-lib-client";
import { maxPdfFileBytes, pdfAccept } from "@/lib/pdf/types";
import {
  PdfOpenError,
  type PdfOpenProblem,
} from "@/tools/shipping-label-cropper/open-pdf";

import {
  findEmptyTiles,
  formatLength,
  getTiledFilename,
  getTiles,
  getTiling,
  maxSheets,
  type Orientation,
  type PaperSize,
  paperSizes,
  type TargetSize,
  type Tiling,
} from "./logic";
import { createTiledPdf } from "./pdf";
import {
  createView,
  openSource,
  type PageView,
  SourceError,
  type SourceProblem,
  type TileSource,
} from "./source";

const pdfProblems: Record<PdfOpenProblem, string> = {
  password:
    "This PDF is protected with a password. Open it in a PDF app, remove the password or print it to a new PDF, and choose that one.",
  restricted:
    "The author of this PDF does not allow printing. Ask the seller or author for a version that can be printed.",
  invalid:
    "This file could not be read as a PDF. Download it again and choose the new copy.",
  empty: "This PDF has no pages. Download it again and choose the new copy.",
};

const sourceProblems: Record<SourceProblem, string> = {
  type: "Choose a PDF, PNG or JPG file. Other pictures can be converted to JPG first.",
  picture:
    "This picture could not be read. Open it in a photo app, save it as a new JPG, and choose that one.",
  "picture-size":
    "This picture has too many pixels for a browser. Make it smaller first, for example 8,000 pixels wide.",
  pages: "Choose a PDF with up to 200 pages, or split it first.",
};

const paperOptions = Object.entries(paperSizes).map(([value, { label }]) => ({
  value: value as PaperSize,
  label,
}));

const marginOptions = [
  { value: "5", label: "5 mm (0.2 in)" },
  { value: "10", label: "10 mm (0.4 in)" },
  { value: "13", label: "13 mm (0.5 in)" },
  { value: "20", label: "20 mm (0.8 in)" },
] as const;

const overlapOptions = [
  { value: "0", label: "None" },
  { value: "5", label: "5 mm (0.2 in)" },
  { value: "10", label: "10 mm (0.4 in)" },
  { value: "15", label: "15 mm (0.6 in)" },
  { value: "25", label: "25 mm (1 in)" },
] as const;

const maxWidthMillimetres = 20_000;

type Views = Readonly<Record<number, PageView>>;

function getProblem(error: unknown) {
  if (error instanceof OutdatedBrowserError) return error.message;
  if (error instanceof PdfOpenError) return pdfProblems[error.problem];
  if (error instanceof SourceError) return sourceProblems[error.problem];
  return "This file could not be opened. Try again, or use another browser.";
}

function countSheets(count: number) {
  return `${count} ${count === 1 ? "sheet" : "sheets"}`;
}

function TilePlan({
  tiling,
  skipped,
  view,
}: {
  tiling: Tiling;
  skipped: ReadonlySet<string>;
  view: PageView;
}) {
  const tiles = getTiles(tiling);
  return (
    <div className="preview-frame">
      <div
        aria-label="The page with the sheets drawn on it"
        className="relative"
        role="img"
      >
        <img
          alt=""
          className="block max-h-120 max-w-full bg-white"
          src={view.url}
        />
        <svg
          aria-hidden="true"
          className="absolute inset-0 size-full text-accent"
          preserveAspectRatio="none"
          viewBox={`0 0 ${tiling.width} ${tiling.height}`}
        >
          {tiles.map((tile) => {
            const width = Math.min(tiling.innerWidth, tiling.width - tile.x);
            const height = Math.min(tiling.innerHeight, tiling.height - tile.y);
            const isSkipped = skipped.has(tile.name);
            return (
              <g key={tile.name} opacity={isSkipped ? 0.35 : 1}>
                <rect
                  fill="none"
                  height={height}
                  stroke="currentColor"
                  strokeDasharray={isSkipped ? "4 4" : undefined}
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                  width={width}
                  x={tile.x}
                  y={tile.y}
                />
                {isSkipped ? null : (
                  <text
                    dominantBaseline="central"
                    fill="currentColor"
                    fontSize={Math.min(width, height) * 0.28}
                    fontWeight={500}
                    textAnchor="middle"
                    x={tile.x + width / 2}
                    y={tile.y + height / 2}
                  >
                    {tile.name}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

export default function PdfTilePrinterWorkspace() {
  const [file, setFile] = useState<File>();
  const [source, setSource] = useState<TileSource>();
  const [views, setViews] = useState<Views>({});
  const [selection, setSelection] = useState("0");
  const [hiddenLayers, setHiddenLayers] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [paper, setPaper] = useState<PaperSize>("a4");
  const [orientation, setOrientation] = useState<Orientation>("auto");
  const [mode, setMode] = useState<TargetSize["type"]>("original");
  const [width, setWidth] = useState("60");
  const [unit, setUnit] = useState<"cm" | "in">("cm");
  const [across, setAcross] = useState("3");
  const [margin, setMargin] = useState("10");
  const [overlap, setOverlap] = useState("10");
  const [marks, setMarks] = useState(true);
  const [plan, setPlan] = useState(true);
  const [skipEmpty, setSkipEmpty] = useState(true);
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<FileToolResult>();
  const latestRequest = useRef(0);
  const current = useRef<{ source?: TileSource; views: Views }>({ views: {} });

  function release() {
    for (const view of Object.values(current.current.views)) {
      URL.revokeObjectURL(view.url);
    }
    void current.current.source?.pdf.loadingTask.destroy();
    current.current = { views: {} };
  }

  useEffect(
    () => () => {
      latestRequest.current += 1;
      release();
    },
    [],
  );

  const pageIndexes = useMemo(
    () =>
      selection === "all"
        ? (source?.pages.map((_, index) => index) ?? [])
        : [Number(selection)],
    [selection, source],
  );

  const widthMillimetres = Number(width) * (unit === "cm" ? 10 : 25.4);
  const problem =
    mode === "width" &&
    !(widthMillimetres >= 10 && widthMillimetres <= maxWidthMillimetres)
      ? "Enter a width between 1 cm and 20 m."
      : mode === "sheets" && !(Number(across) >= 1 && Number(across) <= 50)
        ? "Enter 1 to 50 sheets."
        : undefined;

  const jobs = useMemo(() => {
    if (!source || problem) return [];
    const target: TargetSize =
      mode === "original"
        ? { type: "original" }
        : mode === "width"
          ? { type: "width", millimetres: widthMillimetres }
          : { type: "sheets", across: Math.round(Number(across)) };
    return pageIndexes.map((pageIndex) => {
      const tiling = getTiling(source.pages[pageIndex], target, {
        paper,
        orientation,
        marginMillimetres: Number(margin),
        overlapMillimetres: Number(overlap),
      });
      const view = views[pageIndex];
      const total = tiling.columns * tiling.rows;
      const empty =
        skipEmpty && view && total <= maxSheets
          ? findEmptyTiles(tiling, view.image)
          : [];
      // An empty page still gives its sheets, rather than nothing at all.
      const skipped = new Set(empty.length < total ? empty : []);
      return { pageIndex, tiling, skipped, sheets: total - skipped.size };
    });
  }, [
    source,
    problem,
    mode,
    widthMillimetres,
    across,
    pageIndexes,
    paper,
    orientation,
    margin,
    overlap,
    views,
    skipEmpty,
  ]);

  const sheetCount = jobs.reduce((total, job) => total + job.sheets, 0);
  const isTooMany = sheetCount > maxSheets;
  const isBusy = status === "processing";
  const shown = jobs.at(0);
  const shownView = shown && views[shown.pageIndex];
  const fitsOneSheet =
    shown &&
    source &&
    mode === "original" &&
    (() => {
      const sheet = paperSizes[paper];
      const page = source.pages[shown.pageIndex];
      const [short, long] = [page.width, page.height].sort((a, b) => a - b);
      return short <= sheet.width + 1 && long <= sheet.height + 1;
    })();

  function clearAll() {
    latestRequest.current += 1;
    release();
    setFile(undefined);
    setSource(undefined);
    setViews({});
    setSelection("0");
    setHiddenLayers(new Set());
    setMode("original");
    setMessage("");
    setResult(undefined);
    setStatus("idle");
  }

  /** Draws the pages that have no preview yet. */
  async function showPages(
    from: TileSource,
    indexes: readonly number[],
    hidden: ReadonlySet<string>,
    known: Views,
    request: number,
  ) {
    let next = known;
    for (const index of indexes) {
      if (next[index]) continue;
      const view = await createView(from, index, hidden);
      if (request !== latestRequest.current) {
        URL.revokeObjectURL(view.url);
        return;
      }
      next = { ...next, [index]: view };
      current.current.views = next;
      setViews(next);
    }
    setMessage("");
    setStatus("ready");
  }

  async function changeFile(files: readonly File[]) {
    const [nextFile] = files;
    clearAll();
    if (!nextFile) return;
    const request = latestRequest.current;
    setFile(nextFile);
    setStatus("processing");
    setMessage("Opening your file…");
    try {
      const opened = await openSource(nextFile);
      if (request !== latestRequest.current) {
        await opened.pdf.loadingTask.destroy();
        return;
      }
      const hidden = new Set(
        opened.layers.filter((layer) => !layer.visible).map(({ id }) => id),
      );
      current.current.source = opened;
      setSource(opened);
      setHiddenLayers(hidden);
      // A picture has no true size.
      setMode(opened.isPicture ? "sheets" : "original");
      await showPages(opened, [0], hidden, {}, request);
    } catch (error) {
      if (request !== latestRequest.current) return;
      setMessage(getProblem(error));
      setStatus("error");
    }
  }

  async function refresh(
    nextSelection: string,
    hidden: ReadonlySet<string>,
    known: Views,
  ) {
    if (!source) return;
    const request = (latestRequest.current += 1);
    setResult(undefined);
    setStatus("processing");
    setMessage("Drawing the preview…");
    const indexes =
      nextSelection === "all"
        ? source.pages.map((_, index) => index)
        : [Number(nextSelection)];
    try {
      await showPages(source, indexes, hidden, known, request);
    } catch (error) {
      if (request !== latestRequest.current) return;
      setMessage(getProblem(error));
      setStatus("error");
    }
  }

  function toggleLayer(id: string, isVisible: boolean) {
    const hidden = new Set(hiddenLayers);
    if (isVisible) hidden.delete(id);
    else hidden.add(id);
    setHiddenLayers(hidden);
    for (const view of Object.values(views)) URL.revokeObjectURL(view.url);
    current.current.views = {};
    void refresh(selection, hidden, {});
  }

  /** Any other option only changes the plan, not the preview picture. */
  function change<Value>(set: (value: Value) => void) {
    return (value: Value) => {
      set(value);
      setResult(undefined);
    };
  }

  async function createPdf() {
    if (!source || !file) return;
    const request = (latestRequest.current += 1);
    setResult(undefined);
    setStatus("processing");
    setMessage("Creating the sheets…");
    try {
      const bytes = await createTiledPdf(
        await loadPdfLib(),
        source.document,
        jobs,
        {
          paper,
          marks,
          plan,
          layers: source.layers.map((layer) => ({
            ...layer,
            visible: !hiddenLayers.has(layer.id),
          })),
        },
      );
      if (request !== latestRequest.current) return;
      setResult({
        blob: new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
        filename: getTiledFilename(file.name, paper),
        mimeType: "application/pdf",
        summary: plan
          ? "Print only the first page to start with, at 100% or “Actual size”. Measure its squares, then print the rest."
          : "Print at 100% or “Actual size”. “Fit to page” would change the measurements.",
        after: [
          { label: "Sheets", value: String(sheetCount) },
          { label: "Paper", value: paperSizes[paper].label },
        ],
      });
      setMessage("Your sheets are ready.");
      setStatus("success");
    } catch {
      if (request !== latestRequest.current) return;
      setMessage(
        "The sheets could not be created. Print the file to a new PDF in another app and try that one.",
      );
      setStatus("error");
    }
  }

  return (
    <div>
      <FilePicker
        accept={`${pdfAccept},image/png,image/jpeg,.png,.jpg,.jpeg`}
        description="A PDF such as a sewing pattern or plan, or a PNG or JPG picture."
        disabled={isBusy}
        expectedOutput="A PDF with sheets to print and tape together."
        files={file ? [file] : []}
        label="Choose a file or drop it here"
        maxSizeBytes={maxPdfFileBytes}
        onFilesChange={changeFile}
      />
      <ProcessingStatus message={message || undefined} status={status} />

      {source ? (
        <div className="editor-layout mt-6">
          <section aria-labelledby="tile-plan-title" className="min-w-0">
            <h2 className="content-title" id="tile-plan-title">
              Your plan
            </h2>
            {problem ? (
              <p className="mt-2 text-sm text-danger" role="alert">
                {problem}
              </p>
            ) : shown ? (
              <p
                className="mt-2 text-sm leading-6 text-ink-muted"
                role="status"
              >
                {shown.tiling.columns} across, {shown.tiling.rows} down:{" "}
                {countSheets(shown.sheets)} of {paperSizes[paper].label}
                {shown.skipped.size > 0
                  ? `, ${shown.skipped.size} empty left out`
                  : ""}
                . Finished size {formatLength(shown.tiling.width)} wide,{" "}
                {formatLength(shown.tiling.height)} high.
                {jobs.length > 1
                  ? ` All ${jobs.length} pages: ${countSheets(sheetCount)}.`
                  : ""}
              </p>
            ) : null}
            {shown &&
            shownView &&
            // Thousands of sheets would only be a blur.
            shown.tiling.columns * shown.tiling.rows <= maxSheets ? (
              <div className="mt-3">
                <TilePlan
                  skipped={shown.skipped}
                  tiling={shown.tiling}
                  view={shownView}
                />
              </div>
            ) : null}
            {isTooMany ? (
              <div className="mt-3">
                <ToolNotice tone="warning">
                  That is more than {maxSheets} sheets. Choose a smaller size,
                  larger paper or fewer pages.
                </ToolNotice>
              </div>
            ) : fitsOneSheet ? (
              <div className="mt-3">
                <ToolNotice title="This page already fits on one sheet">
                  You can print it as it is. To make it larger, choose By width
                  or By sheets.
                </ToolNotice>
              </div>
            ) : null}
          </section>

          <section
            aria-labelledby="tile-settings-title"
            className="inset-panel min-w-0"
          >
            <h2 className="content-title" id="tile-settings-title">
              Settings
            </h2>
            <div className="mt-4 grid gap-5">
              {source.pages.length > 1 ? (
                <Select
                  disabled={isBusy}
                  id="tile-pages"
                  label="Pages"
                  onChange={(value) => {
                    setSelection(value);
                    void refresh(value, hiddenLayers, views);
                  }}
                  options={[
                    ...source.pages.map((page, index) => ({
                      value: String(index),
                      label: `Page ${index + 1}`,
                      description: `${formatLength(page.width)} x ${formatLength(page.height)}`,
                    })),
                    { value: "all", label: "All pages" },
                  ]}
                  value={selection}
                />
              ) : null}
              {source.layers.length > 1 ? (
                <fieldset disabled={isBusy}>
                  <legend className="field-label mb-1">Sizes and layers</legend>
                  <div className="max-h-60 overflow-y-auto px-1">
                    {source.layers.map((layer) => (
                      <Checkbox
                        checked={!hiddenLayers.has(layer.id)}
                        disabled={isBusy}
                        key={layer.id}
                        label={layer.name}
                        onChange={(checked) => toggleLayer(layer.id, checked)}
                      />
                    ))}
                  </div>
                </fieldset>
              ) : null}
              <Select
                disabled={isBusy}
                id="tile-size"
                label="Finished size"
                onChange={change(setMode)}
                options={[
                  {
                    value: "original",
                    label: "True size (100%)",
                    description: source.isPicture
                      ? "At 72 pixels per inch."
                      : "For patterns and plans.",
                  },
                  {
                    value: "width",
                    label: "By width",
                    description: "For a poster of a certain width.",
                  },
                  {
                    value: "sheets",
                    label: "By sheets",
                    description: "As wide as a number of sheets.",
                  },
                ]}
                value={mode}
              />
              {mode === "width" ? (
                <div className="grid gap-3">
                  <NumberField
                    decimal
                    disabled={isBusy}
                    label="Finished width"
                    min={1}
                    onChange={change(setWidth)}
                    value={width}
                  />
                  <SegmentedControl
                    disabled={isBusy}
                    hideLabel
                    label="Unit"
                    onChange={change(setUnit)}
                    options={[
                      { value: "cm", label: "cm" },
                      { value: "in", label: "inches" },
                    ]}
                    value={unit}
                  />
                </div>
              ) : null}
              {mode === "sheets" ? (
                <NumberField
                  disabled={isBusy}
                  label="Sheets across"
                  max={50}
                  min={1}
                  onChange={change(setAcross)}
                  value={across}
                />
              ) : null}
              <Select
                disabled={isBusy}
                id="tile-paper"
                label="Paper"
                onChange={change(setPaper)}
                options={paperOptions}
                value={paper}
              />
              <Select
                disabled={isBusy}
                id="tile-orientation"
                label="Direction"
                onChange={change(setOrientation)}
                options={[
                  { value: "auto", label: "Whichever needs fewer sheets" },
                  { value: "portrait", label: "Portrait" },
                  { value: "landscape", label: "Landscape" },
                ]}
                value={orientation}
              />
              <Select
                description="Most printers leave a few millimeters white."
                disabled={isBusy}
                id="tile-margin"
                label="Printer margin"
                onChange={change<string>(setMargin)}
                options={marginOptions}
                value={margin}
              />
              <Select
                disabled={isBusy}
                id="tile-overlap"
                label="Overlap for taping"
                onChange={change<string>(setOverlap)}
                options={overlapOptions}
                value={overlap}
              />
              <div className="grid">
                <Checkbox
                  checked={plan}
                  disabled={isBusy}
                  label="First page with plan and test squares"
                  onChange={change(setPlan)}
                />
                <Checkbox
                  checked={marks}
                  disabled={isBusy}
                  label="Cutting lines and sheet names"
                  onChange={change(setMarks)}
                />
                <Checkbox
                  checked={skipEmpty}
                  disabled={isBusy}
                  label="Leave out empty sheets"
                  onChange={change(setSkipEmpty)}
                />
              </div>
            </div>
            <div className="action-bar">
              <ToolActions label="Tile actions">
                <ActionButton
                  disabled={
                    isBusy || Boolean(problem) || isTooMany || sheetCount === 0
                  }
                  onClick={createPdf}
                  tone="primary"
                >
                  Create {countSheets(sheetCount)}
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
