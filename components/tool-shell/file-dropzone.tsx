"use client";

/* eslint-disable jsx-a11y/no-noninteractive-element-interactions -- The native file input remains the keyboard control; its label also accepts pointer drops. */

import { useId, useState } from "react";

import { buttonClass } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { acceptsFile } from "@/lib/file-tools/acceptance";

import { ErrorMessage } from "./error-message";

interface FileDropzoneProps {
  onFiles: (files: readonly File[]) => void;
  accept?: string;
  multiple?: boolean;
  maxSizeBytes?: number;
  disabled?: boolean;
  label?: string;
  description?: string;
  /** Shorter version for when files are already chosen. */
  compact?: boolean;
}

export function FileDropzone({
  onFiles,
  accept,
  multiple = false,
  maxSizeBytes = 10 * 1024 * 1024,
  disabled = false,
  label = "Choose a file or drop it here",
  description,
  compact = false,
}: FileDropzoneProps) {
  const inputId = useId();
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string>();
  const errorId = `${inputId}-error`;
  // Dropping a file only makes sense on larger screens, so phones get the
  // first half of labels such as "Choose a PDF or drop it here".
  const [chooseLabel, dropLabel] = label.split(/ (?=or drop)/);

  function handleFiles(fileList: FileList | null) {
    const files = Array.from(fileList ?? []);
    if (files.length === 0) return;

    const oversizedFile = files.find((file) => file.size > maxSizeBytes);
    if (oversizedFile) {
      setError(
        `${oversizedFile.name} is larger than ${Math.round(maxSizeBytes / 1024 / 1024)} MB.`,
      );
      return;
    }

    const unsupportedFile = files.find((file) => !acceptsFile(file, accept));
    if (unsupportedFile) {
      setError(`${unsupportedFile.name} is not an accepted file type.`);
      return;
    }

    setError(undefined);
    onFiles(multiple ? files : files.slice(0, 1));
  }

  return (
    <div>
      <input
        accept={accept}
        aria-describedby={error ? errorId : undefined}
        aria-invalid={Boolean(error)}
        className="peer sr-only"
        disabled={disabled}
        id={inputId}
        multiple={multiple}
        onChange={(event) => {
          handleFiles(event.target.files);
          event.target.value = "";
        }}
        type="file"
      />
      <label
        className={`flex cursor-pointer items-center justify-center rounded-card border-2 border-dashed text-center transition-colors peer-focus-visible:outline-3 peer-focus-visible:outline-offset-3 peer-focus-visible:outline-ink ${
          compact
            ? "flex-wrap gap-x-4 gap-y-1 px-4 py-3"
            : "min-h-56 flex-col px-5 py-8 sm:min-h-72"
        } ${
          isDragging
            ? "border-accent bg-accent-soft"
            : "border-line-strong bg-canvas hover:border-accent"
        } ${disabled ? "cursor-not-allowed opacity-55" : ""}`}
        htmlFor={inputId}
        onDragEnter={(event) => {
          event.preventDefault();
          if (!disabled) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);
          if (!disabled) handleFiles(event.dataTransfer.files);
        }}
      >
        {compact ? null : (
          <span className="mb-6 grid size-16 place-items-center rounded-full bg-mint text-mint-ink">
            <Icon className="size-7" name="file-up" />
          </span>
        )}
        <span
          className={`${buttonClass(compact ? "default" : "primary")} max-w-full`}
        >
          <span className="truncate">
            {isDragging ? "Drop to add" : chooseLabel}
          </span>
        </span>
        {dropLabel ? (
          <span className="mt-3 hidden text-sm text-ink-muted sm:block">
            {dropLabel}
          </span>
        ) : null}
        {description && !compact ? (
          <span className="mt-3 max-w-md text-sm leading-5 text-ink-muted sm:mt-1">
            {description}
          </span>
        ) : null}
      </label>
      {error ? (
        <div className="mt-3">
          <ErrorMessage id={errorId} message={error} />
        </div>
      ) : null}
    </div>
  );
}
