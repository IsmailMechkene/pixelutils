"use client";

import { useEffect, useRef, useState } from "react";
import type { AnalyticsCopyTarget } from "@/lib/analytics/schema";
import { showToast } from "@/lib/ui/toast";

import type { ButtonTone } from "@/components/ui/button";

import { ActionButton } from "./action-button";
import { useToolAnalytics } from "@/components/analytics/tool-analytics-boundary";

interface CopyButtonProps {
  value: string;
  disabled?: boolean;
  label?: string;
  tone?: ButtonTone;
  analyticsTarget?: AnalyticsCopyTarget;
  onCopied?: () => void;
  onError?: (message: string) => void;
}

export function CopyButton({
  value,
  disabled = false,
  label = "Copy",
  tone,
  analyticsTarget = "output",
  onCopied,
  onError,
}: CopyButtonProps) {
  const analytics = useToolAnalytics();
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );

  useEffect(
    () => () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    },
    [],
  );

  async function copyValue() {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard access is not available in this browser.");
      }
      await navigator.clipboard.writeText(value);
      analytics?.copy(analyticsTarget);
      setState("copied");
      showToast("Copied");
      onCopied?.();
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = setTimeout(() => setState("idle"), 1800);
    } catch (error) {
      setState("failed");
      showToast("Copy failed");
      onError?.(
        error instanceof Error
          ? error.message
          : "The value could not be copied.",
      );
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      timeoutRef.current = setTimeout(() => setState("idle"), 2200);
    }
  }

  return (
    <ActionButton
      disabled={disabled || !value}
      icon={state === "copied" ? "check" : state === "failed" ? "x" : "copy"}
      onClick={copyValue}
      tone={tone}
    >
      {state === "copied"
        ? "Copied"
        : state === "failed"
          ? "Copy failed"
          : label}
    </ActionButton>
  );
}
