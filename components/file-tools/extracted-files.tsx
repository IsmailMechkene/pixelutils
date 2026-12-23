"use client";

import { useMemo } from "react";

import { DownloadButton } from "@/components/tool-shell/download-button";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import type { ExtractedFile } from "@/lib/file-tools/attachments";
import { formatFileSize } from "@/lib/file-tools/format";
import { createStoredZip } from "@/lib/file-tools/zip";

interface ExtractedFilesProps {
  id: string;
  title: string;
  files: readonly ExtractedFile[];
  zipFilename: string;
}

/** Files found inside another file: a warning when needed, a list, and a ZIP. */
export function ExtractedFiles({
  id,
  title,
  files,
  zipFilename,
}: ExtractedFilesProps) {
  const zip = useMemo(
    () =>
      files.length > 1
        ? new Blob([createStoredZip(files)], { type: "application/zip" })
        : undefined,
    [files],
  );
  if (files.length === 0) return null;

  return (
    <>
      {files.some((item) => item.risky) ? (
        <ToolNotice title="Check before you open" tone="warning">
          At least one file can run programs or scripts. Only open it if you
          expected it and trust the sender.
        </ToolNotice>
      ) : null}
      <section aria-labelledby={id}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="content-title" id={id}>
            {title}
          </h2>
          {zip ? (
            <DownloadButton
              analyticsKind="document"
              data={zip}
              filename={zipFilename}
              label="Download all (ZIP)"
              mimeType="application/zip"
              tone="primary"
            />
          ) : null}
        </div>
        <ul className="mt-3 grid gap-2">
          {files.map((item) => (
            <li
              className="flex flex-wrap items-center justify-between gap-3 rounded-control bg-canvas p-3 pl-4"
              key={item.name}
            >
              <div className="min-w-0">
                <p className="text-base font-medium wrap-anywhere">
                  {item.name}
                </p>
                <p className="mt-0.5 text-sm text-ink-muted">
                  {formatFileSize(item.data.length)}
                  {item.risky ? " · Can run programs" : ""}
                </p>
              </div>
              <DownloadButton
                analyticsKind="document"
                data={new Blob([item.data], { type: item.mimeType })}
                filename={item.name}
                label={
                  <>
                    Download<span className="sr-only"> {item.name}</span>
                  </>
                }
                tone={files.length === 1 ? "primary" : "default"}
              />
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
