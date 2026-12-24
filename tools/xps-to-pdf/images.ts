import type { PDFContext, PDFDict, PDFDocument, PDFRef } from "pdf-lib";

import { decodeTiff } from "./tiff";

export type PdfLib = typeof import("pdf-lib");

export interface EmbeddedImage {
  /** Draws the picture into the unit square, upright. */
  readonly ref: PDFRef;
  readonly width: number;
  readonly height: number;
  /** Dots per inch, which decide how large the picture is. */
  readonly dpiX: number;
  readonly dpiY: number;
}

export type ImageKind = "jpeg" | "png" | "tiff" | "hdphoto";

export function getImageKind(bytes: Uint8Array): ImageKind | undefined {
  const [a, b, c, d] = bytes;
  if (a === 0xff && b === 0xd8) return "jpeg";
  if (a === 0x89 && b === 0x50 && c === 0x4e && d === 0x47) return "png";
  if (a === 0x49 && b === 0x49) {
    if (c === 0xbc) return "hdphoto";
    if (c === 42) return "tiff";
  }
  return a === 0x4d && b === 0x4d && d === 42 ? "tiff" : undefined;
}

const maxPixels = 100_000_000;

interface ImageInfo {
  readonly width: number;
  readonly height: number;
  readonly dpiX: number;
  readonly dpiY: number;
}

interface JpegInfo extends ImageInfo {
  readonly channels: number;
  readonly bits: number;
  /** Adobe programs store the four inks upside down. */
  readonly isAdobe: boolean;
}

/** Resolution from the Exif data of a JPEG, which is a small TIFF. */
function readExifDpi(view: DataView): number | undefined {
  if (view.byteLength < 14) return undefined;
  const little = view.getUint16(0) === 0x4949;
  const start = view.getUint32(4, little);
  if (start + 2 > view.byteLength) return undefined;
  const count = view.getUint16(start, little);
  let dpi: number | undefined;
  let unit = 2;
  for (let index = 0; index < count; index += 1) {
    const at = start + 2 + index * 12;
    if (at + 12 > view.byteLength) break;
    const tag = view.getUint16(at, little);
    if (tag === 0x128) unit = view.getUint16(at + 8, little);
    if (tag === 0x11a) {
      const value = view.getUint32(at + 8, little);
      if (value + 8 <= view.byteLength) {
        dpi = view.getUint32(value, little) / view.getUint32(value + 4, little);
      }
    }
  }
  return dpi && unit === 3 ? dpi * 2.54 : dpi;
}

function getSaneDpi(value: number | undefined) {
  return value && Number.isFinite(value) && value > 1 && value < 100_000
    ? value
    : 96;
}

export function readJpegInfo(bytes: Uint8Array): JpegInfo | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  let dpiX: number | undefined;
  let dpiY: number | undefined;
  let isAdobe = false;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) return undefined;
    const marker = bytes[offset + 1];
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    const length = view.getUint16(offset + 2);
    const start = offset + 4;
    const end = offset + 2 + length;
    if (length < 2 || end > bytes.length) return undefined;
    const name = String.fromCharCode(
      ...bytes.subarray(start, Math.min(start + 5, end)),
    );
    if (marker === 0xe0 && name.startsWith("JFIF") && length >= 14) {
      const unit = bytes[start + 7];
      const factor = unit === 1 ? 1 : unit === 2 ? 2.54 : 0;
      dpiX = view.getUint16(start + 8) * factor || undefined;
      dpiY = view.getUint16(start + 10) * factor || undefined;
    } else if (marker === 0xe1 && name.startsWith("Exif") && !dpiX) {
      dpiX = readExifDpi(
        new DataView(
          bytes.buffer,
          bytes.byteOffset + start + 6,
          Math.max(0, end - start - 6),
        ),
      );
      dpiY = dpiX;
    } else if (marker === 0xee && name === "Adobe") isAdobe = true;
    else if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    ) {
      if (length < 8) return undefined;
      const height = view.getUint16(start + 1);
      const width = view.getUint16(start + 3);
      if (!width || !height) return undefined;
      return {
        width,
        height,
        bits: bytes[start],
        channels: bytes[start + 5],
        isAdobe,
        dpiX: getSaneDpi(dpiX),
        dpiY: getSaneDpi(dpiY),
      };
    }
    offset = end;
  }
  return undefined;
}

function joinBytes(parts: readonly Uint8Array[]) {
  const output = new Uint8Array(
    parts.reduce((sum, part) => sum + part.length, 0),
  );
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

interface PngInfo extends ImageInfo {
  readonly depth: number;
  readonly colorType: number;
  readonly interlaced: boolean;
  readonly hasTransparency: boolean;
  readonly palette?: Uint8Array;
  readonly data: Uint8Array;
}

export function readPngInfo(bytes: Uint8Array): PngInfo | undefined {
  if (bytes.length < 33) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (!width || !height || width * height > maxPixels) return undefined;
  const parts: Uint8Array[] = [];
  let palette: Uint8Array | undefined;
  let hasTransparency = false;
  let dpiX: number | undefined;
  let dpiY: number | undefined;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    const start = offset + 8;
    if (type === "IEND") break;
    const data = bytes.subarray(start, start + length);
    if (type === "IDAT") parts.push(data);
    else if (type === "PLTE") palette = data;
    else if (type === "tRNS") hasTransparency = true;
    else if (type === "pHYs" && length >= 9 && bytes[start + 8] === 1) {
      dpiX = view.getUint32(start) * 0.0254;
      dpiY = view.getUint32(start + 4) * 0.0254;
    }
    offset = start + length + 4;
  }
  if (parts.length === 0) return undefined;
  return {
    width,
    height,
    depth: bytes[24],
    colorType: bytes[25],
    interlaced: bytes[28] !== 0,
    hasTransparency,
    palette,
    data: joinBytes(parts),
    dpiX: getSaneDpi(dpiX),
    dpiY: getSaneDpi(dpiY),
  };
}

