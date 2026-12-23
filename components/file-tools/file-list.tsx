"use client";

import { IconButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { formatFileSize, getFileTypeLabel } from "@/lib/file-tools/format";

interface FileListProps {
  files: readonly File[];
  onRemove?: (index: number) => void;
}

export function FileList({ files, onRemove }: FileListProps) {
  if (files.length === 0) return null;

  return (
    <ul className="mt-3 grid gap-2">
      {files.map((file, index) => (
        <li
          className="flex min-w-0 items-center gap-3 rounded-control bg-canvas p-2.5"
          key={`${file.name}-${file.size}-${file.lastModified}-${index}`}
        >
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-panel">
            <Icon className="size-5" name="file" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-base font-medium">{file.name}</p>
            <p className="text-sm text-ink-muted">
              {getFileTypeLabel(file)} · {formatFileSize(file.size)}
            </p>
          </div>
          {onRemove ? (
            <IconButton
              icon="x"
              label={`Remove ${file.name}`}
              onClick={() => onRemove(index)}
              tone="quiet"
            />
          ) : null}
        </li>
      ))}
    </ul>
  );
}
