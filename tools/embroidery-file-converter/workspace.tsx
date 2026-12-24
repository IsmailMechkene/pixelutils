"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { useToolAnalytics } from "@/components/analytics/tool-analytics-boundary";
import { FilePicker, ProcessingStatus } from "@/components/file-tools";
import { ActionButton } from "@/components/tool-shell/action-button";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { ErrorMessage } from "@/components/tool-shell/error-message";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import { ColorField } from "@/components/ui/color-field";
import { RadioCards, SegmentedControl } from "@/components/ui/fields";
import type { AnalyticsDownloadKind } from "@/lib/analytics/schema";
import { downloadBlob } from "@/lib/file-tools/download";
import type { FileToolStatus } from "@/lib/file-tools/types";
import { recordToolHistory } from "@/lib/storage/tool-activity";

import {
  checkHoops,
  EmbroideryFileError,
  measure,
  recolor,
  summarize,
  type Design,
  type DesignSummary,
  type HoopFit,
} from "./design";
import { drawDesign, getDrawingSize } from "./draw";
import {
  convertDesign,
  createColorList,
  formatCount,
  formatSize,
  getPictureName,
  maxEmbroideryFileBytes,
} from "./logic";
import { inputFormats, readDesign, type OpenedDesign } from "./readers";
import {
  exceedsJanomeHoops,
  outputFormats,
  type OutputFormat,
} from "./writers";

type Background = "white" | "gray" | "dark";
type Zoom = "1" | "2" | "4";

const backgrounds = [
  { value: "white", label: "White" },
  { value: "gray", label: "Gray" },
  { value: "dark", label: "Dark" },
] as const;
const backgroundClasses: Record<Background, string> = {
  white: "bg-white",
  gray: "bg-line-strong",
  dark: "bg-feature",
};
const zooms = [
  { value: "1", label: "Fit" },
  { value: "2", label: "2x" },
  { value: "4", label: "4x" },
] as const;
const targets = (Object.keys(outputFormats) as OutputFormat[]).map((value) => ({
  value,
  label: outputFormats[value].name,
  description: outputFormats[value].machines,
}));

const previewHeight = 440;
const previewMargin = 12;
// Phones refuse canvases above about 16 million pixels.
const maxPreviewPixels = 10_000_000;
const pictureSide = 2000;
const shownThreads = 24;

function getErrorMessage(cause: unknown) {
  return cause instanceof EmbroideryFileError
    ? cause.message
    : "This file could not be read. Save it to your device again and retry.";
}

/** Pale designs vanish on white, so those start on gray. */
function pickBackground({ blocks, x }: Design): Background {
  const pale = blocks.reduce((sum, { color, start, end }) => {
    const value = Number.parseInt(color.slice(1), 16);
    const darkest = Math.min(value >> 16, (value >> 8) & 255, value & 255);
    return darkest > 215 ? sum + end - start : sum;
  }, 0);
  return pale > x.length / 2 ? "gray" : "white";
}

/** The color behind a design token, for the picture file. */
function readBackground(background: Background) {
  const sample = document.createElement("div");
  sample.className = backgroundClasses[background];
  document.body.append(sample);
  const { backgroundColor } = getComputedStyle(sample);
  sample.remove();
  return backgroundColor;
}

interface PreviewProps {
  design: Design;
  description: string;
  background: Background;
  zoom: Zoom;
}

function DesignPreview({
  design,
  description,
  background,
  zoom,
}: PreviewProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [frameWidth, setFrameWidth] = useState(0);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const observer = new ResizeObserver(() => {
      setFrameWidth(frame.offsetWidth);
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || frameWidth === 0) return;
    const { left, right, top, bottom } = measure(design.x, design.y);
    const scale =
      Math.min(
        (frameWidth - 2 * previewMargin) / Math.max(1, right - left),
        (previewHeight - 2 * previewMargin) / Math.max(1, bottom - top),
      ) * Number(zoom);
    const size = getDrawingSize(design, { scale, margin: previewMargin });
    const sharpness = Math.min(
      window.devicePixelRatio || 1,
      Math.sqrt(maxPreviewPixels / (size.width * size.height)),
    );
    const controller = new AbortController();
    void drawDesign(
      design,
      {
        scale: scale * sharpness,
        margin: previewMargin * sharpness,
        background: readBackground(background),
      },
      controller.signal,
    ).then((drawn) => {
      const canvas = canvasRef.current;
      if (!drawn || !canvas) return;
      canvas.width = drawn.width;
      canvas.height = drawn.height;
      canvas.style.width = `${size.width}px`;
      canvas.style.height = `${size.height}px`;
      canvas.getContext("2d")?.drawImage(drawn, 0, 0);
    });
    return () => controller.abort();
  }, [design, background, zoom, frameWidth]);

  return (
    <div
      aria-label="Preview of the design"
      className={`mt-3 flex overflow-auto rounded-card ${backgroundClasses[background]}`}
      ref={frameRef}
      role="region"
      style={{ height: previewHeight }}
      // Keyboard users need focus to scroll the enlarged design.
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
    >
      <div aria-label={description} className="m-auto shrink-0" role="img">
        <canvas className="block" ref={canvasRef} />
      </div>
    </div>
  );
}

