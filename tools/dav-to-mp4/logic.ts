import {
  getProbeDuration,
  type MediaProbe,
  type MediaStream,
} from "@/tools/ffmpeg/probe";

export const maxRecordingBytes = 500 * 1024 * 1024;
export const largeRecordingBytes = 150 * 1024 * 1024;

/** How much of the start is read to recognise the format. */
export const sampleBytes = 1024 * 1024;

export class RecordingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RecordingError";
  }
}

export interface RecordingKind {
  /** With its article, so it fits "This is …". */
  readonly label: string;
  /** Forces the reader when the engine could guess wrong. */
  readonly demuxer?: "dhav" | "h264" | "hevc" | "mpeg";
  /** True for bare video data, which often states no speed or a wrong one. */
  readonly needsFrameRate?: boolean;
}

function startsWith(data: Uint8Array, text: string, offset = 0) {
  return (
    offset + text.length <= data.length &&
    Array.from(text).every(
      (character, index) => data[offset + index] === character.charCodeAt(0),
    )
  );
}

/**
 * Looks for the setup data that opens every H.264 or H.265 stream. Some
 * recorders put their own header in front, so the search is not limited to
 * the first byte.
 */
export function findRawCodec(data: Uint8Array): "h264" | "hevc" | undefined {
  let h264 = 0;
  let hevc = 0;
  for (let index = 0; index + 4 < data.length; index += 1) {
    if (data[index] !== 0 || data[index + 1] !== 0 || data[index + 2] !== 1) {
      continue;
    }
    const first = data[index + 3];
    const second = data[index + 4];
    // H.265: video, sequence and picture settings, always in layer 0.
    if ([0x40, 0x42, 0x44].includes(first) && second === 1) hevc += 1;
    // H.264: sequence settings name a known profile, then picture settings.
    else if (
      (first & 0x9f) === 7 &&
      [66, 77, 88, 100, 110, 122].includes(second)
    ) {
      h264 += 1;
    }
    index += 3;
  }
  if (hevc >= 2 && hevc >= h264) return "hevc";
  return h264 > 0 ? "h264" : undefined;
}

/** Recognises a recording by its content. The name is often misleading. */
export function identifyRecording(data: Uint8Array): RecordingKind {
  if (data.length === 0 || data.every((value) => value === 0)) {
    throw new RecordingError(
      "This file is empty. Export the recording again, and wait until the copy has finished before you unplug the drive.",
    );
  }
  if (startsWith(data, "DAHUA") || startsWith(data, "DHAV")) {
    return { label: "a Dahua DAV recording", demuxer: "dhav" };
  }
  if (startsWith(data, "IMKH")) {
    return { label: "a Hikvision recording", demuxer: "mpeg" };
  }
  if (startsWith(data, "\0\0\x01\xba")) {
    return { label: "an MPEG recording", demuxer: "mpeg" };
  }
  if (startsWith(data, "ftyp", 4)) return { label: "an MP4 or MOV video" };
  if (startsWith(data, "RIFF")) return { label: "an AVI video" };
  if (startsWith(data, "\x1aE\xdf\xa3")) return { label: "an MKV video" };
  if (startsWith(data, "0&\xb2u")) return { label: "a Windows Media video" };
  if (startsWith(data, "FLV")) return { label: "a Flash video" };
  if (data[0] === 0x47 && data[188] === 0x47 && data[376] === 0x47) {
    return { label: "a TS recording" };
  }
  const codec = findRawCodec(data);
  if (codec) {
    return {
      label:
        codec === "h264" ? "a raw H.264 recording" : "a raw H.265 recording",
      demuxer: codec,
      needsFrameRate: true,
    };
  }
  throw new RecordingError(
    "This recording uses a private or encrypted format. Play it with the program that came with the recorder, or export it again and choose MP4 or AVI.",
  );
}

export const frameRates = ["auto", "10", "12", "15", "20", "25", "30"] as const;
export type FrameRate = (typeof frameRates)[number];
export const defaultFrameRate: FrameRate = "auto";

