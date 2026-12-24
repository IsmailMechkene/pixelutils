import { sanitizeFilename } from "@/lib/file-tools/attachments";

import {
  createBudget,
  MetafileError,
  type Budget,
  type Drawing,
} from "./drawing";
import { isEmf, parseEmf } from "./emf";
import { isWmf, parseWmf } from "./wmf";

export const maxMetafileBytes = 64 * 1024 * 1024;
export const maxUnpackedBytes = 256 * 1024 * 1024;
export const maxFiles = 100;
/** Safari refuses canvases above about 16.7 million pixels. */
export const maxCanvasPixels = 16_000_000;
export const maxCanvasSide = 8192;
export const metafileAccept = ".emf,.wmf,.emz,.wmz";

const maxNesting = 4;

/** Turns the bytes of an EMF or WMF file into a list of drawing commands. */
export function parseMetafile(
  bytes: Uint8Array,
  budget: Budget = createBudget(),
  depth = 0,
): Drawing {
  const parseNested = (nested: Uint8Array) => {
    if (depth >= maxNesting) return undefined;
    try {
      return parseMetafile(nested, budget, depth + 1);
    } catch (error) {
      if (error instanceof MetafileError && error.problem !== "too-complex") {
        return undefined;
      }
      throw error;
    }
  };
  if (isEmf(bytes)) return parseEmf({ bytes, budget, parseNested });
  if (isWmf(bytes)) return parseWmf({ bytes, budget, parseEmf: parseNested });
  throw new MetafileError("not-metafile");
}

export function isGzip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/** Unpacks .emz and .wmz files. What is left of a damaged file is kept. */
export async function unpackGzip(
  bytes: Uint8Array<ArrayBuffer>,
  maxBytes = maxUnpackedBytes,
): Promise<Uint8Array> {
  const reader = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"))
    .getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) {
        await reader.cancel();
        throw new MetafileError("too-large");
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof MetafileError) throw error;
    if (total === 0) throw new MetafileError("damaged");
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
}

export async function readMetafile(
  bytes: Uint8Array<ArrayBuffer>,
): Promise<Drawing> {
  return parseMetafile(isGzip(bytes) ? await unpackGzip(bytes) : bytes);
}

/** What a file is when it is not a metafile, for a helpful message. */
export function getOtherFormat(bytes: Uint8Array): string | undefined {
  const start = String.fromCharCode(...bytes.subarray(0, 12));
  if (start.startsWith("\x89PNG")) return "a PNG picture";
  if (start.startsWith("\xff\xd8")) return "a JPG picture";
  if (start.startsWith("GIF8")) return "a GIF picture";
  if (start.startsWith("%PDF")) return "a PDF";
  if (start.startsWith("%!PS") || start.startsWith("\xc5\xd0\xd3\xc6")) {
    return "an EPS drawing";
  }
  if (start.startsWith("PK")) {
    return "a ZIP or Office file. Open it first and save the picture out of it";
  }
  if (/^\s*<(\?xml|svg)/i.test(start)) return "an SVG or other XML file";
  if (start.startsWith("\xd0\xcf\x11\xe0")) return "an older Office document";
  return undefined;
}

export function getProblemMessage(error: unknown, bytes?: Uint8Array): string {
  const problem = error instanceof MetafileError ? error.problem : undefined;
  if (problem === "not-metafile") {
    const other = bytes && getOtherFormat(bytes);
    return other
      ? `This is not an EMF or WMF picture. It looks like ${other}.`
      : "This is not an EMF or WMF picture. Check that you picked the right file.";
  }
  if (problem === "damaged") {
    return "The file is damaged and nothing in it can be drawn. Save or download it again and retry.";
  }
  if (problem === "empty") {
    return "The file is a valid picture, but there is nothing drawn in it.";
  }
  if (problem === "too-complex") {
    return "This drawing is too complex for the browser. Open it in Office or LibreOffice and save it as PNG there.";
  }
  if (problem === "too-large") {
    return "The picture unpacks to more than 256 MB, which is too large for the browser.";
  }
  return "This file could not be drawn. Save or download it again and retry.";
}

export interface OutputSize {
  readonly width: number;
  readonly height: number;
  /** The wish was larger than a browser can draw. */
  readonly limited: boolean;
}

/** The size in pixels for a zoom factor or for a wished width. */
export function getOutputSize(
  drawing: Pick<Drawing, "width" | "height">,
  wish: { readonly scale: number } | { readonly width: number },
): OutputSize {
  const naturalWidth = Math.max(drawing.width, 0.01);
  const naturalHeight = Math.max(drawing.height, 0.01);
  const scale =
    "scale" in wish ? wish.scale : Math.max(1, wish.width) / naturalWidth;
  const largest = Math.min(
    maxCanvasSide / Math.max(naturalWidth, naturalHeight),
    Math.sqrt(maxCanvasPixels / (naturalWidth * naturalHeight)),
  );
  const used = Math.min(scale, largest);
  return {
    width: Math.max(1, Math.round(naturalWidth * used)),
    height: Math.max(1, Math.round(naturalHeight * used)),
    limited: scale > largest * 1.001,
  };
}

export function getOutputName(name: string, extension: "png" | "svg"): string {
  const stem = sanitizeFilename(name).replace(/\.(emf|wmf|emz|wmz)$/i, "");
  return `${stem || "picture"}.${extension}`;
}

/** "text, a texture and gradients" */
export function joinList(items: readonly string[]): string {
  if (items.length < 2) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
