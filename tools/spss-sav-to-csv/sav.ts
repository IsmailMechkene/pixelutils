import { inflateZlib } from "@/tools/access-database-opener/inflate";

/** Reads the structure and the cases of SPSS system files (.sav and .zsav). */

export class SpssFileError extends Error {}

export type SpssValue = number | string | null;

export interface MissingValues {
  readonly values: readonly (number | string)[];
  /** Lowest and highest value of a range that counts as missing. */
  readonly range?: readonly [number, number];
}

export interface SpssVariable {
  readonly name: string;
  readonly label: string;
  /** Length in bytes for text, zero for numbers. */
  readonly width: number;
  /** SPSS display format code, for example 20 for DATE. */
  readonly format: number;
  readonly valueLabels: ReadonlyMap<number | string, string>;
  readonly missing: MissingValues;
  /** First byte of the variable inside a case. */
  readonly offset: number;
}

export interface SpssFile {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly variables: readonly SpssVariable[];
  readonly fileLabel: string;
  /** Undefined when the file does not say. */
  readonly caseCount?: number;
  readonly encoding: string;
  /** False when the encoding is only a guess. */
  readonly encodingKnown: boolean;
  readonly littleEndian: boolean;
  readonly compression: number;
  readonly bias: number;
  readonly caseBytes: number;
  readonly dataStart: number;
}

const systemMissing = -Number.MAX_VALUE;
const segmentStride = 256;
const segmentUsed = 255;
const maxCaseBytes = 64 * 1024 * 1024;

const damaged =
  "This file is damaged or incomplete, so its variables cannot be read. Get a fresh copy and try again.";

function asciiText(bytes: Uint8Array) {
  return String.fromCharCode(...bytes);
}

/** Explains what a file is when it is not an SPSS data file. */
function describeOtherFile(bytes: Uint8Array): string {
  const start = asciiText(bytes.subarray(0, 1200));
  if (start.replace(/[\r\n]/g, "").includes("SPSSPORT")) {
    return "This is an SPSS portable file (.por), an older format for moving data between computers. Open it in SPSS or the free program PSPP and save it as .sav, then try again.";
  }
  if (start.startsWith("ENCRYPTED", 8)) {
    return "This SPSS file is locked with a password. Open it in SPSS, save a copy without a password, and choose that copy.";
  }
  if (start.startsWith("PK")) {
    return /META-INF|allowing|outputViewer/i.test(start)
      ? "This is an SPSS output file (.spv). It holds finished tables and charts, not the data. Ask for the .sav file, or export the output from SPSS as PDF or Excel."
      : "This is a ZIP archive or an Office file. Unpack it first if there is a .sav file inside.";
  }
  if (start.startsWith("\u00d0\u00cf\u0011\u00e0")) {
    return "This is an older SPSS output file (.spo) or an old Office file. It does not hold the data. Ask for the .sav file.";
  }
  if (
    start.startsWith("<stata_dta>") ||
    /^[qrs][\u0001\u0002]\u0001/.test(start)
  ) {
    return "This is a Stata file (.dta), not an SPSS file. This tool reads .sav and .zsav only.";
  }
  if (start.includes("SAS FILE")) {
    return "This is a SAS file, not an SPSS file. This tool reads .sav and .zsav only.";
  }
  if (start.startsWith("[\u00c6\u00d3\u00f2")) {
    return "This SPSS file comes from a mainframe and uses a character set that this tool does not support. Open it in SPSS and save it again.";
  }
  return "This is not an SPSS data file. Choose a file that ends in .sav or .zsav.";
}

/** Keeps the position while reading and fails when the file ends too early. */
class Cursor {
  position = 0;
  readonly view: DataView;
  littleEndian = true;

  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  int32() {
    this.position += 4;
    return this.view.getInt32(this.position - 4, this.littleEndian);
  }

  int64() {
    this.position += 8;
    return Number(this.view.getBigInt64(this.position - 8, this.littleEndian));
  }

  float64() {
    this.position += 8;
    return this.view.getFloat64(this.position - 8, this.littleEndian);
  }