export function getInputArguments(
  kind: RecordingKind,
  frameRate: FrameRate,
): string[] {
  return [
    // Recordings are often cut mid-frame, so missing times are filled in.
    "-fflags",
    "+genpts",
    // As an input option this also replaces a speed stated in the stream. The
    // reader's own frame rate option does not. Without it, 25 is the fallback.
    ...(kind.needsFrameRate && frameRate !== "auto" ? ["-r", frameRate] : []),
    ...(kind.demuxer ? ["-f", kind.demuxer] : []),
  ];
}

export interface RecordingPlan {
  readonly video: MediaStream;
  readonly hasSound: boolean;
  /** True when the picture can move to MP4 without losing quality. */
  readonly canCopy: boolean;
  readonly isHevc: boolean;
  readonly seconds?: number;
}

export function planConversion(probe: MediaProbe): RecordingPlan {
  const streams = probe.streams ?? [];
  const video = streams.find(
    (stream) =>
      stream.codec_type === "video" &&
      stream.codec_name !== undefined &&
      stream.codec_name !== "unknown" &&
      (stream.width ?? 0) > 0 &&
      // Encrypted recordings still name their size, but not their pixels.
      !["", "none", "unknown"].includes(stream.pix_fmt ?? ""),
  );
  if (!video) {
    throw new RecordingError(
      "No readable picture was found. The recording may be encrypted, which some recorders do by default. Export it again without a password, or choose MP4 or AVI.",
    );
  }
  const codec = video.codec_name ?? "";
  return {
    video,
    hasSound: streams.some(
      (stream) =>
        stream.codec_type === "audio" &&
        stream.codec_name !== undefined &&
        stream.codec_name !== "unknown",
    ),
    canCopy: ["h264", "hevc", "mpeg4"].includes(codec),
    isHevc: codec === "hevc",
    seconds: getProbeDuration(probe),
  };
}

/** Largest picture width for a copy that has to be encoded again. */
export const compatibleWidth = 1280;

export function getMp4Arguments({
  inputArguments,
  inputPath,
  outputPath,
  plan,
  mode,
  withSound,
}: {
  readonly inputArguments: readonly string[];
  readonly inputPath: string;
  readonly outputPath: string;
  readonly plan: RecordingPlan;
  readonly mode: "copy" | "encode";
  readonly withSound: boolean;
}): string[] {
  return [
    ...inputArguments,
    "-i",
    inputPath,
    "-map",
    `0:${plan.video.index ?? "v:0"}`,
    ...(withSound ? ["-map", "0:a:0", "-c:a", "aac", "-b:a", "96k"] : []),
    ...(mode === "copy"
      ? // Apple devices only play H.265 under this label.
        ["-c:v", "copy", ...(plan.isHevc ? ["-tag:v", "hvc1"] : [])]
      : [
          "-vf",
          `scale='min(${compatibleWidth},iw)':-2,format=yuv420p`,
          "-c:v",
          "libx264",
          "-preset",
          "veryfast",
          "-crf",
          "23",
        ]),
    "-movflags",
    "+faststart",
    "-f",
    "mp4",
    outputPath,
  ];
}

/**
 * Decodes one key frame without tolerating errors. Some recorders encrypt the
 * frames only, so everything looks normal until a player tries to show them.
 * The frame file stays empty when no key frame at the start is intact.
 */
export function getFrameCheckArguments(
  videoPath: string,
  framePath: string,
): string[] {
  return [
    "-err_detect",
    "explode",
    "-skip_frame",
    "nokey",
    "-t",
    "30",
    "-i",
    videoPath,
    "-map",
    "0:v:0",
    "-frames:v",
    "1",
    "-vf",
    "scale=64:36",
    "-f",
    "rawvideo",
    framePath,
  ];
}

export function getRecordingFilename(
  filename: string,
  mode: "copy" | "encode",
) {
  const stem = filename.replace(/\.[^.\s]{1,5}$/, "").trim() || "recording";
  return `${stem}${mode === "encode" ? "-h264" : ""}.mp4`;
}