function registerImage(
  context: PDFContext,
  data: Uint8Array,
  entries: Readonly<Record<string, unknown>>,
  compress = false,
): PDFRef {
  const all = {
    ...entries,
    Type: "XObject",
    Subtype: "Image",
  } as unknown as Parameters<PDFContext["stream"]>[1];
  return context.register(
    compress ? context.flateStream(data, all) : context.stream(data, all),
  );
}

async function embedPng(document: PDFDocument, bytes: Uint8Array) {
  const info = readPngInfo(bytes);
  if (!info) return undefined;
  const { width, height, depth, colorType, palette, dpiX, dpiY } = info;
  const isPlain =
    !info.interlaced &&
    !info.hasTransparency &&
    (colorType === 0 ||
      (colorType === 2 && depth === 8) ||
      (colorType === 3 && palette !== undefined && depth <= 8)) &&
    depth <= 8;
  if (!isPlain) {
    const { ref } = await document.embedPng(bytes);
    return { ref, width, height, dpiX, dpiY };
  }
  // PDF reads the compressed rows of a PNG as they are.
  const { context } = document;
  const ref = registerImage(context, info.data, {
    Width: width,
    Height: height,
    BitsPerComponent: depth,
    ColorSpace:
      colorType === 3 && palette
        ? [
            "Indexed",
            "DeviceRGB",
            Math.floor(palette.length / 3) - 1,
            context.register(context.flateStream(palette)),
          ]
        : colorType === 2
          ? "DeviceRGB"
          : "DeviceGray",
    Filter: "FlateDecode",
    DecodeParms: {
      Predictor: 15,
      Colors: colorType === 2 ? 3 : 1,
      BitsPerComponent: depth,
      Columns: width,
    },
  });
  return { ref, width, height, dpiX, dpiY };
}

function embedJpeg(context: PDFContext, bytes: Uint8Array) {
  const info = readJpegInfo(bytes);
  if (!info || info.bits !== 8) return undefined;
  const { width, height, channels, isAdobe, dpiX, dpiY } = info;
  if (![1, 3, 4].includes(channels)) return undefined;
  const ref = registerImage(context, bytes, {
    Width: width,
    Height: height,
    BitsPerComponent: 8,
    ColorSpace:
      channels === 1
        ? "DeviceGray"
        : channels === 3
          ? "DeviceRGB"
          : "DeviceCMYK",
    Filter: "DCTDecode",
    ...(channels === 4 && isAdobe ? { Decode: [1, 0, 1, 0, 1, 0, 1, 0] } : {}),
  });
  return { ref, width, height, dpiX, dpiY };
}

async function embedTiff(context: PDFContext, bytes: Uint8Array) {
  const tiff = await decodeTiff(bytes, maxPixels);
  if (!tiff) return undefined;
  const { width, height } = tiff;
  const size = {
    width,
    height,
    dpiX: getSaneDpi(tiff.dpiX),
    dpiY: getSaneDpi(tiff.dpiY),
  };
  if (tiff.type === "pixels") {
    const mask =
      tiff.alpha &&
      registerImage(
        context,
        tiff.alpha,
        {
          Width: width,
          Height: height,
          BitsPerComponent: 8,
          ColorSpace: "DeviceGray",
        },
        true,
      );
    const ref = registerImage(
      context,
      tiff.data,
      {
        Width: width,
        Height: height,
        BitsPerComponent: 8,
        ColorSpace: "DeviceRGB",
        ...(mask ? { SMask: mask } : {}),
      },
      true,
    );
    return { ref, ...size };
  }
  // Fax compression is kept. Each strip becomes a picture of its own.
  const names: Record<string, PDFRef> = {};
  const commands: string[] = [];
  let top = 0;
  tiff.strips.forEach((strip, index) => {
    const rows = Math.min(tiff.rowsPerStrip, height - top);
    if (rows <= 0) return;
    names[`I${index}`] = registerImage(context, strip, {
      Width: width,
      Height: rows,
      BitsPerComponent: 1,
      ColorSpace: "DeviceGray",
      Filter: "CCITTFaxDecode",
      DecodeParms: {
        K: tiff.k,
        Columns: width,
        Rows: rows,
        EncodedByteAlign: tiff.byteAlign,
        EndOfBlock: false,
        BlackIs1: tiff.blackIsOne,
      },
    });
    top += rows;
    commands.push(
      `q 1 0 0 ${rows / height} 0 ${1 - top / height} cm /I${index} Do Q`,
    );
  });
  const ref = context.register(
    context.flateStream(commands.join("\n"), {
      Type: "XObject",
      Subtype: "Form",
      BBox: [0, 0, 1, 1],
      Resources: context.obj({
        XObject: context.obj(names) as PDFDict,
      }) as PDFDict,
    }),
  );
  return { ref, ...size };
}

/** Adds a picture to the PDF, without a loss of quality where possible. */
export async function embedImage(
  document: PDFDocument,
  bytes: Uint8Array,
): Promise<EmbeddedImage | undefined> {
  const kind = getImageKind(bytes);
  if (kind === "jpeg") return embedJpeg(document.context, bytes);
  if (kind === "png") return embedPng(document, bytes);
  if (kind === "tiff") return embedTiff(document.context, bytes);
  return undefined;
}
