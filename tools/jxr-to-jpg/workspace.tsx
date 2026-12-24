"use client";

import { useEffect, useRef, useState } from "react";

import {
  ExtractedFiles,
  FilePicker,
  FileResult,
  ProcessingStatus,
} from "@/components/file-tools";
import { ActionButton } from "@/components/tool-shell/action-button";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import { SegmentedControl, Slider } from "@/components/ui/fields";
import { Select } from "@/components/ui/select";
import type { ExtractedFile } from "@/lib/file-tools/attachments";
import { formatFileSize } from "@/lib/file-tools/format";
import type { FileToolResult, FileToolStatus } from "@/lib/file-tools/types";
import { recordToolHistory } from "@/lib/storage/tool-activity";

import {
  ConversionError,
  JxrClient,
  type OpenedPicture,
  type PreviewPixels,
} from "./jxr-client";
import {
  createOutputName,
  describePicture,
  describeProblem,
  getOutputFormat,
  maxFileBytes,
  maxFiles,
  outputFormats,
  type OutputType,
  sliderToStops,
} from "./output";

const previewSide = 1280;
const quality = 0.92;

function getErrorMessage(cause: unknown) {
  return cause instanceof ConversionError
    ? describeProblem(cause.problem, cause.foundType)
    : describeProblem("engine");
}

/** Draws the newest settings and skips the ones in between. */
function usePreview(
  client: JxrClient | undefined,
  brightness: number,
  opaque: boolean,
) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wanted = useRef({ brightness, opaque });
  const drawing = useRef<JxrClient>(undefined);

  useEffect(() => {
    wanted.current = { brightness, opaque };
    if (!client || drawing.current === client) return;
    drawing.current = client;

    function draw({ width, height, data }: PreviewPixels) {
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = width;
      canvas.height = height;
      canvas
        .getContext("2d")
        ?.putImageData(new ImageData(data, width, height), 0, 0);
    }

    async function follow(current: JxrClient) {
      let drawn;
      try {
        while (drawn !== wanted.current && !current.closed) {
          drawn = wanted.current;
          const pixels = await current.preview({
            maxSide: previewSide,
            brightness: sliderToStops(drawn.brightness),
            opaque: drawn.opaque,
          });
          if (!current.closed) draw(pixels);
        }
      } catch {
        // Closed meanwhile. A conversion reports its own problems.
      } finally {
        if (drawing.current === current) drawing.current = undefined;
      }
    }
    void follow(client);
  }, [client, brightness, opaque]);

  return canvasRef;
}

interface Batch {
  readonly files: readonly ExtractedFile[];
  readonly failures: readonly string[];
}

