import {
  createUniqueName,
  sanitizeFilename,
} from "@/lib/file-tools/attachments";

import type { PictureProblem } from "./container";

export const maxFileBytes = 200 * 1024 * 1024;
export const maxFiles = 30;

export const outputFormats = [
  { value: "image/jpeg", label: "JPG", extension: "jpg" },
  { value: "image/png", label: "PNG", extension: "png" },
  { value: "image/webp", label: "WebP", extension: "webp" },
] as const;

export type OutputType = (typeof outputFormats)[number]["value"];

export function getOutputFormat(type: OutputType) {
  return outputFormats.find((format) => format.value === type)!;
}

export function createOutputName(
  name: string,
  type: OutputType,
  used = new Set<string>(),
) {
  const stem = sanitizeFilename(name.replace(/\.[^.]*$/, "")) || "picture";
  return createUniqueName(`${stem}.${getOutputFormat(type).extension}`, used);
}

/** The slider runs from -100 to 100, which is three stops each way. */
export function sliderToStops(value: number) {
  return (value / 100) * 3;
}

const problemMessages: Record<PictureProblem, string> = {
  empty: "This file is empty. Copy it from the PC or USB stick again.",
  "wrong-type":
    "This is not a JXR file. Choose a file that ends in .jxr, .wdp or .hdp.",
  damaged:
    "This file is damaged and cannot be read. Copy the original again, or use the PNG that is often saved next to it.",
  incomplete:
    "The end of this file is missing, so the copy or download was cut off. Copy the original file again.",
  unsupported:
    "This file stores its colors in a way that this tool does not support, such as CMYK for printing. On a Windows PC, try opening it in Photos and saving it as JPG.",
  "too-many-pixels":
    "This picture has more than 67 million pixels, which is too much for a browser. Save a smaller version on a Windows PC first.",
  memory:
    "There is not enough free memory for this picture. Close other tabs and try again, or use a computer instead of a phone.",
  encode: "This browser cannot save WebP pictures. Choose JPG or PNG instead.",
  engine:
    "The converter could not be loaded. Check your internet connection and choose the file again.",
};

export function describeProblem(problem: PictureProblem, foundType?: string) {
  if (problem !== "wrong-type" || !foundType) return problemMessages[problem];
  return `This file is ${foundType}, not a JXR file. If it belongs to an HDR screenshot, look in the same folder for a file with the same name that ends in .jxr, and choose that one.`;
}

export function describePicture(peakNits: number | undefined) {
  if (peakNits === undefined || peakNits < 85) {
    return "This picture is not HDR. Its brightness stays as it is.";
  }
  // Three digits are more than the measurement can promise.
  const step = peakNits < 1000 ? 10 : 100;
  const nits = Math.round(peakNits / step) * step;
  return `HDR picture. Its brightest spots reach about ${nits.toLocaleString("en")} nits.`;
}
