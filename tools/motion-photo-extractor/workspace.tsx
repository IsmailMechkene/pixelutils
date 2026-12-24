"use client";

/* eslint-disable jsx-a11y/media-has-caption -- The video is the visitor's own, and it has no captions. */

import { useEffect, useRef, useState } from "react";

import { useToolAnalytics } from "@/components/analytics/tool-analytics-boundary";
import { FilePicker, ProcessingStatus } from "@/components/file-tools";
import { ActionButton } from "@/components/tool-shell/action-button";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { DownloadButton } from "@/components/tool-shell/download-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import { downloadBlob } from "@/lib/file-tools/download";
import { formatFileSize } from "@/lib/file-tools/format";
import type { FileToolStatus } from "@/lib/file-tools/types";

import {
  createZip,
  extractMotionPhoto,
  maxPhotoBytes,
  maxPhotos,
  MotionPhotoError,
  type MotionPhoto,
  type NamedBlob,
} from "./logic";

interface Outcome {
  readonly file: File;
  readonly result?: MotionPhoto;
  readonly error?: string;
}

async function openPhoto(file: File): Promise<Outcome> {
  try {
    return { file, result: await extractMotionPhoto(file, file.name) };
  } catch (cause) {
    return {
      file,
      error:
        cause instanceof MotionPhotoError
          ? cause.message
          : "This photo could not be read. Copy it to your device again and retry.",
    };
  }
}

function VideoPreview({ video, name }: { video: Blob; name: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const url = URL.createObjectURL(video);
    if (videoRef.current) videoRef.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [video]);

  if (failed) {
    return (
      <p className="mt-3 text-sm leading-6 text-ink-muted">
        Your browser cannot show this video, probably because it is in H.265.
        The download is still fine. VLC and most phones play it.
      </p>
    );
  }
  return (
    <video
      aria-label={`Video from ${name}`}
      className="mt-3 aspect-video max-h-112 w-full rounded-field bg-black"
      controls
      onError={() => setFailed(true)}
      playsInline
      preload="metadata"
      ref={videoRef}
    />
  );
}

function OutcomeItem({
  outcome: { file, result, error },
  isOnly,
}: {
  outcome: Outcome;
  isOnly: boolean;
}) {
  const [isOpen, setIsOpen] = useState(isOnly);
  return (
    <li className="rounded-control bg-canvas p-4">
      <p className="text-base font-medium wrap-anywhere">{file.name}</p>
      {result ? (
        <>
          <p className="mt-0.5 text-sm text-ink-muted">
            Video {formatFileSize(result.video.size)}
            {result.photo
              ? ` · Photo without video ${formatFileSize(result.photo.size)}`
              : " · The photo could not be separated, so keep the original"}
          </p>
          {isOpen ? (
            <VideoPreview name={file.name} video={result.video} />
          ) : null}
          <div className="mt-3">
            <ToolActions label={`Downloads for ${file.name}`}>
              <DownloadButton
                analyticsKind="video"
                data={result.video}
                filename={result.videoName}
                label="Download video"
                tone={isOnly ? "primary" : "default"}
              />
              {result.photo ? (
                <DownloadButton
                  analyticsKind="image"
                  data={result.photo}
                  filename={result.photoName}
                  label="Download photo"
                  size={isOnly ? "large" : undefined}
                />
              ) : null}
              {isOnly ? null : (
                <ActionButton
                  aria-expanded={isOpen}
                  onClick={() => setIsOpen(!isOpen)}
                  tone="quiet"
                >
                  {isOpen ? "Hide video" : "Show video"}
                </ActionButton>
              )}
            </ToolActions>
          </div>
        </>
      ) : (
        <p className="mt-1 text-sm leading-6 text-danger">{error}</p>
      )}
    </li>
  );
}

function getStatusMessage(outcomes: readonly Outcome[]) {
  const found = outcomes.filter((outcome) => outcome.result).length;
  if (outcomes.length === 1) {
    return found ? "Found the video. You can watch it below." : undefined;
  }
  return `Found a video in ${found} of ${outcomes.length} photos.`;
}

