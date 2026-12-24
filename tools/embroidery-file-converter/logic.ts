import { sanitizeFilename } from "@/lib/file-tools/attachments";

import {
  EmbroideryFileError,
  summarize,
  unitsPerMm,
  type Design,
} from "./design";
import { inputFormats, readDesign, type InputFormat } from "./readers";
import { writeDesign, type OutputFormat } from "./writers";

export const maxEmbroideryFileBytes = 32 * 1024 * 1024;

const numberFormat = new Intl.NumberFormat("en");

export function formatCount(value: number) {
  return numberFormat.format(value);
}

/** Size of a design in units of 0.1 mm, for example "101.6 x 50.8 mm". */
export function formatSize(width: number, height: number) {
  const inches = (value: number) => (value / unitsPerMm / 25.4).toFixed(2);
  const mm = (value: number) => (value / unitsPerMm).toFixed(1);
  return {
    mm: `${mm(width)} x ${mm(height)} mm`,
    inches: `${inches(width)} x ${inches(height)} in`,
  };
}

function getStem(filename: string) {
  return sanitizeFilename(filename).replace(/\.[^.]*$/, "") || "design";
}

export interface CreatedFile {
  readonly name: string;
  readonly data: Uint8Array<ArrayBuffer>;
}

function hasSameStitches(first: Design, second: Design) {
  return (
    first.x.length === second.x.length &&
    first.x.every((value, index) => value === second.x[index]) &&
    first.y.every((value, index) => value === second.y[index]) &&
    first.blocks.length === second.blocks.length &&
    first.blocks.every(
      ({ start }, index) => start === second.blocks[index]?.start,
    )
  );
}

/**
 * A wrong file can break a needle, so every new file is read again and has to
 * give exactly the same needle points and thread changes.
 */
export function convertDesign(
  design: Design,
  format: OutputFormat,
  filename: string,
  date = new Date(),
): CreatedFile {
  const stem = getStem(filename);
  const name = `${stem}.${format}`;
  const data = writeDesign(design, format, { name: stem, date });
  if (!hasSameStitches(design, readDesign(data, name).design)) {
    throw new EmbroideryFileError(
      `This design could not be written as ${format.toUpperCase()} without changing its stitches, so no file was made. Try another format.`,
    );
  }
  return { name, data };
}

export function getPictureName(filename: string) {
  return `${getStem(filename)}.png`;
}

/** The order in which to thread the machine, as plain text. */
export function createColorList(
  design: Design,
  format: InputFormat,
  filename: string,
) {
  const { width, height, stitches } = summarize(design);
  const size = formatSize(width, height);
  const lines = design.blocks.map((block, index) =>
    [
      `${index + 1}.`,
      block.color.toUpperCase(),
      block.name,
      `(${formatCount(block.end - block.start)} stitches)`,
    ]
      .filter(Boolean)
      .join(" "),
  );
  return {
    name: `${getStem(filename)}-colors.txt`,
    text: [
      sanitizeFilename(filename) || "Design",
      `${inputFormats[format].name}, ${size.mm} (${size.inches}), ${formatCount(stitches)} stitches`,
      ...(design.hasColors
        ? []
        : ["This format stores no colors. These were picked for the preview."]),
      "",
      ...lines,
      "",
    ].join("\r\n"),
  };
}
