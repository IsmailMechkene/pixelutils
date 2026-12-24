import type { TextPictureOptions } from "./fill";

const pixelsPerPoint = 5;
const maxPixels = 8_000_000;
const lineHeight = 1.2;
const fontFamily = "Helvetica, Arial, 'Noto Sans', sans-serif";

/** Splits text into lines that fit. Scripts without spaces break anywhere. */
function wrapText(
  text: string,
  width: number,
  measure: (text: string) => number,
) {
  return text.split("\n").flatMap((paragraph) => {
    const lines: string[] = [];
    let line = "";
    for (const word of paragraph.split(/(?<= )/)) {
      if (line && measure((line + word).trimEnd()) > width) {
        lines.push(line.trimEnd());
        line = "";
      }
      if (measure(word.trimEnd()) <= width) {
        line += word;
        continue;
      }
      for (const letter of word) {
        if (line && measure(line + letter) > width) {
          lines.push(line);
          line = "";
        }
        line += letter;
      }
    }
    lines.push(line.trimEnd());
    return lines;
  });
}

/** Draws text with the fonts of this device, on a transparent background. */
export async function drawTextPicture({
  text,
  width,
  height,
  fontSize,
  isMultiline,
  cells,
  alignment,
  color,
}: TextPictureOptions): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  const scale = Math.min(
    pixelsPerPoint,
    Math.sqrt(maxPixels / (width * height)),
  );
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No canvas available.");
  context.scale(canvas.width / width, canvas.height / height);
  context.fillStyle = `rgb(${color.map((part) => Math.round(part * 255)).join(" ")})`;
  context.textBaseline = "middle";

  const setSize = (size: number) => {
    context.font = `${size}px ${fontFamily}`;
  };
  const measure = (value: string) => context.measureText(value).width;
  const singleLine = text.replace(/\s*\n\s*/g, " ");
  const layout = (size: number) => {
    setSize(size);
    return isMultiline ? wrapText(text, width, measure) : [singleLine];
  };
  const fits = (size: number) => {
    const lines = layout(size);
    return (
      lines.length * size * lineHeight <= height &&
      (cells !== undefined || lines.every((line) => measure(line) <= width))
    );
  };
  let size = fontSize ?? (isMultiline ? 12 : Math.min(24, height * 0.8));
  if (!fontSize) while (size > 4 && !fits(size)) size -= 0.5;

  const lines = layout(size);
  if (cells) {
    context.textAlign = "center";
    const cell = width / cells;
    Array.from(singleLine).forEach((letter, index) => {
      context.fillText(letter, (index + 0.5) * cell, height / 2);
    });
  } else {
    context.textAlign = alignment;
    const x =
      alignment === "center" ? width / 2 : alignment === "right" ? width : 0;
    lines.forEach((line, index) => {
      const y = isMultiline ? (index + 0.5) * size * lineHeight : height / 2;
      context.fillText(line, x, y);
    });
  }
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  canvas.width = 1;
  if (!blob) throw new Error("No picture available.");
  return new Uint8Array(await blob.arrayBuffer());
}
