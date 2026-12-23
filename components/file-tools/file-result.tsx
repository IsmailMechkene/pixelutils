"use client";

/* eslint-disable @next/next/no-img-element -- The preview is a local object URL, not a network image. */
/* eslint-disable jsx-a11y/media-has-caption -- The media is the visitor's own file, and it has no captions. */

import { useEffect, useRef, useState } from "react";

import { DownloadButton } from "@/components/tool-shell/download-button";
import { IconButton } from "@/components/ui/button";
import type { AnalyticsDownloadKind } from "@/lib/analytics/schema";
import { formatFileSize } from "@/lib/file-tools/format";
import type { FileToolInfoRow, FileToolResult } from "@/lib/file-tools/types";

interface FileResultProps {
  result: FileToolResult;
  onClear?: () => void;
  analyticsKind?: AnalyticsDownloadKind;
  onDownloaded?: () => void;
  /** Object URL of the finished image, video or sound. */
  previewUrl?: string;
}

const audioTypes: Readonly<Record<string, string>> = {
  "audio/mpeg": "MP3",
  "audio/mp4": "M4A",
  "audio/wav": "WAV",
};

function formatOutputType(mimeType: string) {
  if (mimeType === "application/pdf") return "PDF";
  if (audioTypes[mimeType]) return audioTypes[mimeType];
  if (mimeType.startsWith("image/")) {
    return mimeType.slice("image/".length).toUpperCase().replace("JPEG", "JPG");
  }
  if (mimeType.startsWith("video/")) {
    return mimeType.slice("video/".length).toUpperCase();
  }
  return mimeType;
}

function InformationList({
  heading,
  rows,
}: {
  heading: string;
  rows: readonly FileToolInfoRow[];
}) {
  return (
    <section
      aria-label={heading}
      className="min-w-0 rounded-field border border-feature-line p-4"
    >
      <h3 className="text-sm text-feature-muted">{heading}</h3>
      <dl className="mt-3 grid gap-2 text-sm">
        {rows.map((row) => (
          <div
            className="flex items-baseline justify-between gap-4"
            key={row.label}
          >
            <dt className="shrink-0 text-feature-muted">{row.label}</dt>
            <dd className="min-w-0 text-right font-medium wrap-anywhere">
              {row.value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Lets people check the result. Hidden when the browser cannot show it. */
function ResultPreview({ mimeType, url }: { mimeType: string; url: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;
  const onError = () => setFailed(true);
  if (mimeType.startsWith("audio/")) {
    return (
      <audio
        aria-label="The finished recording"
        className="mb-5 w-full"
        controls
        onError={onError}
        preload="metadata"
        src={url}
      />
    );
  }
  if (mimeType.startsWith("video/")) {
    return (
      <video
        aria-label="The finished video"
        className="mb-5 aspect-video max-h-112 w-full rounded-field bg-black"
        controls
        onError={onError}
        playsInline
        preload="metadata"
        src={url}
      />
    );
  }
  return (
    <img
      alt="The finished result"
      className="mb-5 max-h-112 min-h-40 w-full rounded-field bg-white object-contain p-2"
      onError={onError}
      src={url}
    />
  );
}

export function FileResult({
  result,
  onClear,
  analyticsKind = "document",
  onDownloaded,
  previewUrl,
}: FileResultProps) {
  const sectionRef = useRef<HTMLElement>(null);

  // On a phone the result lands below the controls, out of sight.
  useEffect(() => {
    sectionRef.current?.scrollIntoView({ block: "nearest" });
  }, [result]);

  const hasOutputSize = result.after?.some((row) =>
    row.label.toLowerCase().includes("size"),
  );
  const outputRows: readonly FileToolInfoRow[] = [
    { label: "Format", value: formatOutputType(result.mimeType) },
    ...(result.after ?? []),
    ...(hasOutputSize
      ? []
      : [{ label: "File size", value: formatFileSize(result.blob.size) }]),
  ];

  return (
    <section
      aria-labelledby="file-result-title"
      className="feature-card mt-6 scroll-mb-28 p-5 sm:p-8 lg:scroll-mb-8"
      ref={sectionRef}
    >
      {previewUrl ? (
        <ResultPreview
          key={previewUrl}
          mimeType={result.mimeType}
          url={previewUrl}
        />
      ) : null}
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div className="min-w-0">
          <h2 className="content-title text-feature-ink" id="file-result-title">
            Your {formatOutputType(result.mimeType)} is ready
          </h2>
          {result.summary ? (
            <p className="mt-2 max-w-xl text-sm leading-6 text-feature-muted">
              {result.summary}
            </p>
          ) : null}
        </div>
        <div
          aria-label="Result actions"
          className="flex w-full gap-2 sm:w-auto"
          role="group"
        >
          <DownloadButton
            analyticsKind={analyticsKind}
            className="flex-1"
            data={result.blob}
            filename={result.filename}
            label={`Download ${formatOutputType(result.mimeType)}`}
            mimeType={result.mimeType}
            onDownloaded={onDownloaded}
            size="large"
            tone="mint"
          />
          {onClear ? (
            <IconButton
              className="size-13"
              icon="x"
              label="Clear result"
              onClick={onClear}
              tone="white"
            />
          ) : null}
        </div>
      </div>
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {result.before?.length ? (
          <InformationList heading="Before" rows={result.before} />
        ) : null}
        <InformationList heading="After" rows={outputRows} />
      </div>
    </section>
  );
}
