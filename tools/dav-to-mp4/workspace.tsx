"use client";

import { useEffect, useRef, useState } from "react";

import {
  FilePicker,
  FileResult,
  ProcessingStatus,
} from "@/components/file-tools";
import { ActionButton } from "@/components/tool-shell/action-button";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import { Select } from "@/components/ui/select";
import { formatFileSize } from "@/lib/file-tools/format";
import { createObjectUrlHandle } from "@/lib/file-tools/object-url";
import type { FileToolResult, FileToolStatus } from "@/lib/file-tools/types";
import { preloadFfmpeg } from "@/tools/ffmpeg/ffmpeg-client";
import { formatDuration, getProbeDuration } from "@/tools/ffmpeg/probe";
import { useMediaJob, type MediaJob } from "@/tools/ffmpeg/use-media-job";

import {
  defaultFrameRate,
  frameRates,
  getFrameCheckArguments,
  getInputArguments,
  getMp4Arguments,
  getRecordingFilename,
  identifyRecording,
  largeRecordingBytes,
  maxRecordingBytes,
  planConversion,
  RecordingError,
  sampleBytes,
  type FrameRate,
  type RecordingKind,
} from "./logic";

type Mode = "copy" | "encode";

const outputPath = "output.mp4";
const framePath = "frame.raw";

const frameRateOptions = frameRates.map((value) => ({
  value,
  label: value === "auto" ? "Automatic" : `${value} frames a second`,
}));

async function convertRecording(
  { inputPath, report, probe, convert, read }: MediaJob,
  kind: RecordingKind,
  frameRate: FrameRate,
  requestedMode: Mode,
) {
  const inputArguments = getInputArguments(kind, frameRate);
  // ffprobe does not accept a chosen speed, and does not need one.
  const plan = planConversion(await probe(getInputArguments(kind, "auto")));
  const mode = plan.canCopy ? requestedMode : "encode";
  report(
    mode === "copy"
      ? "Copying the picture into an MP4 file…"
      : "Encoding the video again. This can take several minutes…",
  );
  const run = (withSound: boolean) =>
    convert(
      getMp4Arguments({
        inputArguments,
        inputPath,
        outputPath,
        plan,
        mode,
        withSound,
      }),
      plan.seconds,
    );

  let hasSound = plan.hasSound;
  let converted = await run(hasSound);
  if (!converted && hasSound) {
    // Recorders use many sound formats. The picture matters more.
    hasSound = false;
    converted = await run(false);
  }
  const blob = converted ? await read(outputPath, "video/mp4") : undefined;
  if (!blob?.size) {
    throw new RecordingError(
      "This recording could not be converted. Export it again from the recorder and choose MP4 or AVI if you can.",
    );
  }
  const output = await probe([], outputPath);
  let isDamaged = false;
  if (mode === "copy") {
    const checked = await convert(
      getFrameCheckArguments(outputPath, framePath),
    );
    isDamaged = !checked || !(await read(framePath, "")).size;
  }
  return {
    blob,
    mode,
    isDamaged,
    isHevc: plan.isHevc && mode === "copy" && !isDamaged,
    lostSound: plan.hasSound && !hasSound,
    seconds: getProbeDuration(output),
    video: output.streams?.find((stream) => stream.codec_type === "video"),
  };
}