  take(length: number) {
    if (length < 0 || this.position + length > this.bytes.length) {
      throw new RangeError("Unexpected end of file");
    }
    this.position += length;
    return this.bytes.subarray(this.position - length, this.position);
  }
}

interface RawVariable {
  readonly name: Uint8Array;
  readonly label: Uint8Array;
  readonly width: number;
  readonly format: number;
  readonly missingCount: number;
  readonly missing: readonly Uint8Array[];
  /** Position in 8-byte units. Value labels refer to it. */
  readonly index: number;
}

interface RawLabels {
  readonly entries: readonly (readonly [Uint8Array, Uint8Array])[];
  readonly indexes: readonly number[];
}

function readVariable(cursor: Cursor, index: number) {
  const width = cursor.int32();
  const hasLabel = cursor.int32() !== 0;
  const missingCount = cursor.int32();
  // The print format holds decimals, width and type in its lowest three bytes.
  const format = (cursor.int32() >> 16) & 0xff;
  cursor.int32();
  const name = cursor.take(8);
  let label: Uint8Array = new Uint8Array(0);
  if (hasLabel) {
    const length = cursor.int32();
    label = cursor.take(length);
    cursor.take((4 - (length % 4)) % 4);
  }
  if (Math.abs(missingCount) > 3) throw new RangeError("Invalid missing count");
  const missing = Array.from({ length: Math.abs(missingCount) }, () =>
    cursor.take(8),
  );
  return { name, label, width, format, missingCount, missing, index };
}

function readValueLabels(cursor: Cursor): RawLabels {
  const count = cursor.int32();
  const entries: [Uint8Array, Uint8Array][] = [];
  for (let index = 0; index < count; index += 1) {
    const value = cursor.take(8);
    const length = cursor.take(1)[0];
    const label = cursor.take(length);
    cursor.take((8 - ((length + 1) % 8)) % 8);
    entries.push([value, label]);
  }
  if (cursor.int32() !== 4) throw new RangeError("Missing value label index");
  const indexCount = cursor.int32();
  const indexes: number[] = [];
  for (let index = 0; index < indexCount; index += 1) {
    indexes.push(cursor.int32() - 1);
  }
  return { entries, indexes };
}

const codepageNames: Readonly<Record<number, string>> = {
  932: "shift_jis",
  936: "gbk",
  949: "euc-kr",
  950: "big5",
  874: "windows-874",
  20127: "windows-1252",
  20866: "koi8-r",
  51932: "euc-jp",
  51949: "euc-kr",
  54936: "gb18030",
  65001: "utf-8",
};

function getCodepageName(code: number): string | undefined {
  if (code >= 1250 && code <= 1258) return `windows-${code}`;
  if (code >= 28591 && code <= 28606) return `iso-8859-${code - 28590}`;
  return codepageNames[code];
}

function createDecoder(label: string | undefined): TextDecoder | undefined {
  if (!label) return undefined;
  const code = /^(?:cp|ibm|windows|ms)?[-_ ]?(\d{3,5})$/i.exec(
    label.trim(),
  )?.[1];
  const candidates = [code && getCodepageName(Number(code)), label.trim()];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      return new TextDecoder(candidate);
    } catch {
      // Not a name that browsers know.
    }
  }
  return undefined;
}

const emptyMissing: MissingValues = { values: [] };

export function readSpssFile(
  bytes: Uint8Array<ArrayBuffer>,
  chosenEncoding?: string,
): SpssFile {
  const magic = asciiText(bytes.subarray(0, 4));
  if (magic !== "$FL2" && magic !== "$FL3") {
    throw new SpssFileError(describeOtherFile(bytes));
  }
  try {
    return readDictionary(bytes, chosenEncoding);
  } catch (cause) {
    if (cause instanceof SpssFileError) throw cause;
    throw new SpssFileError(damaged);
  }
}

