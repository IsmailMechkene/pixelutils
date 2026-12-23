"use client";

/* eslint-disable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/click-events-have-key-events -- A click on the backdrop is an extra way to close. Escape and the close button do the same for keyboards. */

import {
  useEffect,
  useId,
  useRef,
  type PointerEvent,
  type ReactNode,
} from "react";

import { Button, IconButton } from "./button";

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** The search window brings its own header with the input in it. */
  size?: "default" | "search";
  hideHeader?: boolean;
  footer?: ReactNode;
}

const dismissDistance = 90;

/**
 * Bottom sheet on phones, centred window on larger screens. The native modal
 * dialog supplies the focus trap, the inert page behind it, Escape, and the
 * return of focus. Mark an element with data-autofocus to focus it first.
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
  size = "default",
  hideHeader = false,
  footer,
}: DialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const dragStart = useRef<number | undefined>(undefined);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // The title takes the focus when nothing better is marked. The browser
      // would pick the close button. A focus ring on a button helps nobody who
      // uses a finger, so touch screens also start on the title.
      const title = dialog.querySelector<HTMLElement>("[data-dialog-title]");
      const marked = dialog.querySelector<HTMLElement>("[data-autofocus]");
      const skipsButton =
        marked instanceof HTMLButtonElement &&
        window.matchMedia("(pointer: coarse)").matches;
      const target = skipsButton ? (title ?? marked) : (marked ?? title);
      target?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  function dragTo(distance: number) {
    const dialog = dialogRef.current;
    if (dialog)
      dialog.style.transform = distance > 0 ? `translateY(${distance}px)` : "";
  }

  function endDrag(event: PointerEvent) {
    if (dragStart.current === undefined) return;
    const distance = event.clientY - dragStart.current;
    dragStart.current = undefined;
    dragTo(0);
    if (distance > dismissDistance) onClose();
  }

  return (
    <dialog
      aria-labelledby={titleId}
      className="dialog"
      data-size={size}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      onClose={(event) => {
        if (open && event.target === event.currentTarget) onClose();
      }}
      ref={dialogRef}
    >
      {open ? (
        <>
          <div
            aria-hidden="true"
            className="sheet-grabber"
            onPointerCancel={endDrag}
            onPointerDown={(event) => {
              dragStart.current = event.clientY;
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (dragStart.current !== undefined)
                dragTo(event.clientY - dragStart.current);
            }}
            onPointerUp={endDrag}
          />
          {hideHeader ? (
            <h2 className="sr-only" id={titleId}>
              {title}
            </h2>
          ) : (
            <header className="flex shrink-0 items-center justify-between gap-4 pt-1 pr-3 pb-2 pl-5 sm:pt-4 sm:pr-4 sm:pl-6">
              <h2
                className="content-title outline-none"
                data-dialog-title=""
                id={titleId}
                tabIndex={-1}
              >
                {title}
              </h2>
              <IconButton icon="x" label="Close" onClick={onClose} />
            </header>
          )}
          {/* A zero flex basis would collapse the sheet in Safari. */}
          <div
            className={
              size === "search"
                ? "flex min-h-0 flex-1 flex-col"
                : "min-h-0 flex-auto overflow-y-auto overscroll-contain px-3 pb-[calc(1rem+var(--safe-bottom))] sm:px-4 sm:pb-4"
            }
          >
            {children}
          </div>
          {footer ? (
            <footer className="flex shrink-0 gap-2 px-4 pt-3 pb-[calc(1rem+var(--safe-bottom))] sm:justify-end sm:px-6 sm:pb-6">
              {footer}
            </footer>
          ) : null}
        </>
      ) : null}
    </dialog>
  );
}

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}

/** Replaces window.confirm. Focus starts on the safe choice. */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  return (
    <Dialog
      footer={
        <>
          <Button
            className="flex-1 sm:flex-none"
            data-autofocus
            onClick={onClose}
            size="large"
          >
            Cancel
          </Button>
          <Button
            className="flex-1 sm:flex-none"
            onClick={() => {
              onConfirm();
              onClose();
            }}
            size="large"
            tone="danger"
          >
            {confirmLabel}
          </Button>
        </>
      }
      onClose={onClose}
      open={open}
      title={title}
    >
      <p className="px-2 text-base leading-7 text-ink-muted">{description}</p>
    </Dialog>
  );
}
