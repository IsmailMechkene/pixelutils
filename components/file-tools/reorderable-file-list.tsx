"use client";

/* eslint-disable jsx-a11y/no-noninteractive-element-interactions -- Dragging a row is a shortcut for a mouse. The move buttons do the same with any input. */

import { useRef, type ReactNode } from "react";

import { IconButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { formatFileSize } from "@/lib/file-tools/format";

interface ReorderableFileListProps {
  readonly files: readonly File[];
  readonly onFilesChange: (files: readonly File[]) => void;
  readonly disabled?: boolean;
  readonly renderPreview?: (file: File, index: number) => ReactNode;
  readonly fileDetails?: (file: File) => string;
}

function moveItem<T>(items: readonly T[], from: number, to: number) {
  if (to < 0 || to >= items.length || from === to) return [...items];
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export function ReorderableFileList({
  files,
  onFilesChange,
  disabled = false,
  renderPreview,
  fileDetails,
}: ReorderableFileListProps) {
  const dragIndex = useRef<number | undefined>(undefined);

  if (!files.length) return null;

  return (
    <ol className="mt-3 grid gap-2">
      {files.map((file, index) => (
        <li
          className="flex min-w-0 flex-wrap items-center gap-3 rounded-control bg-canvas p-2.5 sm:flex-nowrap"
          draggable={!disabled}
          key={`${file.name}-${file.size}-${file.lastModified}-${index}`}
          onDragEnd={() => {
            dragIndex.current = undefined;
          }}
          onDragOver={(event) => event.preventDefault()}
          onDragStart={() => {
            dragIndex.current = index;
          }}
          onDrop={(event) => {
            if (dragIndex.current === undefined) return;
            event.preventDefault();
            onFilesChange(moveItem(files, dragIndex.current, index));
            dragIndex.current = undefined;
          }}
        >
          <Icon
            className="hidden size-5 shrink-0 cursor-grab text-ink-subtle pointer-fine:block"
            name="grip-vertical"
          />
          {renderPreview ? (
            renderPreview(file, index)
          ) : (
            <span
              aria-hidden="true"
              className="grid size-11 shrink-0 place-items-center rounded-full bg-panel text-base font-medium tabular-nums"
            >
              {index + 1}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-medium">{file.name}</p>
            <p className="text-sm text-ink-muted">
              {fileDetails?.(file) ?? formatFileSize(file.size)}
            </p>
          </div>
          <div className="flex shrink-0 items-center">
            <IconButton
              disabled={disabled || index === 0}
              icon="arrow-up"
              label={`Move ${file.name} earlier`}
              onClick={() => onFilesChange(moveItem(files, index, index - 1))}
              tone="quiet"
            />
            <IconButton
              disabled={disabled || index === files.length - 1}
              icon="arrow-down"
              label={`Move ${file.name} later`}
              onClick={() => onFilesChange(moveItem(files, index, index + 1))}
              tone="quiet"
            />
            <IconButton
              disabled={disabled}
              icon="x"
              label={`Remove ${file.name}`}
              onClick={() =>
                onFilesChange(
                  files.filter((_, itemIndex) => itemIndex !== index),
                )
              }
              tone="quiet"
            />
          </div>
        </li>
      ))}
    </ol>
  );
}
