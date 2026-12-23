/** The parts of an ffprobe report that the media tools read. */
export interface MediaStream {
  readonly index?: number;
  readonly codec_type?: string;
  readonly codec_name?: string;
  readonly width?: number;
  readonly height?: number;
  /** Missing when the engine could not make sense of the picture. */
  readonly pix_fmt?: string;
  readonly channels?: number;
}

export interface MediaProbe {
  readonly format?: { readonly duration?: string };
  readonly streams?: readonly MediaStream[];
}

export function getProbeArguments(
  inputArguments: readonly string[],
  inputPath: string,
  reportPath: string,
): string[] {
  return [
    "-v",
    "error",
    "-show_entries",
    "format=duration:stream=index,codec_type,codec_name,width,height,pix_fmt,channels",
    "-of",
    "json",
    "-o",
    reportPath,
    ...inputArguments,
    inputPath,
  ];
}

export function getProbeDuration(probe: MediaProbe): number | undefined {
  const seconds = Number(probe.format?.duration);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

/** "0:07", "12:30" or "1:02:03". */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}`
    : `${minutes}:${rest}`;
}