function readDictionary(
  bytes: Uint8Array<ArrayBuffer>,
  chosenEncoding?: string,
): SpssFile {
  const cursor = new Cursor(bytes);
  cursor.position = 64;
  const layout = cursor.int32();
  if (layout !== 2 && layout !== 3) {
    cursor.littleEndian = false;
    cursor.position = 64;
    const swapped = cursor.int32();
    if (swapped !== 2 && swapped !== 3) throw new RangeError("Invalid layout");
  }
  const { littleEndian } = cursor;
  cursor.int32();
  const compression = cursor.int32();
  if (compression < 0 || compression > 2) {
    throw new SpssFileError(
      "This file uses a kind of compression that this tool does not know. Open it in SPSS and save it again as .sav.",
    );
  }
  cursor.int32();
  let caseCount = cursor.int32();
  const bias = cursor.float64();
  cursor.take(17);
  const fileLabel = cursor.take(64);
  cursor.take(3);

  const rawVariables: RawVariable[] = [];
  const rawLabels: RawLabels[] = [];
  const extensions = new Map<number, Uint8Array>();
  let caseBytes = 0;
  for (let type = cursor.int32(); type !== 999; type = cursor.int32()) {
    if (type === 2) {
      const variable = readVariable(cursor, caseBytes / 8);
      if (variable.width >= 0) rawVariables.push(variable);
      caseBytes += 8;
    } else if (type === 3) {
      rawLabels.push(readValueLabels(cursor));
    } else if (type === 6) {
      cursor.take(cursor.int32() * 80);
    } else if (type === 7) {
      const subtype = cursor.int32();
      const size = cursor.int32();
      extensions.set(subtype, cursor.take(size * cursor.int32()));
    } else {
      throw new RangeError("Unknown record");
    }
  }
  cursor.int32();
  if (rawVariables.length === 0 || caseBytes > maxCaseBytes) {
    throw new RangeError("No usable variables");
  }

  const machine = extensions.get(3);
  const machineCode =
    machine && machine.length >= 32
      ? new Cursor(machine).view.getInt32(28, littleEndian)
      : 0;
  const named = extensions.get(20);
  // Codes 2 and 3 only say "7-bit" and "8-bit", not which characters.
  const stated =
    createDecoder(named && asciiText(named)) ??
    (machineCode > 3 ? createDecoder(getCodepageName(machineCode)) : undefined);
  const decoder =
    createDecoder(chosenEncoding) ?? stated ?? new TextDecoder("windows-1252");
  const decode = (data: Uint8Array) =>
    decoder.decode(data).replace(/[\s\0]+$/, "");

  const extendedCount = extensions.get(16);
  if (extendedCount && extendedCount.length >= 16) {
    const counter = new Cursor(extendedCount);
    counter.littleEndian = littleEndian;
    counter.position = 8;
    caseCount = counter.int64();
  }

  const pairs = (subtype: number) =>
    new Map(
      decode(extensions.get(subtype) ?? new Uint8Array(0))
        .split("\t")
        .map((entry) => entry.replace(/\0/g, "").split("="))
        .filter((parts) => parts.length > 1)
        .map(([key, ...value]) => [key.toUpperCase(), value.join("=")]),
    );
  const longNames = pairs(13);
  const longWidths = pairs(14);

  const readFloat = (data: Uint8Array) =>
    new DataView(data.buffer, data.byteOffset, 8).getFloat64(0, littleEndian);
  const labelsByIndex = new Map<number, RawLabels>();
  for (const labels of rawLabels) {
    for (const index of labels.indexes) labelsByIndex.set(index, labels);
  }

  const variables: (SpssVariable & { shortName: string })[] = [];
  for (let next = 0; next < rawVariables.length; next += 1) {
    const raw = rawVariables[next];
    const shortName = decode(raw.name);
    const width = Math.max(
      raw.width,
      Number.parseInt(longWidths.get(shortName.toUpperCase()) ?? "0", 10) || 0,
    );
    // Text over 255 bytes is spread over several variables in a row.
    const segments = width > 255 ? Math.ceil(width / 252) : 1;
    if (next + segments > rawVariables.length) {
      throw new RangeError("Invalid long text");
    }
    next += segments - 1;
    const readValue = (data: Uint8Array) =>
      raw.width === 0 ? readFloat(data) : decode(data);
    const missingValues = raw.missing.map(readValue);
    const isRange = raw.missingCount < -1 && raw.width === 0;
    variables.push({
      shortName,
      name: longNames.get(shortName.toUpperCase()) || shortName,
      label: decode(raw.label),
      width,
      format: raw.format,
      valueLabels: new Map(
        labelsByIndex
          .get(raw.index)
          ?.entries.map(([value, label]) => [readValue(value), decode(label)]),
      ),
      missing: isRange
        ? {
            range: [Number(missingValues[0]), Number(missingValues[1])],
            values: missingValues.slice(2),
          }
        : missingValues.length > 0
          ? { values: missingValues }
          : emptyMissing,
      offset: raw.index * 8,
    });
  }
  // Damaged extras are not worth losing the data for.
  try {
    addLongTextDetails(variables, extensions, littleEndian, decode);
  } catch {
    // The variables stay as they are.
  }

  return {
    bytes,
    variables,
    fileLabel: decode(fileLabel),
    caseCount: caseCount >= 0 ? caseCount : undefined,
    encoding: decoder.encoding,
    encodingKnown: stated !== undefined,
    littleEndian,
    compression,
    bias,
    caseBytes,
    dataStart: cursor.position,
  };
}