export default function JxrToJpgWorkspace({ slug }: { slug: string }) {
  const [files, setFiles] = useState<readonly File[]>([]);
  const [shown, setShown] = useState<File>();
  const [picture, setPicture] = useState<OpenedPicture>();
  const [readyClient, setReadyClient] = useState<JxrClient>();
  const [brightness, setBrightness] = useState(0);
  const [outputType, setOutputType] = useState<OutputType>("image/jpeg");
  const [result, setResult] = useState<FileToolResult>();
  const [batch, setBatch] = useState<Batch>();
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [message, setMessage] = useState<string>();
  const [converting, setConverting] = useState(false);
  const clientRef = useRef<JxrClient>(undefined);
  const latestRequest = useRef(0);
  const canvasRef = usePreview(
    readyClient,
    brightness,
    outputType === "image/jpeg",
  );

  useEffect(() => () => clientRef.current?.close(), []);

  function startClient() {
    clientRef.current?.close();
    clientRef.current = new JxrClient();
    return clientRef.current;
  }

  function clearResult() {
    setResult(undefined);
    setBatch(undefined);
  }

  function changeSetting(change: () => void) {
    change();
    clearResult();
    if (picture) {
      setStatus("ready");
      setMessage(describePicture(picture.peakNits));
    }
  }

  async function show(file: File) {
    latestRequest.current += 1;
    const request = latestRequest.current;
    clearResult();
    setConverting(false);
    setShown(file);
    setPicture(undefined);
    setReadyClient(undefined);
    setStatus("processing");
    setMessage("Reading the picture.");
    try {
      const client = startClient();
      const opened = await client.open(file);
      if (request !== latestRequest.current) return;
      setPicture(opened);
      setReadyClient(client);
      setStatus("ready");
      setMessage(describePicture(opened.peakNits));
    } catch (cause) {
      if (request !== latestRequest.current) return;
      setStatus("error");
      setMessage(getErrorMessage(cause));
    }
  }

  function clearAll() {
    latestRequest.current += 1;
    clientRef.current?.close();
    clientRef.current = undefined;
    clearResult();
    setConverting(false);
    setFiles([]);
    setShown(undefined);
    setPicture(undefined);
    setReadyClient(undefined);
    setBrightness(0);
    setStatus("idle");
    setMessage(undefined);
  }

  function changeFiles(nextFiles: readonly File[]) {
    const kept = nextFiles.slice(0, maxFiles);
    if (kept.length === 0) return clearAll();
    setFiles(kept);
    clearResult();
    // A newly added picture is what people want to look at.
    const added = kept.find((file) => !files.includes(file));
    if (added) void show(added);
    else if (!shown || !kept.includes(shown)) void show(kept[0]);
  }

  async function convertShown(client: JxrClient, file: File, request: number) {
    const { blob } = await client.convert({
      brightness: sliderToStops(brightness),
      mimeType: outputType,
      quality,
    });
    if (request !== latestRequest.current || !picture) return;
    const dimensions = {
      label: "Dimensions",
      value: `${picture.width} × ${picture.height} px`,
    };
    setResult({
      blob,
      filename: createOutputName(file.name, outputType),
      mimeType: outputType,
      before: [
        dimensions,
        { label: "File size", value: formatFileSize(file.size) },
      ],
      after: [
        dimensions,
        { label: "File size", value: formatFileSize(blob.size) },
      ],
    });
    setStatus("success");
    setMessage("Done. The picture is ready.");
  }

  async function convertAll(
    firstClient: JxrClient,
    last: File,
    request: number,
  ) {
    let client = firstClient;
    const converted: ExtractedFile[] = [];
    const failures: string[] = [];
    const usedNames = new Set<string>();
    // The picture on screen comes last, so that it stays open afterwards.
    const order = [...files.filter((file) => file !== last), last];
    for (const [index, file] of order.entries()) {
      setMessage(`Converting picture ${index + 1} of ${order.length}.`);
      try {
        await client.open(file);
        const { blob } = await client.convert({
          brightness: sliderToStops(brightness),
          mimeType: outputType,
          quality,
        });
        converted.push({
          name: createOutputName(file.name, outputType, usedNames),
          data: new Uint8Array(await blob.arrayBuffer()),
          mimeType: outputType,
          risky: false,
        });
      } catch (cause) {
        if (request !== latestRequest.current) return;
        if (
          cause instanceof ConversionError &&
          ["encode", "engine"].includes(cause.problem)
        ) {
          throw cause;
        }
        failures.push(`${file.name}: ${getErrorMessage(cause)}`);
        if (client.closed) client = startClient();
      }
      if (request !== latestRequest.current) return;
    }
    if (client !== firstClient) setReadyClient(client);
    setBatch({ files: converted, failures });
    setStatus(converted.length > 0 ? "success" : "error");
    setMessage(
      converted.length > 0
        ? `${converted.length} of ${order.length} pictures converted.`
        : "None of the pictures could be converted. The reasons are below.",
    );
  }

  async function convert() {
    const client = clientRef.current;
    if (!client || !shown || converting) return;
    latestRequest.current += 1;
    const request = latestRequest.current;
    clearResult();
    setConverting(true);
    setStatus("processing");
    setMessage("Converting the picture.");
    try {
      if (files.length > 1) await convertAll(client, shown, request);
      else await convertShown(client, shown, request);
      if (request !== latestRequest.current) return;
      recordToolHistory(slug, "processed", { sensitive: false });
    } catch (cause) {
      if (request !== latestRequest.current) return;
      setStatus("error");
      setMessage(getErrorMessage(cause));
    }
    setConverting(false);
  }

  const format = getOutputFormat(outputType);
  const busy = status === "processing";

  return (
    <div>
      <FilePicker
        description="An HDR screenshot that ends in .jxr, or a .wdp or .hdp photo."
        disabled={busy}
        expectedOutput="A normal JPG, PNG or WebP that looks right on every screen."
        files={files}
        label="Choose JXR files or drop them here"
        maxSizeBytes={maxFileBytes}
        multiple
        onFilesChange={changeFiles}
      />
      {files.length === maxFiles ? (
        <p className="mt-3 px-1 text-sm leading-6 text-ink-muted">
          {maxFiles} pictures is the most at a time. Convert these first, then
          add the rest.
        </p>
      ) : null}
      <ProcessingStatus message={message} status={status} />

      {files.length > 1 && shown ? (
        <Select
          className="mt-6"
          disabled={busy}
          id="jxr-shown-file"
          label="Picture in the preview"
          onChange={(value) => void show(files[Number(value)])}
          options={files.map((file, index) => ({
            value: String(index),
            label: file.name,
          }))}
          value={String(files.indexOf(shown))}
        />
      ) : null}

      {picture && shown ? (
        <div className="editor-layout mt-6">
          <section aria-labelledby="jxr-preview-title">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="content-title" id="jxr-preview-title">
                Preview
              </h2>
              <p className="text-sm text-ink-muted">
                {picture.width} × {picture.height} px
              </p>
            </div>
            <div
              aria-label={`Preview of ${shown.name} as a normal picture`}
              className="mt-3 preview-frame"
              role="img"
            >
              <canvas
                className="h-auto max-h-112 max-w-full object-contain"
                ref={canvasRef}
              />
            </div>
          </section>
          <section aria-labelledby="jxr-settings-title" className="inset-panel">
            <h2 className="content-title" id="jxr-settings-title">
              Settings
            </h2>
            <Slider
              className="mt-4"
              disabled={converting}
              help={`0 is the automatic setting. Move left to bring back detail in bright areas.${
                files.length > 1 ? " It applies to all pictures." : ""
              }`}
              id="jxr-brightness"
              label="Brightness"
              max={100}
              min={-100}
              onChange={(value) => changeSetting(() => setBrightness(value))}
              step={5}
              value={brightness}
            />
            <SegmentedControl
              className="mt-5"
              disabled={converting}
              label="Save as"
              onChange={(value) => changeSetting(() => setOutputType(value))}
              options={outputFormats}
              value={outputType}
            />
            <div className="action-bar">
              <ToolActions label="Conversion actions">
                {converting ? (
                  <ActionButton
                    icon="x"
                    onClick={() => void show(shown)}
                    tone="quiet"
                  >
                    Cancel
                  </ActionButton>
                ) : (
                  <ActionButton onClick={() => void convert()} tone="primary">
                    {files.length > 1
                      ? `Convert ${files.length} pictures`
                      : `Convert to ${format.label}`}
                  </ActionButton>
                )}
                <ClearButton onClear={clearAll} />
              </ToolActions>
            </div>
          </section>
        </div>
      ) : null}

      {result ? (
        <FileResult
          analyticsKind="image"
          onClear={clearAll}
          onDownloaded={() =>
            recordToolHistory(slug, "downloaded", { sensitive: false })
          }
          result={result}
        />
      ) : null}
      {batch ? (
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6">
          {batch.failures.length > 0 ? (
            <ToolNotice title="Not converted" tone="warning">
              <ul className="grid gap-1 wrap-anywhere">
                {batch.failures.map((failure, index) => (
                  <li key={index}>{failure}</li>
                ))}
              </ul>
            </ToolNotice>
          ) : null}
          <ExtractedFiles
            files={batch.files}
            id="jxr-files-title"
            title="Converted pictures"
            zipFilename="converted-pictures.zip"
          />
        </div>
      ) : null}
    </div>
  );
}
