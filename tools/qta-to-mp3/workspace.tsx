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
import { Select, type SelectOption } from "@/components/ui/select";
import { formatFileSize } from "@/lib/file-tools/format";
import { createObjectUrlHandle } from "@/lib/file-tools/object-url";
import type { FileToolResult, FileToolStatus } from "@/lib/file-tools/types";
import { preloadFfmpeg } from "@/tools/ffmpeg/ffmpeg-client";
import { formatDuration, getProbeDuration } from "@/tools/ffmpeg/probe";
import { useMediaJob } from "@/tools/ffmpeg/use-media-job";

import {
  audioFormats,
  canCopyToM4a,
  describeVoiceMemo,
  getAudioFilename,
  getConversionArguments,
  getFormatError,
  maxVoiceMemoBytes,
  readTracks,
  VoiceMemoError,
  type AudioFormat,
  type VoiceMemo,
} from "./logic";

const formatOptions = audioFormats.map(({ id, label, description }) => ({
  value: id,
  label: `${label} (${description.toLowerCase()})`,
})) satisfies readonly SelectOption<AudioFormat>[];

const allLayers = "all";

function describe({ layers, seconds }: VoiceMemo) {
  const length = seconds > 0 ? `, ${formatDuration(seconds)} long` : "";
  return layers.length > 1
    ? `Voice memo with ${layers.length} layers${length}.`
    : `Voice memo${length}.`;
}

// Recordings are private, so this tool never records local history.
export default function QtaToMp3Workspace() {
  const [file, setFile] = useState<File>();
  const [memo, setMemo] = useState<VoiceMemo>();
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [message, setMessage] = useState("");
  const [format, setFormat] = useState<AudioFormat>("mp3");
  const [layer, setLayer] = useState(allLayers);
  const [result, setResult] = useState<FileToolResult>();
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
    setFile(nextFile);
    setMemo(undefined);
    setLayer(allLayers);
    setMessage("");
    setStatus(nextFile ? "processing" : "idle");
    return latestFile.current;
  }

  async function openFile(files: readonly File[]) {
    const nextFile = files[0];
    const request = reset(nextFile);
    if (!nextFile) return;
    try {
      const nextMemo = describeVoiceMemo(await readTracks(nextFile));
      if (request !== latestFile.current) return;
      setMemo(nextMemo);
      setMessage(describe(nextMemo));
      setStatus("ready");
      preloadFfmpeg();
    } catch (error) {
      if (request !== latestFile.current) return;
      setMessage(
        error instanceof VoiceMemoError
          ? error.message
          : "This file could not be read. Save it to your device again and retry.",
      );
      setStatus("error");
    }
  }

  async function convert() {
    if (!file || !memo) return;
    const layers =
      layer === allLayers ? memo.layers : [memo.layers[Number(layer)]];
    const formatError = getFormatError(format, memo.seconds);
    if (formatError) {
      setMessage(formatError);
      setStatus("error");
      return;
    }

    showResult();
    setMessage("");
    setStatus("processing");
    const output = `output.${format}`;
    const mimeType =
      audioFormats.find((item) => item.id === format)?.mimeType ?? "";
    try {
      const outcome = await job.run(
        file,
        "Converting your voice memo…",
        async ({ inputPath, convert: runCommand, probe, read }) => {
          const converted = await runCommand(
            getConversionArguments(inputPath, output, layers, format),
            memo.seconds,
          );
          const blob = converted ? await read(output, mimeType) : undefined;
          if (!blob?.size) {
            throw new VoiceMemoError(
              "This memo could not be converted. Try another format, or share the memo from your iPhone again.",
            );
          }
          return { blob, seconds: getProbeDuration(await probe([], output)) };
        },
      );
      if (outcome.cancelled) return;
      const { blob, seconds } = outcome.result;
      const notes = [
        layers.length > 1
          ? `${layers.length === 2 ? "Both" : `All ${layers.length}`} layers are mixed.`
          : "",
        format === "m4a" && canCopyToM4a(layers)
          ? "The sound was copied without any quality loss."
          : "",
        memo.hasSpatialAudio
          ? "The standard version was used, because only Apple devices play the spatial one."
          : "",
      ];
      showResult({
        blob,
        filename: getAudioFilename(file.name, format),
        mimeType,
        summary: notes.filter(Boolean).join(" ") || undefined,
        before: [{ label: "File size", value: formatFileSize(file.size) }],
        after: seconds
          ? [{ label: "Length", value: formatDuration(seconds) }]
          : undefined,
      });
      setStatus("success");
    } catch (error) {
      setMessage(
        error instanceof VoiceMemoError
          ? error.message
          : "The conversion did not finish. Check your connection, close other tabs, and try again.",
      );
      setStatus("error");
    }
  }

  function cancel() {
    job.cancel();
    setStatus("ready");
    setMessage("Cancelled. Your memo is still selected.");
  }

  const isProcessing = status === "processing";

  return (
    <div>
      <FilePicker
        description=".qta and .m4a recordings from an iPhone, iPad or Mac."
        disabled={isProcessing}
        expectedOutput="An MP3, M4A or WAV file that plays on any device."
        files={file ? [file] : []}
        label="Choose a voice memo or drop it here"
        maxSizeBytes={maxVoiceMemoBytes}
        onFilesChange={openFile}
      />
      <ProcessingStatus
        message={(isProcessing ? job.message : "") || message || undefined}
        progress={job.progress}
        status={status}
      />
      {file && memo ? (
        <section aria-labelledby="memo-settings" className="inset-panel mt-6">
          <h2 className="content-title" id="memo-settings">
            Save as
          </h2>
          <div className="mt-4 grid gap-5 sm:grid-cols-2">
            <Select
              disabled={isProcessing}
              id="memo-format"
              label="Format"
              onChange={setFormat}
              options={formatOptions}
              value={format}
            />
            {memo.layers.length > 1 ? (
              <Select
                description="Layers are takes recorded on top of each other."
                disabled={isProcessing}
                id="memo-layer"
                label="Sound"
                onChange={setLayer}
                options={[
                  { value: allLayers, label: "All layers together" },
                  ...memo.layers.map((_, index) => ({
                    value: String(index),
                    label: `Only layer ${index + 1}`,
                  })),
                ]}
                value={layer}
              />
            ) : null}
          </div>
          <div className="action-bar">
            <ToolActions label="Voice memo actions">
              {isProcessing ? (
                <ActionButton icon="x" onClick={cancel} tone="quiet">
                  Cancel
                </ActionButton>
              ) : (
                <>
                  <ActionButton onClick={() => void convert()} tone="primary">
                    Convert to {format.toUpperCase()}
                  </ActionButton>
                  <ClearButton onClear={() => reset()} />
                </>
              )}
            </ToolActions>
          </div>
        </section>
      ) : null}
      {result ? (
        <FileResult
          analyticsKind="audio"
          onClear={() => reset()}
          previewUrl={previewUrl}
          result={result}
        />
      ) : null}
    </div>
  );
}
