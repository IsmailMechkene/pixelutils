import { sanitizeFilename } from "@/lib/file-tools/attachments";
import { readBytes, readFileBoxes, readText } from "@/tools/mp4-repair/boxes";
import { getSeconds, parseMovie } from "@/tools/mp4-repair/movie";

export class PreviewFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PreviewFileError";
  }
}

export const maxPreviewBytes = 64 * 1024 ** 3;

/** What a camera file with an unusual name really is. */
export interface CameraFile {
  readonly blob: Blob;
  readonly filename: string;
  readonly mimeType: "video/mp4" | "image/jpeg";
  /**
   * "preview" is a small copy of a video, "fisheye" the picture of a 360
   * camera before stitching, "thumbnail" the still that a GoPro saves.
   */
  readonly kind: "preview" | "fisheye" | "thumbnail";
  /** What the full recording is probably called. */
  readonly originalNames: readonly string[];
  readonly width?: number;
  readonly height?: number;
  readonly seconds?: number;
  readonly hasSound?: boolean;
  readonly isHevc?: boolean;
  /** Newer 360 cameras keep each lens in a track of its own. */
  readonly videoTracks?: number;
}

/** Insta360 cameras end every file with this text, behind their own data. */
const insta360Mark = "8db42d694ccc418790edff439fe026bf";

/** The parts of an ordinary MP4. Anything behind them is for one brand only. */
const videoParts = new Set(
  "ftyp moov mdat free skip wide uuid udta meta moof mfra sidx styp".split(" "),
);

/** Camera brands name the small file after the large one. */
export function getOriginalNames(filename: string): string[] {
  const stem = filename.replace(/\.[^.]*$/, "");
  const isPreview = /\.(lrv|lrf|insv|mp4)$/i.test(filename);
  if (!isPreview) return [];

  const newGoPro = /^GL(\d{6})$/i.exec(stem);
  if (newGoPro) return [`GX${newGoPro[1]}.MP4`, `GH${newGoPro[1]}.MP4`];
  if (/^(GOPR|GP\d\d)\d{4}$/i.test(stem)) return [`${stem}.MP4`];
  if (/^DJI_/i.test(stem)) return [`${stem}.MP4`];

  const insta360 = /^(?:PRO_)?LRV_(\d{8}_\d{6})_\d\d_(\d{3})$/i.exec(stem);
  if (insta360) {
    const [, time, part] = insta360;
    return [`VID_${time}_00_${part}`, `VID_${time}_10_${part}`];
  }
  return [];
}

const damagedMessage =
  "This recording has no complete index, so it cannot play under any name. The camera probably lost power, or the copy stopped early. Copy it again, or try the MP4 Repair tool.";

/** Recognises a file by its content, because these names say very little. */
export async function openCameraFile(
  file: Blob,
  filename: string,
): Promise<CameraFile> {
  if (file.size === 0) {
    throw new PreviewFileError(
      "This file is empty. Copy it from the memory card again.",
    );
  }
  const name = sanitizeFilename(filename);
  const stem = name.replace(/\.[^.\s]{1,5}$/, "").trim() || "camera-file";
  const mark = await readBytes(file, Math.max(0, file.size - 32), file.size);
  const is360 =
    readText(mark, 0, mark.length) === insta360Mark || /\.ins[vp]$/i.test(name);

  const head = await readBytes(file, 0, 16);
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return {
      blob: file.slice(0, file.size, "image/jpeg"),
      filename: `${stem}${is360 ? "-fisheye" : ""}.jpg`,
      mimeType: "image/jpeg",
      kind: is360 ? "fisheye" : "thumbnail",
      originalNames: [],
    };
  }

  const boxes = (await readFileBoxes(file)).filter((box) =>
    videoParts.has(box.type),
  );
  if (boxes.length === 0) {
    throw new PreviewFileError(
      head.every((value) => value === 0)
        ? "This file holds no data, only zeros. Copy it from the memory card again."
        : "This is not a preview or video file from a GoPro, Insta360 or DJI camera. The Unknown File Identifier can tell you what it is.",
    );
  }
  const index = boxes.find((box) => box.type === "moov");
  if (!index || boxes.some((box) => box.statedEnd > file.size)) {
    throw new PreviewFileError(damagedMessage);
  }
  const movie = parseMovie(await readBytes(file, index.start, index.end));
  const videos =
    movie?.tracks.filter(
      (track) => track.kind === "video" && track.samples.offsets.length > 0,
    ) ?? [];
  const [video] = videos;
  if (!movie || !video) throw new PreviewFileError(damagedMessage);

  const isFull360 =
    is360 && !/^(PRO_)?LRV_/i.test(stem) && !/\.lrv$/i.test(name);
  return {
    blob: file.slice(0, boxes.at(-1)?.end, "video/mp4"),
    filename: `${stem}-${isFull360 ? "fisheye" : "preview"}.mp4`,
    mimeType: "video/mp4",
    kind: isFull360 ? "fisheye" : "preview",
    originalNames: isFull360 ? [] : getOriginalNames(name),
    width: video.width,
    height: video.height,
    seconds: getSeconds(video),
    hasSound: movie.tracks.some(
      (track) => track.kind === "sound" && track.samples.offsets.length > 0,
    ),
    isHevc: /^(hvc1|hev1|dvh)/.test(video.codec),
    videoTracks: videos.length,
  };
}
