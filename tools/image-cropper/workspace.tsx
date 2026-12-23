"use client";

/* eslint-disable @next/next/no-img-element -- previews use local object URLs only. */

import ReactCrop, {
  centerCrop,
  makeAspectCrop,
  type PercentCrop,
} from "react-image-crop";
import "react-image-crop/dist/ReactCrop.css";
import { useEffect, useRef, useState } from "react";

import {
  FilePicker,
  FileResult,
  ProcessingStatus,
} from "@/components/file-tools";
import { ActionButton } from "@/components/tool-shell/action-button";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { Slider } from "@/components/ui/fields";
import { Button } from "@/components/ui/button";
import { formatFileSize } from "@/lib/file-tools/format";
import { createObjectUrlHandle } from "@/lib/file-tools/object-url";
import type { FileToolResult, FileToolStatus } from "@/lib/file-tools/types";
import { recordToolHistory } from "@/lib/storage/tool-activity";

import {
  getSupportedImageMime,
  imageCompressorAccept,
  maxImageCompressorBytes,
  type SupportedImageMime,
} from "../image-compressor/logic";
import {
  cropAspectPresets,
  getCropAspect,
  getCroppedFilename,
  normalizeCropArea,
  type CropArea,
  type CropAspectPreset,
} from "./logic";

type WorkerMessage =
  | { type: "inspected"; id: number; width: number; height: number }
  | { type: "result"; id: number; blob: Blob }
  | { type: "error"; id: number; message: string };

type ImageDetails = {
  readonly width: number;
  readonly height: number;
  readonly mimeType: SupportedImageMime;
};

function getExtension(mimeType: SupportedImageMime) {
  return mimeType === "image/jpeg" ? "jpg" : mimeType.slice("image/".length);
}

function getInitialCrop(
  image: HTMLImageElement,
  preset: CropAspectPreset,
): PercentCrop {
  const aspect = getCropAspect(preset);
  if (!aspect) return { unit: "%", x: 5, y: 5, width: 90, height: 90 };
  return centerCrop(
    makeAspectCrop({ unit: "%", width: 90 }, aspect, image.width, image.height),
    image.width,
    image.height,
  );
}

