import type { PictureProblem } from "./container";
import type { OutputType } from "./output";

const workerUrl = "/wasm/media/jxr/1.1.0-build.1/worker.js";
/** A broken file must not keep the page waiting for ever. */
const timeoutMs = 120_000;

export interface OpenedPicture {
  readonly width: number;
  readonly height: number;
  /** Missing when the picture is not HDR. */
  readonly peakNits?: number;
}

export interface PreviewPixels {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray<ArrayBuffer>;
}

export class ConversionError extends Error {
  constructor(
    readonly problem: PictureProblem,
    readonly foundType?: string,
  ) {
    super(problem);
  }
}

interface WorkerAnswer {
  readonly id: number;
  readonly result?: unknown;
  readonly problem?: PictureProblem;
  readonly foundType?: string;
}

interface Waiting {
  readonly resolve: (result: unknown) => void;
  readonly reject: (error: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

/** Saves a picture in browsers whose workers cannot do it. */
async function encode(
  { data, width, height }: PreviewPixels,
  { mimeType, quality }: { mimeType: OutputType; quality: number },
) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas
    .getContext("2d")
    ?.putImageData(new ImageData(data, width, height), 0, 0);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, mimeType, quality),
  );
  // Safari frees the memory of a canvas only when it has no size.
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new ConversionError("memory");
  if (blob.type !== mimeType) throw new ConversionError("encode");
  return blob;
}

/** Talks to the worker, which holds one open picture at a time. */
export class JxrClient {
  private readonly worker: Worker;
  private readonly waiting = new Map<number, Waiting>();
  private lastId = 0;
  closed = false;

  constructor() {
    this.worker = new Worker(workerUrl, { type: "module" });
    this.worker.onmessage = ({ data }: MessageEvent<WorkerAnswer>) => {
      const request = this.waiting.get(data.id);
      if (!request) return;
      this.waiting.delete(data.id);
      clearTimeout(request.timer);
      if (data.problem) {
        request.reject(new ConversionError(data.problem, data.foundType));
      } else {
        request.resolve(data.result);
      }
    };
    this.worker.onerror = () => this.close("engine");
  }

  open(file: File) {
    return this.ask<OpenedPicture>("open", { file });
  }

  preview(options: { maxSide: number; brightness: number; opaque: boolean }) {
    return this.ask<PreviewPixels>("preview", options);
  }

  async convert(options: {
    brightness: number;
    mimeType: OutputType;
    quality: number;
  }) {
    const result = await this.ask<{ blob: Blob } | PreviewPixels>(
      "convert",
      options,
    );
    return "blob" in result ? result : { blob: await encode(result, options) };
  }

  /** Stops all work and frees the memory of the picture. */
  close(problem: PictureProblem = "damaged") {
    this.closed = true;
    this.worker.terminate();
    for (const { reject, timer } of this.waiting.values()) {
      clearTimeout(timer);
      reject(new ConversionError(problem));
    }
    this.waiting.clear();
  }

  private ask<Result>(action: string, options: object) {
    return new Promise<Result>((resolve, reject) => {
      if (this.closed) {
        reject(new ConversionError("engine"));
        return;
      }
      this.lastId += 1;
      this.waiting.set(this.lastId, {
        resolve: resolve as (result: unknown) => void,
        reject,
        timer: setTimeout(() => this.close(), timeoutMs),
      });
      this.worker.postMessage({ ...options, id: this.lastId, action });
    });
  }
}
