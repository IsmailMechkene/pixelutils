"use client";

import { FileDropzone } from "@/components/tool-shell/file-dropzone";
import { formatFileSize } from "@/lib/file-tools/format";

import { FileList } from "./file-list";

interface FilePickerProps {
  files: readonly File[];
  onFilesChange: (files: readonly File[]) => void;
  accept?: string;
  multiple?: boolean;
  maxSizeBytes?: number;
  disabled?: boolean;
  label?: string;
  description?: string;
  expectedOutput?: string;
  showList?: boolean;
}

export function FilePicker({
  files,
  onFilesChange,
  accept,
  multiple = false,
  maxSizeBytes,
  disabled = false,
  label,
  description,
  expectedOutput,
  showList = true,
}: FilePickerProps) {
  function addFiles(incomingFiles: readonly File[]) {
    onFilesChange(
      multiple ? [...files, ...incomingFiles] : incomingFiles.slice(0, 1),
    );
  }

  return (
    <div>
      <FileDropzone
        accept={accept}
        compact={files.length > 0}
        description={description}
        disabled={disabled}
        label={
          files.length > 0
            ? multiple
              ? "Add more files"
              : "Choose another file"
            : label
        }
        maxSizeBytes={maxSizeBytes}
        multiple={multiple}
        onFiles={addFiles}
      />
      {files.length === 0 && (expectedOutput || maxSizeBytes) ? (
        <p className="mt-3 px-1 text-sm leading-6 text-ink-muted">
          {expectedOutput ? <>You get: {expectedOutput} </> : null}
          {maxSizeBytes ? (
            <>Up to {formatFileSize(maxSizeBytes)} per file.</>
          ) : null}
        </p>
      ) : null}
      {showList ? (
        <FileList
          files={files}
          onRemove={
            disabled
              ? undefined
              : (index) =>
                  onFilesChange(
                    files.filter((_, itemIndex) => itemIndex !== index),
                  )
          }
        />
      ) : null}
    </div>
  );
}