type Mutable<T> = { -readonly [Key in keyof T]: T[Key] };

/** Labels and missing values of text over 8 bytes have records of their own. */
function addLongTextDetails(
  variables: (Mutable<SpssVariable> & { shortName: string })[],
  extensions: ReadonlyMap<number, Uint8Array>,
  littleEndian: boolean,
  decode: (data: Uint8Array) => string,
) {
  const findVariable = (name: Uint8Array) => {
    const text = decode(name).toUpperCase();
    return variables.find(
      (item) =>
        item.name.toUpperCase() === text ||
        item.shortName.toUpperCase() === text,
    );
  };
  const open = (subtype: number) => {
    const cursor = new Cursor(extensions.get(subtype) ?? new Uint8Array(0));
    cursor.littleEndian = littleEndian;
    return cursor;
  };
  const labels = open(21);
  while (labels.position < labels.bytes.length) {
    const variable = findVariable(labels.take(labels.int32()));
    labels.int32();
    const count = labels.int32();
    const values = new Map<string, string>();
    for (let index = 0; index < count; index += 1) {
      const value = decode(labels.take(labels.int32()));
      values.set(value, decode(labels.take(labels.int32())));
    }
    if (variable) variable.valueLabels = values;
  }
  const missing = open(22);
  while (missing.position < missing.bytes.length) {
    const variable = findVariable(missing.take(missing.int32()));
    const count = missing.take(1)[0];
    const length = missing.int32();
    const values = Array.from({ length: count }, () =>
      decode(missing.take(length)),
    );
    if (variable) variable.missing = { values };
  }
}

const chunkBytes = 4 * 1024 * 1024;

/** The packed data in pieces. A .zsav file adds ZLIB on top of the bytecode. */
async function* readPackedChunks(file: SpssFile): AsyncGenerator<Uint8Array> {
  const { bytes, dataStart } = file;
  if (file.compression === 1) {
    for (let start = dataStart; start < bytes.length; start += chunkBytes) {
      yield bytes.subarray(start, start + chunkBytes);
    }
    return;
  }
  const cursor = new Cursor(bytes);
  cursor.littleEndian = file.littleEndian;
  cursor.position = dataStart + 8;
  cursor.position = cursor.int64() + 20;
  const blockCount = cursor.int32();
  for (let index = 0; index < blockCount; index += 1) {
    cursor.int64();
    const start = cursor.int64();
    const unpackedLength = cursor.int32();
    const packedLength = cursor.int32();
    if (start < 0 || packedLength <= 0 || start + packedLength > bytes.length) {
      throw new RangeError("Invalid block");
    }
    yield await inflateZlib(
      bytes.slice(start, start + packedLength),
      Math.min(unpackedLength, 256 * 1024 * 1024),
    );
  }
}

interface CaseBatch {
  /** Whole cases as SPSS stores them without compression. */
  readonly data: Uint8Array;
  readonly count: number;
}

