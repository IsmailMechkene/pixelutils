"use client";

import { useEffect, useRef, useState } from "react";

import {
  FilePicker,
  FileResult,
  ProcessingStatus,
} from "@/components/file-tools";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import { formatFileSize } from "@/lib/file-tools/format";
import { createObjectUrlHandle } from "@/lib/file-tools/object-url";
import type { FileToolResult, FileToolStatus } from "@/lib/file-tools/types";
import { formatDuration } from "@/tools/ffmpeg/probe";

import {
  maxPreviewBytes,
  openCameraFile,
  PreviewFileError,
  type CameraFile,
} from "./logic";

const summaries: Record<CameraFile["kind"], string> = {
  preview:
    "This already was MP4 video under another name, so nothing was converted and no quality was lost.",
  fisheye:
    "Nothing was converted. This is the picture as the lenses saw it, before stitching.",
  thumbnail: "This already was a JPG photo under another name.",
};

function createResult(opened: CameraFile): FileToolResult {
  const { width, height, seconds, hasSound, kind } = opened;
  return {
    blob: opened.blob,
    filename: opened.filename,
    mimeType: opened.mimeType,
    summary: summaries[kind],
    after: [
      ...(seconds ? [{ label: "Length", value: formatDuration(seconds) }] : []),
      ...(width && height
        ? [{ label: "Picture", value: `${width} × ${height}` }]
        : []),
      ...(hasSound === undefined
        ? []
        : [{ label: "Sound", value: hasSound ? "Yes" : "None" }]),
      { label: "File size", value: formatFileSize(opened.blob.size) },
    ],
  };
}

function Explanation({ opened }: { opened: CameraFile }) {
  const { kind, originalNames, videoTracks = 1 } = opened;
  if (kind === "thumbnail") {
    return (
      <ToolNotice title="This is only the thumbnail">
        GoPro cameras save this small photo next to every video. The recording
        itself is the .MP4 file with a similar name on the memory card.
      </ToolNotice>
    );
  }
  if (kind === "fisheye") {
    return (
      <ToolNotice title="This is unstitched 360 material" tone="warning">
        You see one or two round pictures, not a normal view.
        {videoTracks > 1
          ? " Each lens has its own track, and most players show only the first."
          : ""}{" "}
        To get a normal or 360 view, open the original file in the free Insta360
        app or Insta360 Studio, and keep all files of the recording together
        with their original names.
      </ToolNotice>
    );
  }
  return (
    <ToolNotice title="This is the small preview, not the full recording">
      The camera saves the full recording as a separate, much larger file
      {originalNames.length > 0 ? (
        <>
          , probably named{" "}
          <strong className="font-medium wrap-anywhere">
            {originalNames.join(" or ")}
          </strong>
        </>
      ) : null}
      . Look for it on the memory card and use it if you have it. If it is gone,
      this copy is a usable replacement in lower quality.
    </ToolNotice>
  );
}

// Recordings can show people and places, so this tool keeps no local history.
export default function LrvToMp4Workspace() {
  const [file, setFile] = useState<File>();
  const [opened, setOpened] = useState<CameraFile>();
  const [result, setResult] = useState<FileToolResult>();
  const [previewUrl, setPreviewUrl] = useState<string>();
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [message, setMessage] = useState<string>();
  const previewRef = useRef(createObjectUrlHandle());
  const latestRequest = useRef(0);

  useEffect(() => {
    const preview = previewRef.current;
    return () => preview.dispose();
  }, []);

  function reset(nextFile?: File) {
    latestRequest.current += 1;
    setFile(nextFile);
    setOpened(undefined);
    setResult(undefined);
    setPreviewUrl(previewRef.current.replace());
    setMessage(undefined);
    setStatus(nextFile ? "processing" : "idle");
    return latestRequest.current;
  }

  async function openFile(files: readonly File[]) {
    const nextFile = files[0];
    const request = reset(nextFile);
    if (!nextFile) return;
    try {
      const next = await openCameraFile(nextFile, nextFile.name);
      if (request !== latestRequest.current) return;
      setOpened(next);
      setResult(createResult(next));
      setPreviewUrl(previewRef.current.replace(next.blob));
      setStatus("success");
    } catch (cause) {
      if (request !== latestRequest.current) return;
      setMessage(
        cause instanceof PreviewFileError
          ? cause.message
          : "This file could not be read. Copy it to your device again and retry.",
      );
      setStatus("error");
    }
  }

  return (
    <div>
      <FilePicker
        description="GoPro .lrv and .thm, Insta360 .lrv, .insv and .insp, DJI .lrf."
        disabled={status === "processing"}
        expectedOutput="The same video as a normal MP4, without any quality loss."
        files={file ? [file] : []}
        label="Choose a camera file or drop it here"
        maxSizeBytes={maxPreviewBytes}
        onFilesChange={openFile}
      />
      <ProcessingStatus message={message} status={status} />
      {opened && result ? (
        <>
          <FileResult
            analyticsKind={opened.mimeType === "video/mp4" ? "video" : "image"}
            onClear={() => reset()}
            previewUrl={previewUrl}
            result={result}
          />
          <div className="mt-6 grid gap-4">
            <Explanation opened={opened} />
            {opened.isHevc ? (
              <ToolNotice title="If this video does not play">
                The camera used H.265. VLC, iPhones, Macs and most new devices
                play it. Some browsers and older PCs do not. For those, the
                Video Compressor makes a version in H.264.
              </ToolNotice>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
