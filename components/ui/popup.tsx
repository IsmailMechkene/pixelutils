"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";

import { phoneQuery, useMediaQuery } from "@/hooks/use-media-query";

import { Dialog } from "./dialog";

interface PopupProps {
  open: boolean;
  onClose: () => void;
  title: string;
  triggerRef: RefObject<HTMLElement | null>;
  className?: string;
  role?: "dialog";
  id?: string;
  children: ReactNode;
}

/**
 * Content attached to a control: a bottom sheet on phones, a popover next to
 * the control elsewhere. The popover needs a positioned parent.
 */
export function Popup(props: PopupProps) {
  const isPhone = useMediaQuery(phoneQuery);
  if (isPhone) {
    return (
      <Dialog onClose={props.onClose} open={props.open} title={props.title}>
        <div id={props.id}>{props.children}</div>
      </Dialog>
    );
  }
  return props.open ? <Popover {...props} /> : null;
}

function Popover({
  onClose,
  title,
  triggerRef,
  className = "inset-x-0",
  role,
  id,
  children,
}: PopupProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const panel = panelRef.current;
    const trigger = triggerRef.current;
    if (!panel) return;

    // Open upwards when there is no room below but there is above.
    const { bottom, height } = panel.getBoundingClientRect();
    const roomAbove = trigger?.getBoundingClientRect().top ?? 0;
    if (bottom > window.innerHeight && roomAbove > height + 80)
      panel.dataset.side = "top";
    panel.querySelector<HTMLElement>("[data-autofocus]")?.focus();

    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (!panel?.contains(target) && !trigger?.contains(target))
        onCloseRef.current();
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onCloseRef.current();
      trigger?.focus();
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [triggerRef]);

  return (
    <div
      aria-label={role ? title : undefined}
      className={`popover p-2 ${className}`}
      id={id}
      ref={panelRef}
      role={role}
    >
      {children}
    </div>
  );
}
