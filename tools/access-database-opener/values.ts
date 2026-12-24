import type { Value } from "mdb-reader/browser";

import { formatFileSize } from "@/lib/file-tools/format";
import { decodeBytes } from "@/lib/file-tools/text";

import { typeCodes, viewOf } from "./jet";

/** Text for one cell. Null means the field is empty in the database. */
export type Cell = string | null;

const dayMs = 86_400_000;
const accessEpoch = Date.UTC(1899, 11, 30);

function formatDate(date: Date) {
  const iso = date.toISOString();
  return iso.startsWith("+") || iso.startsWith("-")
    ? iso.slice(0, 13)
    : iso.slice(0, 10);
}

/**
 * Access counts days since 30 December 1899. Before that day the fraction still
 * counts forward from midnight. A bare time is stored on day zero.
 */
export function formatAccessDate(value: number): Cell {
  if (!Number.isFinite(value) || Math.abs(value) > 3_000_000) return null;
  const day = Math.trunc(value);
  const time = Math.round(Math.abs(value - day) * dayMs);
  const date = new Date(accessEpoch + day * dayMs + time);
  const clock = date
    .toISOString()
    .slice(-13, -1)
    .replace(/\.000$/, "");
  if (day === 0) return clock;
  return time % dayMs === 0 ? formatDate(date) : `${formatDate(date)} ${clock}`;
}

/** Shortest text that gives the same single precision number. */
export function formatSingle(value: number) {
  for (let digits = 6; digits < 9; digits += 1) {
    const short = Number(value.toPrecision(digits));
    if (Math.fround(short) === value) return String(short);
  }
  return String(value);
}

/** Currency has four decimals. Two are enough when the others are zero. */
function trimCurrency(value: string) {
  return value.replace(/(\.\d\d\d*?)0+$/, "$1");
}

function formatScaled(value: bigint, scale: number) {
  const negative = value < BigInt(0);
  const digits = String(negative ? -value : value).padStart(scale + 1, "0");
  const split = digits.length - scale;
  return `${negative ? "-" : ""}${digits.slice(0, split)}${
    scale > 0 ? `.${digits.slice(split)}` : ""
  }`;
}

function formatBinary(bytes: Uint8Array): Cell {
  if (bytes.length === 0) return null;
  if (bytes.length > 64)
    return `[Binary data, ${formatFileSize(bytes.length)}]`;
  return `0x${Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("")}`;
}

/** Access 2000 and later squeeze Western text into one byte per character. */
export function decodeText(bytes: Uint8Array, codepage?: number): string {
  if (codepage !== undefined) return decodeBytes(bytes, codepage);
  const wide = new TextDecoder("utf-16le", { ignoreBOM: true });
  if (bytes[0] !== 0xff || bytes[1] !== 0xfe) return wide.decode(bytes);
  const output: number[] = [];
  let compressed = true;
  for (let index = 2; index < bytes.length;) {
    if (bytes[index] === 0) {
      compressed = !compressed;
      index += 1;
    } else if (compressed) {
      output.push(bytes[index], 0);
      index += 1;
    } else {
      output.push(bytes[index], bytes[index + 1] ?? 0);
      index += 2;
    }
  }
  return wide.decode(Uint8Array.from(output));
}

/** Calculated decimals use the Windows DECIMAL layout: high, low, then middle. */
function readWindowsDecimal(view: DataView) {
  const word = (offset: number) => BigInt(view.getUint32(offset, true));
  const base = BigInt(0x100000000);
  const value = (word(4) * base + word(12)) * base + word(8);
  return formatScaled(view.getUint8(3) ? -value : value, view.getUint8(2));
}

/** Decodes a column that prepareColumns marked as raw bytes. */
export function decodeRaw(
  value: Uint8Array,
  { type, calculated }: { type: number; calculated: boolean },
  codepage?: number,
): Cell {
  let bytes = value;
  if (calculated && bytes.length >= 20) {
    const length = viewOf(bytes).getUint32(16, true);
    bytes = bytes.subarray(20, 20 + length);
  }
  if (type === typeCodes.text || type === typeCodes.memo) {
    return decodeText(bytes, codepage);
  }
  if (bytes.length === 0) return null;
  const view = viewOf(bytes);
  try {
    return decodeNumber(view, type) ?? formatBinary(bytes);
  } catch {
    return formatBinary(bytes);
  }
}

function decodeNumber(view: DataView, type: number): Cell {
  switch (type) {
    case typeCodes.boolean:
      return view.getUint8(0) ? "TRUE" : "FALSE";
    case typeCodes.byte:
      return String(view.getUint8(0));
    case typeCodes.integer:
      return String(view.getInt16(0, true));
    case typeCodes.long:
      return String(view.getInt32(0, true));
    case typeCodes.bigint:
      return String(view.getBigInt64(0, true));
    case typeCodes.currency:
      return trimCurrency(formatScaled(view.getBigInt64(0, true), 4));
    case typeCodes.single:
      return formatSingle(view.getFloat32(0, true));
    case typeCodes.double:
      return String(view.getFloat64(0, true));
    case typeCodes.date:
      return formatAccessDate(view.getFloat64(0, true));
    case typeCodes.numeric:
      return readWindowsDecimal(view);
    default:
      return null;
  }
}

/**
 * mdb-reader builds "2020.01.31 10:00:00.123456700" with a year in local time
 * and the rest in UTC, so the first and last hours of a year can be one off.
 */
function formatExtendedDate(value: string): Cell {
  const match = /^(\d+)\.(\d\d)\.(\d\d) (\d\d):(\d\d):(\d\d)\.(\d+)$/.exec(
    value,
  );
  if (!match) return value || null;
  const [localYear, month, day, hour, minute, second] = match
    .slice(1, 7)
    .map(Number);
  const year =
    [localYear, localYear + 1, localYear - 1].find((candidate) => {
      const date = new Date(0);
      date.setUTCFullYear(candidate, month - 1, day);
      date.setUTCHours(hour, minute, second);
      return date.getFullYear() === localYear;
    }) ?? localYear;
  const fraction = match[7].replace(/0+$/, "");
  const clock = `${match[4]}:${match[5]}:${match[6]}${fraction && `.${fraction}`}`;
  const date = `${String(year).padStart(4, "0")}-${match[2]}-${match[3]}`;
  return clock === "00:00:00" ? date : `${date} ${clock}`;
}

/** Turns a value from mdb-reader into the text for the preview and the CSV. */
export function formatValue(value: Value | undefined, type: number): Cell {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    if (type === typeCodes.currency) return trimCurrency(value);
    if (type === typeCodes.extendedDate) return formatExtendedDate(value);
    return value;
  }
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (typeof value === "number") {
    return type === typeCodes.single ? formatSingle(value) : String(value);
  }
  if (value instanceof Date) {
    return formatAccessDate((value.getTime() - accessEpoch) / dayMs);
  }
  if (value instanceof Uint8Array) return formatBinary(value);
  return Array.isArray(value) ? null : String(value);
}
