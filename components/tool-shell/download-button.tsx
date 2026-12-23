"use client";

import { useToolAnalytics } from "@/components/analytics/tool-analytics-boundary";
import type { ReactNode } from "react";

import type { AnalyticsDownloadKind } from "@/lib/analytics/schema";
import { downloadBlob } from "@/lib/file-tools/download";

import type { ButtonTone } from "@/components/ui/button";

import { ActionButton } from "./action-button";

interface DownloadButtonProps {
  data: string | Blob;
  filename: string;
  mimeType?: string;
  disabled?: boolean;
  label?: ReactNode;
  analyticsKind?: AnalyticsDownloadKind;
  onDownloaded?: () => void;
  tone?: ButtonTone;
  size?: "medium" | "large";
  className?: string;
}

export function DownloadButton({
  data,
  filename,
  mimeType = "text/plain;charset=utf-8",
  disabled = false,
  label = "Download",
  analyticsKind = "text",
  onDownloaded,
  tone = "default",
  size,
  className,
}: DownloadButtonProps) {
  const analytics = useToolAnalytics();
  function download() {
    downloadBlob(
      data instanceof Blob ? data : new Blob([data], { type: mimeType }),
      filename,
    );
    analytics?.download(analyticsKind);
    onDownloaded?.();
  }

  const empty = typeof data === "string" && !data;

  return (
    <ActionButton
      className={className}
      disabled={disabled || empty}
      icon="download"
      onClick={download}
      size={size}
      tone={tone}
    >
      {label}
    </ActionButton>
  );
}
