"use client";

/* eslint-disable @next/next/no-img-element -- previews use local object URLs only. */

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { FilePicker, ProcessingStatus } from "@/components/file-tools";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { buttonClass } from "@/components/ui/button";
import { formatFileSize } from "@/lib/file-tools/format";
import { createObjectUrlHandle } from "@/lib/file-tools/object-url";
import type { FileToolStatus } from "@/lib/file-tools/types";
import { recordToolHistory } from "@/lib/storage/tool-activity";

import {
  getSupportedImageMime,
  imageCompressorAccept,
  maxImageCompressorBytes,
  type SupportedImageMime,
} from "../image-compressor/logic";
import { inspectImageMetadata, type MetadataField } from "./logic";

type Inspection = {
  readonly mimeType: SupportedImageMime;
  readonly fields: readonly MetadataField[];
};

export default function ImageMetadataViewerWorkspace({
  slug,
}: {
  slug: string;
}) {
  const [file, setFile] = useState<File>();
  const [sourceUrl, setSourceUrl] = useState<string>();
  const [inspection, setInspection] = useState<Inspection>();
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [error, setError] = useState("");
  const sourceHandle = useRef(createObjectUrlHandle());

  useEffect(() => () => sourceHandle.current.dispose(), []);

  function clearAll() {
    sourceHandle.current.replace();
    setFile(undefined);
    setSourceUrl(undefined);
    setInspection(undefined);
    setError("");
    setStatus("idle");
  }

  async function inspectFile(files: readonly File[]) {
    const nextFile = files[0];
    if (!nextFile) return clearAll();
    const mimeType = getSupportedImageMime(nextFile);
    sourceHandle.current.replace();
    setFile(nextFile);
    setSourceUrl(undefined);
    setInspection(undefined);
    setError("");
    if (!mimeType) {
      setError("Choose a PNG, JPG, JPEG, or WebP image.");
      setStatus("error");
      return;
    }
    setStatus("processing");
    try {
      const data = new Uint8Array(await nextFile.arrayBuffer());
      setInspection({ mimeType, fields: inspectImageMetadata(data, mimeType) });
      setSourceUrl(sourceHandle.current.replace(nextFile));
      setStatus("success");
      recordToolHistory(slug, "processed", { sensitive: false });
    } catch {
      setError(
        "The image metadata could not be read. Choose a valid image and try again.",
      );
      setStatus("error");
    }
  }

  const groups: MetadataField["group"][] = ["EXIF", "Location", "Other"];

  return (
    <div>
      <FilePicker
        accept={imageCompressorAccept}
        description="PNG, JPG, JPEG, or WebP images."
        disabled={status === "processing"}
        expectedOutput="A local report of readable camera, location, and embedded metadata."
        files={file ? [file] : []}
        label="Choose an image or drop it here"
        maxSizeBytes={maxImageCompressorBytes}
        onFilesChange={inspectFile}
      />
      <ProcessingStatus message={error || undefined} status={status} />

      {file && inspection && sourceUrl ? (
        <div className="editor-layout mt-6">
          <section aria-labelledby="metadata-viewer-source-title">
            <h2 className="content-title" id="metadata-viewer-source-title">
              Source image
            </h2>
            <p className="mt-1 text-sm wrap-anywhere text-ink-muted">
              {file.name} ·{" "}
              {inspection.mimeType.replace("image/", "").toUpperCase()} ·{" "}
              {formatFileSize(file.size)}
            </p>
            <div className="mt-3 preview-frame">
              <img
                alt={`Source preview of ${file.name}`}
                className="max-h-96 max-w-full object-contain"
                src={sourceUrl}
              />
            </div>
          </section>
          <section
            aria-labelledby="metadata-results-title"
            className="inset-panel"
          >
            <h2 className="content-title" id="metadata-results-title">
              Readable metadata
            </h2>
            {inspection.fields.length ? (
              <div className="mt-4 grid gap-4">
                {groups.map((group) => {
                  const fields = inspection.fields.filter(
                    (field) => field.group === group,
                  );
                  return fields.length ? (
                    <section key={group}>
                      <h3 className="mono-label text-ink-subtle">{group}</h3>
                      <dl className="mt-2 grid gap-2">
                        {fields.map((field) => (
                          <div
                            className="rounded-control bg-panel px-4 py-2.5"
                            key={`${field.label}-${field.value}`}
                          >
                            <dt className="text-sm text-ink-muted">
                              {field.label}
                            </dt>
                            <dd className="mt-0.5 text-base font-medium wrap-anywhere">
                              {field.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </section>
                  ) : null;
                })}
              </div>
            ) : (
              <p className="mt-3 text-sm leading-6 text-ink-muted">
                No readable optional metadata fields were found in the supported
                image blocks.
              </p>
            )}
            <div className="mt-6 grid gap-2">
              <Link
                className={buttonClass("primary")}
                href="/tools/remove-image-metadata"
              >
                Remove this metadata
              </Link>
              <ToolActions label="Metadata viewer actions">
                <ClearButton onClear={clearAll} />
              </ToolActions>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
