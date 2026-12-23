"use client";

import { useEffect, useState, type ReactNode } from "react";

interface TooltipProps {
  /** Repeats the control's accessible name, so it is hidden from readers. */
  text: string;
  children: ReactNode;
}

/** Replaces the browser's title tooltip for controls that show only an icon. */
export function Tooltip({ text, children }: TooltipProps) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const hide = (event: KeyboardEvent) => {
      if (event.key === "Escape") setVisible(false);
    };
    document.addEventListener("keydown", hide);
    return () => document.removeEventListener("keydown", hide);
  }, [visible]);

  return (
    <span
      className="relative inline-flex"
      onBlur={() => setVisible(false)}
      onFocus={(event) => setVisible(event.target.matches(":focus-visible"))}
      onPointerDown={() => setVisible(false)}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setVisible(true);
      }}
      onPointerLeave={() => setVisible(false)}
      role="presentation"
    >
      {children}
      {visible ? (
        <span
          aria-hidden="true"
          className="absolute top-full left-1/2 z-(--layer-popover) -translate-x-1/2 pt-2"
        >
          <span className="block rounded-full bg-feature px-3 py-1.5 text-xs font-medium whitespace-nowrap text-feature-ink">
            {text}
          </span>
        </span>
      ) : null}
    </span>
  );
}
