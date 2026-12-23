"use client";

import { downloadWasm } from "./wasm-download";

const coreBasePath = "/wasm/media/ffmpeg/0.12.10";

export interface FfmpegEngine {
  on: (
    event: "progress",
    callback: (event: { progress: number; time: number }) => void,
  ) => void;
  off: (
    event: "progress",
    callback: (event: { progress: number; time: number }) => void,
  ) => void;
  writeFile: (path: string, data: Uint8Array) => Promise<boolean>;
  exec: (args: string[], timeout?: number) => Promise<number>;
  ffprobe: (args: string[], timeout?: number) => Promise<number>;
  readFile: (path: string) => Promise<Uint8Array | string>;
  deleteFile: (path: string) => Promise<boolean>;
  createDir: (path: string) => Promise<boolean>;
  mount: (
    fsType: "WORKERFS",
    options: { blobs: { name: string; data: Blob }[] },
    mountPoint: string,
  ) => Promise<boolean>;
  terminate: () => void;
}

type DownloadListener = (percent: number) => void;

const downloadListeners = new Set<DownloadListener>();
let wasmDownload: Promise<Blob> | undefined;
let downloadedPercent = 0;

/** One download per visit. A failed one is forgotten, so a retry starts again. */
function loadWasm(): Promise<Blob> {
  wasmDownload ??= downloadWasm(coreBasePath, (percent) => {
    downloadedPercent = percent;
    downloadListeners.forEach((listener) => listener(percent));
  }).catch((error: unknown) => {
    wasmDownload = undefined;
    downloadedPercent = 0;
    throw error;
  });
  return wasmDownload;
}

/**
 * Starts the download while the user is still choosing settings. Call it once
 * a usable video is selected, never for a visit alone: the file is large.
 */
export function preloadFfmpeg() {
  // The run itself reports a failure, after trying again.
  loadWasm().catch(() => {});
}

export async function createFfmpegEngine(
  onDownload?: DownloadListener,
): Promise<FfmpegEngine> {
  if (onDownload) {
    downloadListeners.add(onDownload);
    if (downloadedPercent < 100) onDownload(downloadedPercent);
  }
  let wasm: Blob;
  try {
    wasm = await loadWasm();
  } finally {
    if (onDownload) downloadListeners.delete(onDownload);
  }

  const { FFmpeg } = await import("@ffmpeg/ffmpeg");
  // The package names its file systems with an enum. Plain strings spare the
  // tools a runtime import of the package.
  const engine = new FFmpeg() as unknown as FfmpegEngine &
    Pick<InstanceType<typeof FFmpeg>, "load">;
  const wasmUrl = URL.createObjectURL(wasm);
  try {
    await engine.load({
      classWorkerURL: new URL(
        `${coreBasePath}/wrapper/worker.js`,
        window.location.origin,
      ).toString(),
      coreURL: `${coreBasePath}/ffmpeg-core.js`,
      wasmURL: wasmUrl,
    });
  } finally {
    URL.revokeObjectURL(wasmUrl);
  }
  return engine;
}
