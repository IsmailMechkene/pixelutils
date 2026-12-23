"use client";

import type { ReactNode } from "react";
import { flushSync } from "react-dom";

import {
  setOverlay,
  type OverlayName,
  type SearchSurface,
} from "@/lib/ui/overlay";

interface OverlayTriggerProps {
  overlay: OverlayName;
  surface?: SearchSurface;
  label?: string;
  className?: string;
  children: ReactNode;
}

/** Opens one of the app-wide windows from anywhere, server-rendered or not. */
export function OverlayTrigger({
  overlay,
  surface,
  label,
  className,
  children,
}: OverlayTriggerProps) {
  return (
    <button
      aria-haspopup="dialog"
      aria-label={label}
      className={className}
      // Rendering inside the tap keeps the focus, and with it the keyboard, on
      // iOS.
      onClick={() => flushSync(() => setOverlay(overlay, surface))}
      type="button"
    >
      {children}
    </button>
  );
}
