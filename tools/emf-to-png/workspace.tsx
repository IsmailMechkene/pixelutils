"use client";

/* eslint-disable @next/next/no-img-element -- previews use local object URLs only. */

import { useEffect, useRef, useState } from "react";

import {
  ExtractedFiles,
  FilePicker,
  ProcessingStatus,
} from "@/components/file-tools";
import { ActionButton } from "@/components/tool-shell/action-button";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import { NumberField, SegmentedControl } from "@/components/ui/fields";
import { Select } from "@/components/ui/select";
import {
  createUniqueName,
  type ExtractedFile,
} from "@/lib/file-tools/attachments";
import { createObjectUrlHandle } from "@/lib/file-tools/object-url";
import type { FileToolStatus } from "@/lib/file-tools/types";
import { recordToolHistory } from "@/lib/storage/tool-activity";

import { createPng, createSvgFile } from "./browser";
import type { Drawing } from "./drawing";
import {
  getOutputName,
  getOutputSize,
  getProblemMessage,
  joinList,
  maxFiles,
  maxMetafileBytes,
  metafileAccept,
  readMetafile,
} from "./logic";

const previewSide = 1000;
const defaultWidth = "1200";

const sizeOptions = [
  { value: "1", label: "Original size" },
  { value: "2", label: "2 times larger" },
  { value: "3", label: "3 times larger" },
  { value: "4", label: "4 times larger" },
  { value: "width", label: "Choose the width" },
] as const;

type SizeChoice = (typeof sizeOptions)[number]["value"];
type Background = "white" | "transparent";
type Format = "png" | "svg";

interface OpenedPicture {
  readonly file: File;
  readonly drawing?: Drawing;
  readonly error?: string;
}

async function openPicture(file: File): Promise<OpenedPicture> {
  let bytes: Uint8Array<ArrayBuffer> | undefined;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
    return { file, drawing: await readMetafile(bytes) };
  } catch (cause) {
    return { file, error: getProblemMessage(cause, bytes) };
  }
}

