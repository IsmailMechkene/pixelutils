"use client";

import { useEffect, useRef, useState } from "react";

import { createFfmpegEngine, type FfmpegEngine } from "./ffmpeg-client";
import { getProbeArguments, type MediaProbe } from "./probe";

const inputFolder = "/input";
const inputPath = `${inputFolder}/source`;

/** What a tool can do with the engine while its job runs. */
export interface MediaJob {
  /** The chosen file, as the engine sees it. */
  readonly inputPath: string;
  report: (message: string) => void;
  /** Describes a file: the input by default, or something just written. */
  probe: (
    inputArguments?: readonly string[],
    path?: string,
  ) => Promise<MediaProbe>;
  /** Runs one command. Returns false when the engine reports a failure. */
  convert: (
    commandArguments: readonly string[],
    durationSeconds?: number,
  ) => Promise<boolean>;
  read: (path: string, mimeType: string) => Promise<Blob>;
}

export type MediaJobOutcome<Result> =
  { readonly cancelled: true } | { readonly cancelled: false; result: Result };

/**
 * Runs one conversion at a time in the video engine. The file is mounted, not
 * copied, so a large recording is held in memory once instead of twice.
 */
export function useMediaJob() {
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState<number>();
  const engineRef = useRef<FfmpegEngine | undefined>(undefined);
  const jobRef = useRef(0);

  useEffect(
    () => () => {
      jobRef.current += 1;
      engineRef.current?.terminate();
    },
    [],
  );

  function cancel() {
    jobRef.current += 1;
    engineRef.current?.terminate();
    engineRef.current = undefined;
    setMessage("");
    setProgress(undefined);
  }

  async function run<Result>(
    file: Blob,
    startMessage: string,
    work: (job: MediaJob) => Promise<Result>,
  ): Promise<MediaJobOutcome<Result>> {
    cancel();
    const id = jobRef.current;
    const isCurrent = () => jobRef.current === id;
    setMessage(startMessage);

    let engine: FfmpegEngine | undefined;
    try {
      engine = await createFfmpegEngine((percent) => {
        if (!isCurrent()) return;
        setMessage(
          percent < 100
            ? "Downloading the video engine (10 MB, first time only)…"
            : startMessage,
        );
        setProgress(percent < 100 ? percent : undefined);
      });
      if (!isCurrent()) return { cancelled: true };
      engineRef.current = engine;
      const running = engine;
      setMessage(startMessage);
      setProgress(undefined);

      await running.createDir(inputFolder);
      await running.mount(
        "WORKERFS",
        { blobs: [{ name: "source", data: file }] },
        inputFolder,
      );

      const result = await work({
        inputPath,
        report: (text) => {
          if (isCurrent()) setMessage(text);
        },
        probe: async (inputArguments = [], path = inputPath) => {
          await running.ffprobe(
            getProbeArguments(inputArguments, path, "probe.json"),
          );
          const report = await running.readFile("probe.json");
          return JSON.parse(
            typeof report === "string"
              ? report
              : new TextDecoder().decode(report),
          ) as MediaProbe;
        },
        convert: async (commandArguments, durationSeconds) => {
          const onProgress = ({ time }: { time: number }) => {
            const percent = (time / 1_000_000 / (durationSeconds ?? 0)) * 100;
            if (isCurrent() && Number.isFinite(percent) && percent >= 0) {
              setProgress(Math.min(100, Math.round(percent)));
            }
          };
          if (durationSeconds) running.on("progress", onProgress);
          try {
            return (await running.exec([...commandArguments])) === 0;
          } finally {
            running.off("progress", onProgress);
            if (isCurrent()) setProgress(undefined);
          }
        },
        read: async (path, mimeType) => {
          const data = await running.readFile(path);
          return new Blob(
            [typeof data === "string" ? data : new Uint8Array(data)],
            { type: mimeType },
          );
        },
      });
      return isCurrent() ? { cancelled: false, result } : { cancelled: true };
    } catch (error) {
      // Stopping the engine makes its pending call fail, which is expected.
      if (!isCurrent()) return { cancelled: true };
      throw error;
    } finally {
      engine?.terminate();
      if (engineRef.current === engine) engineRef.current = undefined;
      if (isCurrent()) {
        setMessage("");
        setProgress(undefined);
      }
    }
  }

  return { run, cancel, message, progress };
}