export default function ImageCropperWorkspace({ slug }: { slug: string }) {
  const [file, setFile] = useState<File>();
  const [details, setDetails] = useState<ImageDetails>();
  const [sourceUrl, setSourceUrl] = useState<string>();
  const [outputUrl, setOutputUrl] = useState<string>();
  const [result, setResult] = useState<FileToolResult>();
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [error, setError] = useState("");
  const [crop, setCrop] = useState<PercentCrop>();
  const [preset, setPreset] = useState<CropAspectPreset>("free");
  const [cropArea, setCropArea] = useState<CropArea>();
  const [quality, setQuality] = useState(82);
  const sourceHandle = useRef(createObjectUrlHandle());
  const outputHandle = useRef(createObjectUrlHandle());
  const workerRef = useRef<Worker | undefined>(undefined);
  const requestId = useRef(0);
  const imageRef = useRef<HTMLImageElement | undefined>(undefined);

  useEffect(
    () => () => {
      workerRef.current?.terminate();
      sourceHandle.current.dispose();
      outputHandle.current.dispose();
    },
    [],
  );

  function clearResult() {
    outputHandle.current.replace();
    setOutputUrl(undefined);
    setResult(undefined);
  }

  function clearAll() {
    requestId.current += 1;
    workerRef.current?.terminate();
    workerRef.current = undefined;
    sourceHandle.current.replace();
    outputHandle.current.replace();
    setFile(undefined);
    setDetails(undefined);
    setSourceUrl(undefined);
    setOutputUrl(undefined);
    setResult(undefined);
    setError("");
    setStatus("idle");
    setCrop(undefined);
    setPreset("free");
    setCropArea(undefined);
  }

  function resetCrop() {
    if (imageRef.current) setCrop(getInitialCrop(imageRef.current, preset));
    clearResult();
  }

  function selectFile(files: readonly File[]) {
    if (!files.length) return clearAll();
    const [nextFile] = files;
    const mimeType = getSupportedImageMime(nextFile);
    requestId.current += 1;
    const id = requestId.current;
    workerRef.current?.terminate();
    workerRef.current = undefined;
    sourceHandle.current.replace();
    clearResult();
    setFile(nextFile);
    setDetails(undefined);
    setSourceUrl(undefined);
    setError("");
    setStatus("processing");
    setCrop(undefined);
    setPreset("free");
    setCropArea(undefined);

    if (!mimeType) {
      setError("Choose a PNG, JPG, JPEG, or WebP image.");
      setStatus("error");
      return;
    }

    try {
      const worker = new Worker(
        new URL(
          "../image-converter/image-converter.worker.ts",
          import.meta.url,
        ),
      );
      workerRef.current = worker;
      worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
        const message = event.data;
        if (message.id !== id || workerRef.current !== worker) return;
        worker.terminate();
        workerRef.current = undefined;
        if (message.type === "error") {
          setError(message.message);
          setStatus("error");
          return;
        }
        if (message.type !== "inspected") return;
        setDetails({ width: message.width, height: message.height, mimeType });
        setSourceUrl(sourceHandle.current.replace(nextFile));
        setStatus("ready");
      };
      worker.onerror = () => {
        if (workerRef.current !== worker) return;
        worker.terminate();
        workerRef.current = undefined;
        setError("The image could not be inspected. Please try again.");
        setStatus("error");
      };
      worker.postMessage({ type: "inspect", id, file: nextFile, mimeType });
    } catch {
      setError(
        "This browser cannot inspect images locally. Try a current browser.",
      );
      setStatus("error");
    }
  }

  function cropImage() {
    if (!file || !details || !cropArea) return;
    const normalizedCrop = normalizeCropArea(cropArea, details);
    if (!normalizedCrop) {
      setError("Adjust the crop area before exporting.");
      setStatus("error");
      return;
    }
    clearResult();
    setError("");
    setStatus("processing");
    requestId.current += 1;
    const id = requestId.current;
    try {
      const worker = new Worker(
        new URL(
          "../image-converter/image-converter.worker.ts",
          import.meta.url,
        ),
      );
      workerRef.current = worker;
      worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
        const message = event.data;
        if (message.id !== id || workerRef.current !== worker) return;
        worker.terminate();
        workerRef.current = undefined;
        if (message.type === "error") {
          setError(message.message);
          setStatus("error");
          return;
        }
        if (message.type !== "result") return;
        setOutputUrl(outputHandle.current.replace(message.blob));
        setResult({
          blob: message.blob,
          filename: getCroppedFilename(
            file.name,
            getExtension(details.mimeType),
          ),
          mimeType: details.mimeType,
          summary: `Cropped to ${normalizedCrop.width} × ${normalizedCrop.height} px.`,
          before: [
            {
              label: "Dimensions",
              value: `${details.width} × ${details.height} px`,
            },
            { label: "File size", value: formatFileSize(file.size) },
          ],
          after: [
            {
              label: "Dimensions",
              value: `${normalizedCrop.width} × ${normalizedCrop.height} px`,
            },
            { label: "File size", value: formatFileSize(message.blob.size) },
          ],
        });
        setStatus("success");
        recordToolHistory(slug, "processed", { sensitive: false });
      };
      worker.onerror = () => {
        if (workerRef.current !== worker) return;
        worker.terminate();
        workerRef.current = undefined;
        setError("The image cropper stopped unexpectedly. Please try again.");
        setStatus("error");
      };
      worker.postMessage({
        type: "crop",
        id,
        file,
        outputType: details.mimeType,
        quality,
        background: "#ffffff",
        crop: normalizedCrop,
      });
    } catch {
      setError(
        "This browser cannot start local image cropping. Try a current browser.",
      );
      setStatus("error");
    }
  }

  const lossy =
    details?.mimeType === "image/jpeg" || details?.mimeType === "image/webp";

  return (
    <div>
      <FilePicker
        accept={imageCompressorAccept}
        description="PNG, JPG, JPEG, or WebP images."
        disabled={status === "processing"}
        files={file ? [file] : []}
        label="Choose an image or drop it here"
        maxSizeBytes={maxImageCompressorBytes}
        onFilesChange={selectFile}
        expectedOutput="A cropped image in your selected format."
      />
      <ProcessingStatus message={error || undefined} status={status} />

      {file && details && sourceUrl ? (
        <div className="editor-layout mt-6">
          <section aria-labelledby="crop-preview-title">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="content-title" id="crop-preview-title">
                  Crop image
                </h2>
                <p className="mt-1 text-sm text-ink-muted">
                  {details.width} × {details.height} px ·{" "}
                  {formatFileSize(file.size)}
                </p>
              </div>
              {cropArea ? (
                <p className="text-sm font-medium" aria-live="polite">
                  Output: {cropArea.width} × {cropArea.height} px
                </p>
              ) : null}
            </div>
            <div className="mt-3 preview-frame">
              <ReactCrop
                aspect={getCropAspect(preset)}
                crop={crop}
                keepSelection
                onChange={(_, percentCrop) => {
                  setCrop(percentCrop);
                  clearResult();
                }}
                onComplete={(_, percentCrop) => {
                  if (!details) return;
                  setCropArea({
                    x: (percentCrop.x / 100) * details.width,
                    y: (percentCrop.y / 100) * details.height,
                    width: (percentCrop.width / 100) * details.width,
                    height: (percentCrop.height / 100) * details.height,
                  });
                }}
                ruleOfThirds
              >
                <img
                  alt={`Crop preview of ${file.name}`}
                  className="max-h-120 max-w-full object-contain"
                  onLoad={(event) => {
                    imageRef.current = event.currentTarget;
                    setCrop(getInitialCrop(event.currentTarget, preset));
                  }}
                  src={sourceUrl}
                />
              </ReactCrop>
            </div>
            <p className="field-help">
              Drag the frame or its handles. With a keyboard, use the arrow
              keys.
            </p>
          </section>

          <section
            aria-labelledby="crop-settings-title"
            className="inset-panel"
          >
            <h2 className="content-title" id="crop-settings-title">
              Crop settings
            </h2>
            <fieldset className="mt-4">
              <legend className="field-label mb-2">Aspect ratio</legend>
              <div className="grid grid-cols-3 gap-2">
                {cropAspectPresets.map((option) => (
                  <Button
                    aria-pressed={preset === option.value}
                    className="px-2"
                    key={option.value}
                    onClick={() => {
                      setPreset(option.value);
                      if (imageRef.current) {
                        setCrop(getInitialCrop(imageRef.current, option.value));
                      }
                      clearResult();
                    }}
                    tone={preset === option.value ? "mint" : "panel"}
                  >
                    {option.label}
                  </Button>
                ))}
              </div>
            </fieldset>
            {lossy ? (
              <Slider
                className="mt-5"
                label="Quality"
                max={100}
                min={40}
                onChange={(value) => {
                  setQuality(value);
                  clearResult();
                }}
                suffix="%"
                value={quality}
              />
            ) : null}
            <div className="action-bar">
              <ToolActions label="Crop actions">
                {status === "processing" ? (
                  <ActionButton
                    icon="x"
                    onClick={() => {
                      requestId.current += 1;
                      workerRef.current?.terminate();
                      workerRef.current = undefined;
                      setStatus("ready");
                    }}
                    tone="quiet"
                  >
                    Cancel
                  </ActionButton>
                ) : (
                  <ActionButton onClick={cropImage} tone="primary">
                    Crop image
                  </ActionButton>
                )}
                <ActionButton collapse icon="rotate-ccw" onClick={resetCrop}>
                  Reset crop
                </ActionButton>
                <ClearButton disabled={!file} onClear={clearAll} />
              </ToolActions>
            </div>
            <p className="field-help mt-4">
              The new file may not keep camera details or location.
            </p>
          </section>
        </div>
      ) : null}

      {result ? (
        <FileResult
          previewUrl={outputUrl}
          analyticsKind="image"
          onClear={clearAll}
          onDownloaded={() =>
            recordToolHistory(slug, "downloaded", { sensitive: false })
          }
          result={result}
        />
      ) : null}
    </div>
  );
}
