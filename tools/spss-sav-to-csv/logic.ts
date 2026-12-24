import {
  csvStart,
  formatCsvRow,
  type CsvSeparator,
} from "@/tools/access-database-opener/csv";

import {
  readCases,
  type SpssFile,
  type SpssValue,
  type SpssVariable,
} from "./sav";

export { readSpssFile, SpssFileError } from "./sav";
export type { SpssFile, SpssValue, SpssVariable } from "./sav";

export const maxSpssBytes = 500 * 1024 * 1024;

export interface ExportOptions {
  /** "labels" writes Female, "codes" writes 2. */
  readonly values: "labels" | "codes";
  readonly separator: CsvSeparator;
  /** Leave cells blank when the value is marked as missing in SPSS. */
  readonly blankMissing: boolean;
}

const dateFormats = new Set([20, 23, 24, 28, 29, 30, 38, 39]);
const dateTimeFormats = new Set([22, 41]);
const durationFormats = new Set([21, 25, 40]);
/** SPSS counts seconds from the first day of the Gregorian calendar. */
const spssEpoch = Date.UTC(1582, 9, 14);

function formatClock(totalMs: number) {
  const pad = (value: number, length = 2) =>
    String(value).padStart(length, "0");
  const seconds = Math.floor(totalMs / 1000);
  const fraction = totalMs % 1000;
  return `${pad(Math.floor(seconds / 3600))}:${pad(
    Math.floor(seconds / 60) % 60,
  )}:${pad(seconds % 60)}${fraction ? `.${pad(fraction, 3)}` : ""}`;
}

function formatNumber(value: number, format: number): string {
  if (durationFormats.has(format)) {
    return `${value < 0 ? "-" : ""}${formatClock(Math.round(Math.abs(value) * 1000))}`;
  }
  const withTime = dateTimeFormats.has(format);
  if (!withTime && !dateFormats.has(format)) return String(value);
  const time = Math.round(value * 1000);
  const date = new Date(spssEpoch + time);
  if (
    time < 0 ||
    Number.isNaN(date.getTime()) ||
    date.getUTCFullYear() > 9999
  ) {
    return String(value);
  }
  const day = date.toISOString().slice(0, 10);
  return withTime ? `${day} ${formatClock(time % 86_400_000)}` : day;
}

export function isDateOrTime({ width, format }: SpssVariable) {
  return (
    width === 0 &&
    (dateFormats.has(format) ||
      dateTimeFormats.has(format) ||
      durationFormats.has(format))
  );
}

export function isMissingValue(
  value: SpssValue,
  { missing }: SpssVariable,
): boolean {
  if (value === null) return true;
  if (missing.values.includes(value)) return true;
  return (
    missing.range !== undefined &&
    typeof value === "number" &&
    value >= missing.range[0] &&
    value <= missing.range[1]
  );
}

export function formatCell(
  value: SpssValue,
  variable: SpssVariable,
  { values, blankMissing }: Pick<ExportOptions, "values" | "blankMissing">,
): string | null {
  if (value === null) return null;
  if (blankMissing && isMissingValue(value, variable)) return null;
  const label =
    values === "labels" ? variable.valueLabels.get(value) : undefined;
  if (label) return label;
  return typeof value === "number"
    ? formatNumber(value, variable.format)
    : value || null;
}

export function describeType(variable: SpssVariable) {
  const { width, format } = variable;
  if (width > 0) return `Text (${width})`;
  if (durationFormats.has(format)) return "Time";
  if (dateTimeFormats.has(format)) return "Date and time";
  if (dateFormats.has(format)) return "Date";
  return "Number";
}

function describeValue(value: number | string, format: number) {
  return typeof value === "number" ? formatNumber(value, format) : value;
}

export function describeValueLabels({ valueLabels, format }: SpssVariable) {
  return Array.from(
    valueLabels,
    ([value, label]) => `${describeValue(value, format)} = ${label}`,
  ).join("; ");
}

export function describeMissing({ missing, format }: SpssVariable) {
  const parts = missing.values.map((value) => describeValue(value, format));
  if (missing.range) {
    const [low, high] = missing.range;
    // SPSS stores "lowest" and "highest" as the outermost numbers it knows.
    const from = low < -1e300 ? "lowest" : describeValue(low, format);
    const to = high > 1e300 ? "highest" : describeValue(high, format);
    parts.unshift(`${from} to ${to}`);
  }
  return parts.join("; ");
}

export function createCodebookCsv(file: SpssFile, separator: CsvSeparator) {
  const rows = file.variables.map((variable) => [
    variable.name,
    variable.label,
    describeType(variable),
    describeValueLabels(variable),
    describeMissing(variable),
  ]);
  return (
    csvStart +
    [["Variable", "Label", "Type", "Value labels", "Missing values"], ...rows]
      .map((row) =>
        formatCsvRow(
          row.map((cell) => cell || null),
          separator,
        ),
      )
      .join("")
  );
}

export interface DataCsv {
  readonly parts: string[];
  readonly rowCount: number;
  /** True when the file promises more cases than it holds. */
  readonly incomplete: boolean;
}

export async function createDataCsv(
  file: SpssFile,
  options: ExportOptions,
  onProgress?: (percent: number) => void,
): Promise<DataCsv> {
  const { variables } = file;
  const numeric = variables.map(
    (variable) => variable.width === 0 && !isDateOrTime(variable),
  );
  const parts = [
    csvStart +
      formatCsvRow(
        variables.map(({ name }) => name),
        options.separator,
      ),
  ];
  let rowCount = 0;
  let failed = false;
  try {
    for await (const rows of readCases(file)) {
      parts.push(
        rows
          .map((row) =>
            formatCsvRow(
              row.map((value, index) =>
                formatCell(value, variables[index], options),
              ),
              options.separator,
              numeric,
            ),
          )
          .join(""),
      );
      rowCount += rows.length;
      if (file.caseCount) onProgress?.((rowCount / file.caseCount) * 100);
      await new Promise<void>((resolve) => setTimeout(resolve));
    }
  } catch {
    // A damaged block ends the data. The rows before it are still good.
    failed = true;
  }
  return {
    parts,
    rowCount,
    incomplete: failed || rowCount < (file.caseCount ?? 0),
  };
}

/** The first cases, for the preview. */
export async function readFirstCases(
  file: SpssFile,
  limit: number,
): Promise<{ rows: SpssValue[][]; failed: boolean }> {
  const rows: SpssValue[][] = [];
  try {
    for await (const batch of readCases(file, limit)) {
      rows.push(...batch.slice(0, limit - rows.length));
      if (rows.length >= limit) break;
    }
  } catch {
    return { rows, failed: true };
  }
  return { rows, failed: false };
}
