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
import { formatFileSize } from "@/lib/file-tools/format";
import { createObjectUrlHandle } from "@/lib/file-tools/object-url";
import type { FileToolResult, FileToolStatus } from "@/lib/file-tools/types";
import { formatDuration } from "@/tools/ffmpeg/probe";
import { useMediaJob } from "@/tools/ffmpeg/use-media-job";

import {
  examineVideo,
  getOwnReference,
  getPictureCheckArguments,
  maxVideoBytes,
  readReference,
  repairWithOwnIndex,
  repairWithReference,
  StoppedError,
  VideoRepairError,
  type Damage,
  type Problem,
  type Reference,
  type Repair,
} from "./logic";

const diagnoses: Record<Problem, string> = {
  none: "No damage found. The index is complete, and every picture it lists is there.",
  pieces:
    "Nothing is missing. The video was saved in many small pieces, which some players and editors refuse.",
  sizes:
    "The pictures are all there, but the file gives wrong lengths for its parts, so players stop too early.",
  cut: "The end of the file is missing, usually because a copy, download or recording stopped early.",
  holes: "Parts in the middle of the file are empty or overwritten.",
  "index-damaged":
    "The index is damaged, so players cannot find the pictures. They were found by searching the file.",
  "index-missing":
    "The index is missing (“moov atom not found”). Cameras write it last, so this happens when the battery dies, the camera crashes or the card is pulled out while recording.",
};

function getErrorMessage(cause: unknown) {
  return cause instanceof VideoRepairError
    ? cause.message
    : "The video could not be read to the end. Copy it to this device first, then try again. Very long videos need a computer rather than a phone.";
}

function describe({ frames, seconds, statedSeconds, sound }: Repair) {
  const lost = statedSeconds - seconds;
  return [
    `Saved ${frames.toLocaleString("en")} pictures, ${formatDuration(seconds)} in total${
      lost >= 1 ? ` of ${formatDuration(statedSeconds)}` : ""
    }.`,
    sound === "kept"
      ? "The sound was saved too."
      : sound === "lost"
        ? "This copy is silent. If the video had sound, it could not be restored."
        : "",
    "The pictures are exact copies without quality loss.",
  ]
    .filter(Boolean)
    .join(" ");
}

function createResult(file: File, repair: Repair): FileToolResult {
  return {
    blob: repair.blob,
    filename: repair.filename,
    // Only for the label. The blob keeps a type that every browser plays.
    mimeType: repair.filename.endsWith(".mov") ? "video/mov" : "video/mp4",
    summary: describe(repair),
    before: [{ label: "File size", value: formatFileSize(file.size) }],
    after: [
      { label: "Length", value: formatDuration(repair.seconds) },
      { label: "Picture", value: `${repair.width} × ${repair.height}` },
      { label: "Sound", value: repair.sound === "kept" ? "Yes" : "None" },
    ],
  };
}

const wrongReference =
  "The second video does not match. An index could be made, but the pictures do not decode with it. Record a short clip with the same camera, lens and settings (resolution, frame rate, H.264 or HEVC) as the damaged video, and use that.";