// Recordings can show people and homes, so this tool keeps no local history.
export default function DavToMp4Workspace() {
  const [file, setFile] = useState<File>();
  const [kind, setKind] = useState<RecordingKind>();
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [message, setMessage] = useState("");
  const [frameRate, setFrameRate] = useState<FrameRate>(defaultFrameRate);
  const [result, setResult] = useState<FileToolResult>();
  const [isHevc, setIsHevc] = useState(false);
  const [isDamaged, setIsDamaged] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string>();
  const previewRef = useRef(createObjectUrlHandle());
  const latestFile = useRef(0);
  const job = useMediaJob();

  useEffect(() => {
    const preview = previewRef.current;
    return () => preview.dispose();
  }, []);

  function showResult(next?: FileToolResult) {
    setResult(next);
    setPreviewUrl(previewRef.current.replace(next?.blob));
  }

  function reset(nextFile?: File) {
    latestFile.current += 1;
    job.cancel();
    showResult();
    setIsHevc(false);
    setIsDamaged(false);
    setFile(nextFile);
    setKind(undefined);
    setMessage("");
    setStatus(nextFile ? "processing" : "idle");
    return latestFile.current;
  }

  async function openFile(files: readonly File[]) {
    const nextFile = files[0];
    const request = reset(nextFile);
    if (!nextFile) return;
    try {
      const sample = await nextFile.slice(0, sampleBytes).arrayBuffer();
      const nextKind = identifyRecording(new Uint8Array(sample));
      if (request !== latestFile.current) return;
      setKind(nextKind);
      setMessage(`This is ${nextKind.label}.`);
      setStatus("ready");
      preloadFfmpeg();
    } catch (error) {
      if (request !== latestFile.current) return;
      setMessage(
        error instanceof RecordingError
          ? error.message
          : "This file could not be read. Copy it to your device again and retry.",
      );
      setStatus("error");
    }
  }

  async function run(requestedMode: Mode) {
    if (!file || !kind) return;
    showResult();
    setIsHevc(false);
    setIsDamaged(false);
    setMessage("");
    setStatus("processing");
    try {
      const outcome = await job.run(file, "Reading the recording…", (media) =>
        convertRecording(media, kind, frameRate, requestedMode),
      );
      if (outcome.cancelled) return;
      const { blob, mode, seconds, video, lostSound } = outcome.result;
      setIsHevc(outcome.result.isHevc);
      setIsDamaged(outcome.result.isDamaged);
      showResult({
        blob,
        filename: getRecordingFilename(file.name, mode),
        mimeType: "video/mp4",
        summary: [
          mode === "copy"
            ? "The picture is an exact copy, with no quality loss."
            : "The video was encoded again so that it plays everywhere. Keep the original file too.",
          lostSound ? "The sound could not be read and was left out." : "",
        ]
          .filter(Boolean)
          .join(" "),
        before: [{ label: "File size", value: formatFileSize(file.size) }],
        after: [
          ...(seconds
            ? [{ label: "Length", value: formatDuration(seconds) }]
            : []),
          ...(video?.width && video.height
            ? [
                {
                  label: "Picture",
                  value: `${video.width} × ${video.height}`,
                },
              ]
            : []),
        ],
      });
      setStatus("success");
    } catch (error) {
      setMessage(
        error instanceof RecordingError
          ? error.message
          : "The conversion did not finish. The recording may be too large for this device. Close other tabs, or try a computer.",
      );
      setStatus("error");
    }
  }

  function cancel() {
    job.cancel();
    setStatus("ready");
    setMessage("Cancelled. Your recording is still selected.");
  }

  const isProcessing = status === "processing";

  return (
    <div>
      <FilePicker
        description=".dav, .264, .h264, .h265 and other files from a security camera or recorder."
        disabled={isProcessing}
        expectedOutput="An MP4 with the original picture quality."
        files={file ? [file] : []}
        label="Choose a camera recording or drop it here"
        maxSizeBytes={maxRecordingBytes}
        onFilesChange={openFile}
      />
      {file && file.size >= largeRecordingBytes ? (
        <div className="mt-4">
          <ToolNotice title="Large recording" tone="warning">
            This needs a lot of memory, so use a computer rather than a phone.
            If it fails, export a shorter time range from the recorder.
          </ToolNotice>
        </div>
      ) : null}
      <ProcessingStatus
        message={(isProcessing ? job.message : "") || message || undefined}
        progress={job.progress}
        status={status}
      />
      {file && kind ? (
        <section
          aria-labelledby="recording-settings"
          className="inset-panel mt-6"
        >
          <h2 className="content-title" id="recording-settings">
            Convert to MP4
          </h2>
          {kind.needsFrameRate ? (
            <div className="mt-4 max-w-md">
              <Select
                description="If the result plays too fast or too slow, choose the frame rate set on the camera and convert again."
                disabled={isProcessing}
                id="recording-frame-rate"
                label="Speed"
                onChange={setFrameRate}
                options={frameRateOptions}
                value={frameRate}
              />
            </div>
          ) : null}
          <div className="action-bar">
            <ToolActions label="Recording actions">
              {isProcessing ? (
                <ActionButton icon="x" onClick={cancel} tone="quiet">
                  Cancel
                </ActionButton>
              ) : (
                <>
                  <ActionButton onClick={() => void run("copy")} tone="primary">
                    Create MP4
                  </ActionButton>
                  <ClearButton onClear={() => reset()} />
                </>
              )}
            </ToolActions>
          </div>
        </section>
      ) : null}
      {result && isDamaged ? (
        <div className="mt-6">
          <ToolNotice title="This video may not play" tone="warning">
            The picture could not be decoded, so the recording is probably
            encrypted or damaged. Export it again without a password, or play
            the original with the program that came with the recorder.
          </ToolNotice>
        </div>
      ) : null}
      {result ? (
        <FileResult
          analyticsKind="video"
          onClear={() => reset()}
          previewUrl={previewUrl}
          result={result}
        />
      ) : null}
      {result && isHevc ? (
        <div className="mt-6 grid gap-4">
          <ToolNotice title="If this video does not play">
            The camera recorded in H.265. iPhones, Macs, VLC and most new
            devices play it, but some browsers and older PCs do not. You can
            make a second version that plays everywhere. It takes longer and is
            at most 1280 pixels wide.
          </ToolNotice>
          <ToolActions label="Compatibility actions">
            <ActionButton icon="settings-2" onClick={() => void run("encode")}>
              Make a version for every device
            </ActionButton>
          </ToolActions>
        </div>
      ) : null}
    </div>
  );
}