export default function EmfToPngWorkspace({ slug }: { slug: string }) {
  const [files, setFiles] = useState<readonly File[]>([]);
  const [pictures, setPictures] = useState<readonly OpenedPicture[]>([]);
  const [shownIndex, setShownIndex] = useState(0);
  const [previewUrl, setPreviewUrl] = useState<string>();
  const [sizeChoice, setSizeChoice] = useState<SizeChoice>("2");
  const [widthText, setWidthText] = useState(defaultWidth);
  const [background, setBackground] = useState<Background>("white");
  const [format, setFormat] = useState<Format>("png");
  const [results, setResults] = useState<readonly ExtractedFile[]>([]);
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [message, setMessage] = useState<string>();
  const latestRequest = useRef(0);
  const latestPreview = useRef(0);
  const previewHandle = useRef(createObjectUrlHandle());

  useEffect(() => {
    const handle = previewHandle.current;
    return () => {
      latestRequest.current += 1;
      latestPreview.current += 1;
      handle.dispose();
    };
  }, []);

  const drawable = pictures.filter((picture) => picture.drawing);
  const failed = pictures.filter((picture) => picture.error);
  const shown = drawable[Math.min(shownIndex, drawable.length - 1)];
  const css = background === "white" ? "#ffffff" : undefined;
  const width = Number(widthText);
  const isWidthValid = widthText !== "" && width >= 1;
  const wish =
    sizeChoice === "width" ? { width } : { scale: Number(sizeChoice) };
  const size =
    shown?.drawing && (sizeChoice !== "width" || isWidthValid)
      ? getOutputSize(shown.drawing, wish)
      : undefined;

  async function showPreview(
    drawing: Drawing | undefined,
    nextBackground: Background,
  ) {
    latestPreview.current += 1;
    const request = latestPreview.current;
    if (!drawing) {
      setPreviewUrl(previewHandle.current.replace());
      return;
    }
    const scale = previewSide / Math.max(drawing.width, drawing.height);
    try {
      const preview = await createPng(
        drawing,
        getOutputSize(drawing, { scale: Math.min(4, scale) }),
        nextBackground === "white" ? "#ffffff" : undefined,
        () => request === latestPreview.current,
      );
      if (preview && request === latestPreview.current) {
        setPreviewUrl(previewHandle.current.replace(preview.blob));
      }
    } catch {
      // The conversion below reports problems with drawing.
      if (request === latestPreview.current) {
        setPreviewUrl(previewHandle.current.replace());
      }
    }
  }

  function clearResults() {
    setResults([]);
    if (status === "success") {
      setStatus("ready");
      setMessage("Ready to convert.");
    }
  }

  async function changeFiles(nextFiles: readonly File[]) {
    latestRequest.current += 1;
    const request = latestRequest.current;
    const kept = nextFiles.slice(0, maxFiles);
    setFiles(kept);
    setResults([]);
    if (kept.length === 0) {
      setPictures([]);
      setShownIndex(0);
      setStatus("idle");
      setMessage(undefined);
      void showPreview(undefined, background);
      return;
    }
    setStatus("processing");
    setMessage("Reading the drawing.");
    const opened: OpenedPicture[] = [];
    for (const file of kept) {
      const known = pictures.find((picture) => picture.file === file);
      opened.push(known ?? (await openPicture(file)));
      if (request !== latestRequest.current) return;
    }
    const good = opened.filter((picture) => picture.drawing);
    // A newly added picture is what people want to look at.
    const added = good.findIndex((picture) => !files.includes(picture.file));
    const nextIndex = Math.max(0, added);
    setPictures(opened);
    setShownIndex(nextIndex);
    void showPreview(good[nextIndex]?.drawing, background);
    if (good.length > 0) {
      setStatus("ready");
      setMessage(
        good.length === 1
          ? "Ready to convert."
          : `${good.length} pictures are ready to convert.`,
      );
    } else {
      setStatus("error");
      setMessage(
        opened.length === 1
          ? opened[0].error
          : "None of these files could be opened. The reasons are below.",
      );
    }
  }

  async function convert() {
    if (drawable.length === 0 || (format === "png" && !size)) return;
    latestRequest.current += 1;
    const request = latestRequest.current;
    const isWanted = () => request === latestRequest.current;
    const finished: ExtractedFile[] = [];
    const usedNames = new Set<string>();
    let isLimited = false;
    let hasBrokenPicture = false;
    setResults([]);
    setStatus("processing");
    try {
      for (const [index, { file, drawing }] of drawable.entries()) {
        if (!drawing) continue;
        setMessage(
          drawable.length > 1
            ? `Converting picture ${index + 1} of ${drawable.length}.`
            : "Converting the picture.",
        );
        let blob: Blob | undefined;
        if (format === "svg") blob = await createSvgFile(drawing, css);
        else {
          const output = getOutputSize(drawing, wish);
          isLimited ||= output.limited;
          const picture = await createPng(drawing, output, css, isWanted);
          hasBrokenPicture ||= picture?.hasBrokenPicture ?? false;
          blob = picture?.blob;
        }
        if (!blob || !isWanted()) return;
        finished.push({
          name: createUniqueName(getOutputName(file.name, format), usedNames),
          data: new Uint8Array(await blob.arrayBuffer()),
          mimeType: blob.type,
          risky: false,
        });
        if (!isWanted()) return;
      }
      setResults(finished);
      setStatus("success");
      setMessage(
        `${finished.length === 1 ? "The picture is" : `${finished.length} pictures are`} ready.${
          isLimited
            ? " It was too large for a browser, so it was made as large as possible."
            : ""
        }${
          hasBrokenPicture
            ? " A photo inside the file is damaged and was left out."
            : ""
        }`,
      );
      recordToolHistory(slug, "processed", { sensitive: false });
    } catch {
      if (!isWanted()) return;
      setStatus("error");
      setMessage(
        "The browser could not draw the picture. Choose a smaller size, close other tabs and try again.",
      );
    }
  }

  const isBusy = status === "processing";
  const incomplete = drawable.filter(
    (picture) => picture.drawing && picture.drawing.missing.length > 0,
  );

  return (
    <div>
      <FilePicker
        accept={metafileAccept}
        description="EMF, WMF, EMZ or WMZ files."
        disabled={isBusy}
        expectedOutput="A PNG or SVG picture that opens everywhere."
        files={files}
        label="Choose EMF or WMF files or drop them here"
        maxSizeBytes={maxMetafileBytes}
        multiple
        onFilesChange={(next) => void changeFiles(next)}
      />
      {files.length === maxFiles ? (
        <p className="mt-3 px-1 text-sm leading-6 text-ink-muted">
          {maxFiles} pictures is the most at a time. Convert these first, then
          add the rest.
        </p>
      ) : null}
      <ProcessingStatus message={message} status={status} />

      {failed.length > 0 && pictures.length > 1 ? (
        <div className="mt-4">
          <ToolNotice title="Could not be opened" tone="warning">
            <ul className="grid gap-1 wrap-anywhere">
              {failed.map(({ file, error }, index) => (
                <li key={index}>
                  {file.name}: {error}
                </li>
              ))}
            </ul>
          </ToolNotice>
        </div>
      ) : null}

      {shown?.drawing ? (
        <div className="editor-layout mt-6">
          <section aria-labelledby="emf-preview-title">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="content-title" id="emf-preview-title">
                Preview
              </h2>
              {format === "png" && size ? (
                <p className="text-sm text-ink-muted">
                  {size.width} × {size.height} px
                </p>
              ) : null}
            </div>
            {drawable.length > 1 ? (
              <Select
                className="mt-3"
                disabled={isBusy}
                id="emf-shown-file"
                label="Picture in the preview"
                onChange={(value) => {
                  setShownIndex(Number(value));
                  void showPreview(drawable[Number(value)].drawing, background);
                }}
                options={drawable.map(({ file }, index) => ({
                  value: String(index),
                  label: file.name,
                }))}
                value={String(drawable.indexOf(shown))}
              />
            ) : null}
            <div className="mt-3 preview-frame">
              {previewUrl ? (
                <img
                  alt={`Preview of ${shown.file.name}`}
                  className="max-h-112 max-w-full object-contain"
                  src={previewUrl}
                />
              ) : null}
            </div>
          </section>
          <section aria-labelledby="emf-settings-title" className="inset-panel">
            <h2 className="content-title" id="emf-settings-title">
              Settings
            </h2>
            <SegmentedControl
              className="mt-4"
              disabled={isBusy}
              label="Save as"
              onChange={(value) => {
                setFormat(value);
                clearResults();
              }}
              options={[
                { value: "png", label: "PNG" },
                { value: "svg", label: "SVG" },
              ]}
              value={format}
            />
            <p className="field-help">
              {format === "png"
                ? "PNG works in every program."
                : "SVG stays sharp at any size and can be edited. Text needs the same fonts to look the same."}
            </p>
            {format === "png" ? (
              <Select
                className="mt-5"
                disabled={isBusy}
                id="emf-size"
                label="Size"
                onChange={(value) => {
                  setSizeChoice(value);
                  clearResults();
                }}
                options={sizeOptions}
                value={sizeChoice}
              />
            ) : null}
            {format === "png" && sizeChoice === "width" ? (
              <NumberField
                className="mt-4"
                disabled={isBusy}
                help={
                  isWidthValid
                    ? "The height follows from the shape of the picture."
                    : "Enter a width of at least 1 pixel."
                }
                id="emf-width"
                label="Width in pixels"
                max={8192}
                min={1}
                onChange={(value) => {
                  setWidthText(value);
                  clearResults();
                }}
                step={100}
                value={widthText}
              />
            ) : null}
            {format === "png" && size?.limited ? (
              <p className="field-help">
                This is the largest size a browser can draw.
              </p>
            ) : null}
            <SegmentedControl
              className="mt-5"
              disabled={isBusy}
              label="Background"
              onChange={(value) => {
                setBackground(value);
                clearResults();
                void showPreview(shown.drawing, value);
              }}
              options={[
                { value: "white", label: "White" },
                { value: "transparent", label: "Transparent" },
              ]}
              value={background}
            />
            <div className="action-bar">
              <ToolActions label="Conversion actions">
                <ActionButton
                  disabled={isBusy || (format === "png" && !size)}
                  onClick={() => void convert()}
                  tone="primary"
                >
                  {drawable.length > 1
                    ? `Convert ${drawable.length} pictures`
                    : `Convert to ${format.toUpperCase()}`}
                </ActionButton>
                <ClearButton onClear={() => void changeFiles([])} />
              </ToolActions>
            </div>
          </section>
        </div>
      ) : null}

      {incomplete.length > 0 ? (
        <div className="mt-6">
          <ToolNotice title="Compare with the original" tone="warning">
            <ul className="grid gap-1 wrap-anywhere">
              {incomplete.map(({ file, drawing }, index) => (
                <li key={index}>
                  {file.name}: missing or simplified are{" "}
                  {joinList(drawing?.missing ?? [])}.
                </li>
              ))}
            </ul>
          </ToolNotice>
        </div>
      ) : null}

      {results.length > 0 ? (
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6">
          <ExtractedFiles
            files={results}
            id="emf-results-title"
            title={results.length > 1 ? "Your pictures" : "Your picture"}
            zipFilename="converted-pictures.zip"
          />
        </div>
      ) : null}
    </div>
  );
}