async function* unpackCases(
  file: SpssFile,
  batchCases: number,
): AsyncGenerator<CaseBatch> {
  const { caseBytes, littleEndian, bias } = file;
  let data = new Uint8Array(batchCases * caseBytes);
  let view = new DataView(data.buffer);
  let filled = 0;
  const codes = new Uint8Array(8);
  let codeIndex = 8;
  let rest: Uint8Array = new Uint8Array(0);

  for await (const chunk of readPackedChunks(file)) {
    let input = chunk;
    if (rest.length > 0) {
      input = new Uint8Array(rest.length + chunk.length);
      input.set(rest);
      input.set(chunk, rest.length);
    }
    let position = 0;
    let ended = false;
    for (;;) {
      if (codeIndex === 8) {
        if (position + 8 > input.length) break;
        codes.set(input.subarray(position, position + 8));
        position += 8;
        codeIndex = 0;
      }
      const code = codes[codeIndex];
      if (code === 252) {
        ended = true;
        break;
      }
      if (code === 253) {
        if (position + 8 > input.length) break;
        data.set(input.subarray(position, position + 8), filled);
        position += 8;
      } else if (code === 254) {
        data.fill(0x20, filled, filled + 8);
      } else if (code === 255) {
        view.setFloat64(filled, systemMissing, littleEndian);
      } else if (code !== 0) {
        view.setFloat64(filled, code - bias, littleEndian);
      }
      codeIndex += 1;
      if (code !== 0) filled += 8;
      if (filled === data.length) {
        yield { data, count: batchCases };
        data = new Uint8Array(batchCases * caseBytes);
        view = new DataView(data.buffer);
        filled = 0;
      }
    }
    if (ended) break;
    rest = input.slice(position);
  }
  const count = Math.floor(filled / caseBytes);
  if (count > 0) yield { data, count };
}

async function* readCaseBatches(
  file: SpssFile,
  batchCases: number,
): AsyncGenerator<CaseBatch> {
  if (file.compression !== 0) {
    yield* unpackCases(file, batchCases);
    return;
  }
  const size = batchCases * file.caseBytes;
  for (let start = file.dataStart; start < file.bytes.length; start += size) {
    const data = file.bytes.subarray(start, start + size);
    const count = Math.floor(data.length / file.caseBytes);
    if (count > 0) yield { data, count };
  }
}

function createValueReader(file: SpssFile) {
  const decoder = new TextDecoder(file.encoding);
  return (
    data: Uint8Array,
    view: DataView,
    caseStart: number,
    { width, offset }: SpssVariable,
  ): SpssValue => {
    const start = caseStart + offset;
    if (width === 0) {
      const value = view.getFloat64(start, file.littleEndian);
      return value === systemMissing || Number.isNaN(value) ? null : value;
    }
    let source = data;
    let first = start;
    if (width > 255) {
      // Each segment holds 255 bytes of text and one byte of padding.
      source = new Uint8Array(width);
      first = 0;
      for (let used = 0, from = start; used < width; from += segmentStride) {
        const length = Math.min(segmentUsed, width - used);
        source.set(data.subarray(from, from + length), used);
        used += length;
      }
    }
    let end = first + width;
    while (end > first && (source[end - 1] === 0x20 || source[end - 1] === 0)) {
      end -= 1;
    }
    // SPSS cuts long text by bytes, which can leave half a character behind.
    return decoder.decode(source.subarray(first, end)).replace(/\ufffd$/, "");
  };
}

/** All cases in batches, so that the page can do other work in between. */
export async function* readCases(
  file: SpssFile,
  maxBatchCases = 1000,
): AsyncGenerator<SpssValue[][]> {
  const batchCases = Math.max(
    1,
    Math.min(maxBatchCases, Math.floor(chunkBytes / file.caseBytes)),
  );
  const readValue = createValueReader(file);
  let remaining = file.caseCount ?? Infinity;
  for await (const { data, count } of readCaseBatches(file, batchCases)) {
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const rows: SpssValue[][] = [];
    for (let index = 0; index < Math.min(count, remaining); index += 1) {
      const start = index * file.caseBytes;
      rows.push(
        file.variables.map((variable) =>
          readValue(data, view, start, variable),
        ),
      );
    }
    remaining -= rows.length;
    if (rows.length > 0) yield rows;
    if (remaining <= 0) return;
  }
}