// Recordings can show people and places, so this tool keeps no local history.
export default function Mp4RepairWorkspace() {
  const [file, setFile] = useState<File>();
  const [damage, setDamage] = useState<Damage>();
  const [referenceFile, setReferenceFile] = useState<File>();
  const [repair, setRepair] = useState<Repair>();
  const [result, setResult] = useState<FileToolResult>();
  const [previewUrl, setPreviewUrl] = useState<string>();
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [message, setMessage] = useState<string>();
  const [progress, setProgress] = useState<number>();
  const [isUnchecked, setIsUnchecked] = useState(false);
  const previewRef = useRef(createObjectUrlHandle());
  const latestRequest = useRef(0);
  const job = useMediaJob();

  useEffect(() => {
    const preview = previewRef.current;
    const request = latestRequest;
    return () => {
      // Ends a search that is still running.
      request.current += 1;
      preview.dispose();
    };
  }, []);

  function clearResult() {
    latestRequest.current += 1;
    job.cancel();
    setRepair(undefined);
    setResult(undefined);
    setPreviewUrl(previewRef.current.replace());
    setMessage(undefined);
    setProgress(undefined);
    setIsUnchecked(false);
    return latestRequest.current;
  }

  function reset(nextFile?: File) {
    const request = clearResult();
    setFile(nextFile);
    setReferenceFile(undefined);
    setDamage(undefined);
    setStatus(nextFile ? "processing" : "idle");
    return request;
  }

  /** Reports progress of one request, and stops it when a newer one starts. */
  function follow(request: number) {
    let shown = -1;
    return (share: number) => {
      const isCurrent = request === latestRequest.current;
      const percent = Math.round(share * 100);
      if (isCurrent && percent !== shown) {
        shown = percent;
        setProgress(percent);
      }
      return isCurrent;
    };
  }

  function fail(cause: unknown, request: number) {
    if (request !== latestRequest.current || cause instanceof StoppedError) {
      return;
    }
    setProgress(undefined);
    setMessage(getErrorMessage(cause));
    setStatus("error");
  }

  function show(source: File, next: Repair) {
    setRepair(next);
    setResult(createResult(source, next));
    setPreviewUrl(previewRef.current.replace(next.blob));
    setProgress(undefined);
    setMessage(undefined);
    setStatus("success");
  }

  async function openFile(files: readonly File[]) {
    const nextFile = files[0];
    const request = reset(nextFile);
    if (!nextFile) return;
    const isCurrent = () => request === latestRequest.current;
    try {
      setMessage("Looking for the damage…");
      const next = await examineVideo(nextFile, follow(request));
      if (!isCurrent()) return;
      const own =
        next.problem === "index-damaged" ? getOwnReference(next) : undefined;
      // Without its setup, a damaged index is as good as none.
      const found: Damage =
        next.problem === "index-damaged" && !own
          ? { ...next, problem: "index-missing" }
          : next;
      setDamage(found);
      setProgress(undefined);
      if (found.problem === "none") {
        setMessage(diagnoses.none);
        setStatus("ready");
        return;
      }
      if (found.problem === "index-missing") {
        setMessage(
          "The pictures may still be there. A second video is needed to find them.",
        );
        setStatus("ready");
        return;
      }
      setMessage("Building a new index…");
      const repaired = own
        ? await repairWithReference(
            nextFile,
            nextFile.name,
            found,
            own,
            follow(request),
          )
        : await repairWithOwnIndex(nextFile, nextFile.name, found);
      if (isCurrent()) show(nextFile, repaired);
    } catch (cause) {
      fail(cause, request);
    }
  }

  /** Shows a few pictures to a strict decoder. */
  async function hasRealPictures(blob: Blob) {
    const outcome = await job.run(
      blob,
      "Checking that the pictures can be shown…",
      async ({ inputPath, convert, read }) =>
        (await convert(getPictureCheckArguments(inputPath, "pictures.raw"))) &&
        (await read("pictures.raw", "")).size > 0,
    );
    return outcome.cancelled || outcome.result;
  }

  async function openReference(files: readonly File[]) {
    const nextFile = files[0];
    if (!file || !damage) return;
    const request = clearResult();
    const isCurrent = () => request === latestRequest.current;
    setReferenceFile(nextFile);
    if (!nextFile) {
      setStatus("ready");
      return;
    }
    setStatus("processing");
    try {
      setMessage("Reading the second video…");
      const reference: Reference = await readReference(nextFile);
      if (!isCurrent()) return;
      setMessage("Searching the damaged video for pictures…");
      const repaired = await repairWithReference(
        file,
        file.name,
        damage,
        reference,
        follow(request),
      );
      if (!isCurrent()) return;
      setProgress(undefined);
      try {
        if (!(await hasRealPictures(repaired.blob))) {
          throw new VideoRepairError(wrongReference);
        }
      } catch (cause) {
        if (cause instanceof VideoRepairError) throw cause;
        // The decoder has to be downloaded once, which fails when offline.
        if (isCurrent()) setIsUnchecked(true);
      }
      if (isCurrent()) show(file, repaired);
    } catch (cause) {
      fail(cause, request);
    }
  }

  function cancel() {
    reset();
  }

  const isProcessing = status === "processing";
  const needsReference = damage?.problem === "index-missing";

  return (
    <div>
      <FilePicker
        description="An .mp4 or .mov video that does not play, from a camera, phone, drone or download."
        disabled={isProcessing}
        expectedOutput="A new video with everything that could be saved."
        files={file ? [file] : []}
        label="Choose a damaged video or drop it here"
        maxSizeBytes={maxVideoBytes}
        onFilesChange={openFile}
      />
      <ProcessingStatus
        message={(isProcessing ? job.message : "") || message}
        progress={job.progress ?? progress}
        status={status}
      />

      {damage && damage.problem !== "none" ? (
        <div className="mt-6">
          <ToolNotice title="What is wrong">
            {diagnoses[damage.problem]}
          </ToolNotice>
        </div>
      ) : null}
      {damage?.problem === "none" ? (
        <div className="mt-6">
          <ToolNotice title="Why it may still not play">
            The player probably does not support the format of the video. Try
            VLC, or make a version that plays everywhere with the Video
            Compressor. If the video plays but looks broken, it was already
            recorded that way, and this tool cannot change that.
          </ToolNotice>
        </div>
      ) : null}

      {needsReference ? (
        <section
          aria-labelledby="repair-reference-title"
          className="inset-panel mt-6"
        >
          <h2 className="content-title" id="repair-reference-title">
            Add a video that works
          </h2>
          <p className="mt-2 mb-4 max-w-2xl text-sm leading-6 text-ink-muted">
            Use a video from the same camera with the same resolution, frame
            rate and format. An older one is fine, or record a few seconds now.
            It shows how your camera saves its pictures. Nothing from it ends up
            in the result.
          </p>
          <FilePicker
            description="It must play normally."
            disabled={isProcessing}
            files={referenceFile ? [referenceFile] : []}
            label="Choose a working video"
            maxSizeBytes={maxVideoBytes}
            onFilesChange={openReference}
          />
        </section>
      ) : null}

      {isProcessing || (file && !result) ? (
        <div className="mt-6">
          <ToolActions label="Repair actions">
            {isProcessing ? (
              <ActionButton icon="x" onClick={cancel} tone="quiet">
                Cancel
              </ActionButton>
            ) : (
              <ClearButton onClear={() => reset()} />
            )}
          </ToolActions>
        </div>
      ) : null}

      {repair && result ? (
        <>
          {isUnchecked ? (
            <div className="mt-6">
              <ToolNotice title="Watch it before you rely on it" tone="warning">
                The picture check could not run on this device, so it is not
                certain that the second video matched. If you see no picture or
                only colored blocks, try another second video.
              </ToolNotice>
            </div>
          ) : null}
          <FileResult
            analyticsKind="video"
            onClear={() => reset()}
            previewUrl={previewUrl}
            result={result}
          />
          <div className="mt-6 grid gap-4">
            <ToolNotice title="Keep the damaged file">
              Check the whole video before you delete anything.
              {needsReference
                ? " The length of each picture was estimated, so the speed can be slightly off. If the video lies on its side, record the second video while holding the camera the same way."
                : ""}
            </ToolNotice>
            {repair.isHevc ? (
              <ToolNotice title="If there is no picture">
                This video is in H.265. VLC, iPhones, Macs and most new devices
                play it, but some browsers and older PCs do not.
              </ToolNotice>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