// Photos are private, so this tool never records local history.
export default function MotionPhotoExtractorWorkspace() {
  const [outcomes, setOutcomes] = useState<readonly Outcome[]>([]);
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [message, setMessage] = useState<string>();
  const [progress, setProgress] = useState<number>();
  const [isPacking, setIsPacking] = useState(false);
  const [zipError, setZipError] = useState("");
  const latestRequest = useRef(0);
  const analytics = useToolAnalytics();

  function clear() {
    latestRequest.current += 1;
    setOutcomes([]);
    setStatus("idle");
    setMessage(undefined);
    setZipError("");
    setIsPacking(false);
  }

  async function addFiles(files: readonly File[]) {
    if (files.length === 0) return;
    latestRequest.current += 1;
    const request = latestRequest.current;
    const accepted = files.slice(0, maxPhotos - outcomes.length);
    const next = [...outcomes];
    setZipError("");
    setIsPacking(false);
    setStatus("processing");
    // One after the other, so that only one photo at a time is in memory.
    for (const [index, file] of accepted.entries()) {
      setMessage(`Reading ${file.name}…`);
      setProgress(
        accepted.length > 2 ? (index / accepted.length) * 100 : undefined,
      );
      const outcome = await openPhoto(file);
      if (request !== latestRequest.current) return;
      next.push(outcome);
      setOutcomes([...next]);
    }
    setProgress(undefined);
    const hasResult = next.some((outcome) => outcome.result);
    const left = files.length - accepted.length;
    setMessage(
      [
        hasResult
          ? getStatusMessage(next)
          : next.length === 1
            ? next[0].error
            : "None of these photos holds a video. The reasons are below.",
        left > 0
          ? `Only ${maxPhotos} photos fit at once, so ${left} were left out.`
          : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
    setStatus(hasResult ? "success" : "error");
  }

  async function downloadAll(withPhotos: boolean) {
    const items = outcomes.flatMap(({ result }): NamedBlob[] =>
      result
        ? [
            { name: result.videoName, blob: result.video },
            ...(withPhotos && result.photo
              ? [{ name: result.photoName, blob: result.photo }]
              : []),
          ]
        : [],
    );
    const request = latestRequest.current;
    setZipError("");
    setIsPacking(true);
    try {
      const zip = await createZip(items);
      if (request !== latestRequest.current) return;
      downloadBlob(zip, "motion-photos.zip");
      analytics?.download("video");
    } catch (cause) {
      if (request !== latestRequest.current) return;
      setZipError(
        cause instanceof MotionPhotoError
          ? cause.message
          : "The ZIP could not be made, probably because there is not enough memory. Choose fewer photos, or download them one by one.",
      );
    }
    setIsPacking(false);
  }

  const found = outcomes.filter((outcome) => outcome.result).length;
  const isProcessing = status === "processing";
  const isOnly = outcomes.length === 1;

  return (
    <div>
      <FilePicker
        description="Photos from a Samsung, Google Pixel or other Android phone (.jpg, .heic). You can choose several."
        disabled={isProcessing || isPacking}
        expectedOutput="The video as MP4, and the photo without it."
        files={outcomes.map((outcome) => outcome.file)}
        label="Choose motion photos or drop them here"
        maxSizeBytes={maxPhotoBytes}
        multiple
        onFilesChange={(files) => void addFiles(files.slice(outcomes.length))}
        showList={false}
      />
      <ProcessingStatus message={message} progress={progress} status={status} />

      {outcomes.length > 0 && (found > 0 || !isOnly) ? (
        <section aria-labelledby="motion-photo-results" className="mt-6">
          <h2 className="content-title" id="motion-photo-results">
            {isOnly ? "Your video and photo" : "Your videos and photos"}
          </h2>
          <ul className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-2">
            {outcomes.map((outcome, index) => (
              <OutcomeItem
                isOnly={isOnly}
                key={`${index}-${isOnly}`}
                outcome={outcome}
              />
            ))}
          </ul>
        </section>
      ) : null}
      {zipError ? (
        <div className="mt-4" role="alert">
          <ToolNotice title="No ZIP was made" tone="danger">
            {zipError}
          </ToolNotice>
        </div>
      ) : null}
      {outcomes.length > 0 && !isProcessing ? (
        <div className="mt-6">
          <ToolActions label="Motion photo actions">
            {found > 1 ? (
              <>
                <ActionButton
                  icon="download"
                  loading={isPacking}
                  onClick={() => void downloadAll(true)}
                  tone="primary"
                >
                  Download all (ZIP)
                </ActionButton>
                <ActionButton
                  disabled={isPacking}
                  icon="download"
                  onClick={() => void downloadAll(false)}
                >
                  Videos only (ZIP)
                </ActionButton>
              </>
            ) : null}
            <ClearButton disabled={isPacking} onClear={clear} />
          </ToolActions>
        </div>
      ) : null}
    </div>
  );
}