function FactList({
  summary,
  formatName,
}: {
  summary: DesignSummary;
  formatName: string;
}) {
  const size = formatSize(summary.width, summary.height);
  const rows = [
    ["Size", `${size.mm} (${size.inches})`],
    ["Stitches", formatCount(summary.stitches)],
    ["Color changes", formatCount(summary.colorChanges)],
    ["Thread cuts (trims)", formatCount(summary.trims)],
    ["Jumps without sewing", formatCount(summary.jumps)],
    ["File type", formatName],
  ] as const;
  return (
    <dl className="mt-3 grid gap-2 text-sm">
      {rows.map(([label, value]) => (
        <div className="flex items-baseline justify-between gap-4" key={label}>
          <dt className="shrink-0 text-ink-muted">{label}</dt>
          <dd className="min-w-0 text-right font-medium wrap-anywhere">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

const fitLabels: Record<HoopFit["fit"], string> = {
  yes: "Fits",
  turned: "Fits if turned",
  no: "Too large",
};

function HoopList({ hoops }: { hoops: readonly HoopFit[] }) {
  return (
    <section aria-labelledby="embroidery-hoops-title" className="mt-6">
      <h3 className="text-base font-medium" id="embroidery-hoops-title">
        Common hoops
      </h3>
      <ul className="mt-3 grid gap-2 text-sm">
        {hoops.map(({ label, fit }) => (
          <li className="flex items-baseline justify-between gap-4" key={label}>
            <span className="text-ink-muted">{label}</span>
            <span
              className={`shrink-0 ${fit === "no" ? "text-ink-muted" : "font-medium"}`}
            >
              {fitLabels[fit]}
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm leading-6 text-ink-muted">
        This compares the sewing field, which is smaller than the frame. Your
        machine may allow less.
      </p>
    </section>
  );
}

interface ThreadListProps {
  design: Design;
  onColorChange: (index: number, color: string) => void;
}

function ThreadList({ design, onColorChange }: ThreadListProps) {
  const [showsAll, setShowsAll] = useState(false);
  const { blocks, hasColors } = design;
  const shown = showsAll ? blocks : blocks.slice(0, shownThreads);
  return (
    <section aria-labelledby="embroidery-threads-title">
      <h2 className="content-title" id="embroidery-threads-title">
        Threads in sewing order
      </h2>
      {hasColors ? null : (
        <p className="mt-2 text-sm leading-6 text-ink-muted">
          This file stores where the thread changes, but no colors. The colors
          here are made up. Pick your own to see how the design will look.
        </p>
      )}
      <ol className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((block, index) => {
          const stitches = `${formatCount(block.end - block.start)} stitches`;
          return hasColors ? (
            <li
              className="flex items-center gap-3 rounded-control bg-canvas p-3"
              key={block.start}
            >
              <span
                aria-hidden="true"
                className="size-8 shrink-0 rounded-full border border-field-line"
                style={{ backgroundColor: block.color }}
              />
              <span className="min-w-0">
                <span className="block text-base font-medium wrap-anywhere">
                  {index + 1}. {block.name || block.color.toUpperCase()}
                </span>
                <span className="block text-sm text-ink-muted">
                  {block.name ? `${block.color.toUpperCase()} · ` : ""}
                  {stitches}
                </span>
              </span>
            </li>
          ) : (
            <li key={block.start}>
              <ColorField
                id={`embroidery-thread-${index}`}
                label={`Thread ${index + 1}, ${stitches}`}
                onChange={(color) => onColorChange(index, color)}
                value={block.color}
              />
            </li>
          );
        })}
      </ol>
      {shown.length < blocks.length ? (
        <div className="mt-3">
          <ActionButton onClick={() => setShowsAll(true)}>
            Show all {blocks.length} threads
          </ActionButton>
        </div>
      ) : null}
    </section>
  );
}

const colorAdvice: Record<OutputFormat, string> = {
  pes: "The colors become the nearest of the 64 Brother threads, because that is what the machine shows.",
  jef: "The colors become the nearest Janome threads, because JEF stores only those.",
  dst: "DST stores no colors. Save the color list as well, so you know which thread comes next.",
  exp: "EXP stores no colors. Save the color list as well, so you know which thread comes next.",
};

interface OpenedFile extends OpenedDesign {
  readonly filename: string;
}

export default function EmbroideryFileConverterWorkspace({
  slug,
}: {
  slug: string;
}) {
  const [file, setFile] = useState<File>();
  const [opened, setOpened] = useState<OpenedFile>();
  const [colors, setColors] = useState<readonly string[]>([]);
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [saveError, setSaveError] = useState("");
  const [target, setTarget] = useState<OutputFormat>("pes");
  const [background, setBackground] = useState<Background>("white");
  const [zoom, setZoom] = useState<Zoom>("1");
  const latestRequest = useRef(0);
  const analytics = useToolAnalytics();

  const design = useMemo(
    () => opened && recolor(opened.design, colors),
    [opened, colors],
  );
  const summary = useMemo(() => opened && summarize(opened.design), [opened]);

  function reset(nextFile?: File) {
    latestRequest.current += 1;
    setFile(nextFile);
    setOpened(undefined);
    setColors([]);
    setError("");
    setSaved("");
    setSaveError("");
    setZoom("1");
    setStatus(nextFile ? "processing" : "idle");
    return latestRequest.current;
  }

  async function openFile(files: readonly File[]) {
    const nextFile = files[0];
    const request = reset(nextFile);
    if (!nextFile) return;
    try {
      const bytes = new Uint8Array(await nextFile.arrayBuffer());
      if (request !== latestRequest.current) return;
      const next = readDesign(bytes, nextFile.name);
      setOpened({ ...next, filename: nextFile.name });
      setColors(next.design.blocks.map(({ color }) => color));
      setBackground(pickBackground(next.design));
      setTarget((current) =>
        next.format === current ? (current === "pes" ? "dst" : "pes") : current,
      );
      setStatus("success");
      recordToolHistory(slug, "processed", { sensitive: false });
    } catch (cause) {
      if (request !== latestRequest.current) return;
      setError(getErrorMessage(cause));
      setStatus("error");
    }
  }

  function save(blob: Blob, name: string, kind: AnalyticsDownloadKind) {
    downloadBlob(blob, name);
    analytics?.download(kind);
    recordToolHistory(slug, "downloaded", { sensitive: false });
    setSaved(`Saved ${name}.`);
    setSaveError("");
  }

  async function run(work: () => void | Promise<void>) {
    try {
      await work();
    } catch (cause) {
      setSaved("");
      setSaveError(
        cause instanceof EmbroideryFileError
          ? cause.message
          : "The file could not be created. Close other tabs to free memory, then try again.",
      );
    }
  }

  function saveDesign(current: Design, { filename }: OpenedFile) {
    const created = convertDesign(current, target, filename);
    save(
      new Blob([created.data], { type: "application/octet-stream" }),
      created.name,
      "document",
    );
  }

  async function savePicture(current: Design, { filename }: OpenedFile) {
    const { width, height } = summarize(current);
    const request = latestRequest.current;
    const margin = 40;
    const canvas = await drawDesign(current, {
      scale: (pictureSide - 2 * margin) / Math.max(1, width, height),
      margin,
      background: readBackground(background),
    });
    const blob = await new Promise<Blob | null>((resolve) => {
      if (canvas) canvas.toBlob(resolve, "image/png");
      else resolve(null);
    });
    if (request !== latestRequest.current) return;
    if (!blob) throw new Error("No picture");
    save(blob, getPictureName(filename), "image");
  }

  function saveColors(current: Design, { filename, format }: OpenedFile) {
    const { name, text } = createColorList(current, format, filename);
    save(new Blob([text], { type: "text/plain;charset=utf-8" }), name, "text");
  }

  return (
    <div>
      <FilePicker
        description="A stitch file: PES, PEC, DST, JEF, EXP, VP3, HUS, XXX or SEW."
        disabled={status === "processing"}
        expectedOutput="A preview with size and colors, and the design as PES, DST, JEF or EXP."
        files={file ? [file] : []}
        label="Choose an embroidery file or drop it here"
        maxSizeBytes={maxEmbroideryFileBytes}
        onFilesChange={openFile}
      />
      <ProcessingStatus
        message={
          error ||
          (opened
            ? `Opened. This is a ${inputFormats[opened.format].name} design.`
            : undefined)
        }
        status={status}
      />

      {opened && design && summary ? (
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6">
          {design.notes.length > 0 ? (
            <ToolNotice title="Good to know about this file" tone="warning">
              {design.notes.map((note) => (
                <p key={note}>{note}</p>
              ))}
            </ToolNotice>
          ) : null}

          <div className="editor-layout">
            <section aria-labelledby="embroidery-preview-title">
              <h2 className="content-title" id="embroidery-preview-title">
                Preview
              </h2>
              <DesignPreview
                background={background}
                description={`The embroidery design, ${formatSize(summary.width, summary.height).mm}, in ${design.blocks.length} ${
                  design.blocks.length === 1 ? "thread" : "threads"
                }`}
                design={design}
                zoom={zoom}
              />
              <div className="mt-4 flex flex-wrap gap-4">
                <SegmentedControl
                  label="Zoom"
                  onChange={setZoom}
                  options={zooms}
                  value={zoom}
                />
                <SegmentedControl
                  label="Fabric"
                  onChange={setBackground}
                  options={backgrounds}
                  value={background}
                />
              </div>
            </section>
            <section
              aria-labelledby="embroidery-facts-title"
              className="inset-panel"
            >
              <h2 className="content-title" id="embroidery-facts-title">
                Details
              </h2>
              <FactList
                formatName={inputFormats[opened.format].name}
                summary={summary}
              />
              <HoopList hoops={checkHoops(summary.width, summary.height)} />
            </section>
          </div>

          <section aria-labelledby="embroidery-convert-title">
            <h2 className="content-title" id="embroidery-convert-title">
              Convert the design
            </h2>
            <RadioCards
              className="mt-3"
              hideLabel
              label="New format"
              onChange={(value) => {
                setTarget(value);
                setSaved("");
                setSaveError("");
              }}
              options={targets}
              value={target}
            />
            <p className="mt-3 text-sm leading-6 text-ink-muted">
              {colorAdvice[target]}
            </p>
            {target === "jef" &&
            exceedsJanomeHoops(summary.width, summary.height) ? (
              <div className="mt-3">
                <ToolNotice title="Check the hoop" tone="warning">
                  This design is larger than 200 x 200 mm. JEF has no known hoop
                  number for that size, so choose the right hoop on the machine
                  before you sew.
                </ToolNotice>
              </div>
            ) : null}
            <div className="mt-4">
              <ToolActions label="Downloads">
                <ActionButton
                  icon="download"
                  onClick={() => void run(() => saveDesign(design, opened))}
                  tone="primary"
                >
                  Download {outputFormats[target].name}
                </ActionButton>
                <ActionButton
                  icon="download"
                  onClick={() => void run(() => savePicture(design, opened))}
                >
                  Picture (PNG)
                </ActionButton>
                <ActionButton
                  icon="download"
                  onClick={() => void run(() => saveColors(design, opened))}
                >
                  Color list
                </ActionButton>
                <ClearButton onClear={() => reset()} />
              </ToolActions>
            </div>
            <p className="mt-3 text-sm text-ink-muted" role="status">
              {saved}
            </p>
            <ErrorMessage message={saveError} />
          </section>

          <ToolNotice title="Sew a test first" tone="warning">
            Try the new file on scrap fabric, and stay with the machine while it
            runs. Every new file is read again to check its stitches, but no
            program can tell how your machine, hoop and fabric will take it.
          </ToolNotice>

          <ThreadList
            design={design}
            key={opened.filename}
            onColorChange={(index, color) =>
              setColors((current) =>
                current.map((value, position) =>
                  position === index ? color : value,
                ),
              )
            }
          />
        </div>
      ) : null}
    </div>
  );
}
