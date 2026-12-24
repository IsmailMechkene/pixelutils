import { sanitizeFilename } from "@/lib/file-tools/attachments";

export const maxDataBytes = 20 * 1024 * 1024;
export const maxFields = 20_000;
const maxDepth = 40;
const maxStreamBytes = 5 * 1024 * 1024;

export type FormDataProblem =
  | "pdf"
  | "unknown"
  | "damaged"
  | "encrypted"
  | "comments"
  | "adobe-data"
  | "empty";

export class FormDataError extends Error {
  constructor(readonly problem: FormDataProblem) {
    super(problem);
    this.name = "FormDataError";
  }
}

export interface FormValue {
  readonly name: string;
  /** Lists can hold several choices, everything else holds one. */
  readonly values: readonly string[];
}

export interface FormData {
  readonly format: "FDF" | "XFDF";
  /** The PDF these answers belong to, if the file names it. */
  readonly pdfName?: string;
  readonly fields: readonly FormValue[];
  /** The file ends too early, so answers may be missing. */
  readonly isCutOff: boolean;
}

type PdfValue =
  | { readonly type: "string"; readonly bytes: Uint8Array }
  | { readonly type: "name"; readonly bytes: Uint8Array }
  | { readonly type: "number"; readonly value: number }
  | { readonly type: "array"; readonly items: readonly PdfValue[] }
  | { readonly type: "dict"; readonly entries: PdfEntries }
  | { readonly type: "ref"; readonly id: number }
  | {
      readonly type: "stream";
      readonly entries: PdfEntries;
      readonly bytes: Uint8Array;
    }
  | { readonly type: "word"; readonly text: string };

type PdfEntries = ReadonlyMap<string, PdfValue>;

const latin1 = new TextDecoder("latin1");
const isSpace = (byte: number) =>
  byte === 32 || (byte >= 9 && byte <= 13) || byte === 0;
const isDelimiter = (byte: number) => "()<>[]{}/%".includes(toChar(byte));

function toChar(byte: number) {
  return String.fromCharCode(byte);
}

/** Reads the PDF object syntax that FDF files are written in. */
class FdfReader {
  position = 0;
  isCutOff = false;

  constructor(readonly data: Uint8Array) {}

  skipSpace() {
    const { data } = this;
    while (this.position < data.length) {
      const byte = data[this.position];
      if (byte === 0x25) {
        while (this.position < data.length && !this.isLineEnd()) {
          this.position += 1;
        }
      } else if (isSpace(byte)) {
        this.position += 1;
      } else {
        return;
      }
    }
  }

  private isLineEnd() {
    const byte = this.data[this.position];
    return byte === 10 || byte === 13;
  }

  private readWord() {
    const start = this.position;
    while (
      this.position < this.data.length &&
      !isSpace(this.data[this.position]) &&
      !isDelimiter(this.data[this.position])
    ) {
      this.position += 1;
    }
    // Always moves on, so that broken files cannot stop the reader.
    if (this.position === start) this.position += 1;
    return latin1.decode(this.data.subarray(start, this.position));
  }

  read(depth = 0): PdfValue | undefined {
    this.skipSpace();
    if (this.position >= this.data.length) {
      if (depth > 0) this.isCutOff = true;
      return undefined;
    }
    if (depth > maxDepth) throw new FormDataError("damaged");
    const byte = this.data[this.position];
    const next = this.data[this.position + 1];
    if (byte === 0x28) return this.readLiteral();
    if (byte === 0x2f) return this.readName();
    if (byte === 0x5b) return this.readArray(depth);
    if (byte === 0x3c) {
      return next === 0x3c ? this.readDict(depth) : this.readHex();
    }
    const start = this.position;
    const text = this.readWord();
    if (!/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(text)) return { type: "word", text };
    if (/^\d+$/.test(text)) {
      const reference = /^\d+\s+\d+\s+R(?![A-Za-z0-9])/.exec(
        latin1.decode(this.data.subarray(start, start + 40)),
      );
      if (reference) {
        this.position = start + reference[0].length;
        return { type: "ref", id: Number(text) };
      }
    }
    return { type: "number", value: Number(text) };
  }

  private readLiteral(): PdfValue {
    const { data } = this;
    const bytes: number[] = [];
    // Many programs forget to mask line breaks inside UTF-16, where they are
    // half of another letter.
    const isWide = data[this.position + 1] === 0xfe;
    let level = 1;
    this.position += 1;
    while (this.position < data.length) {
      const byte = data[this.position];
      this.position += 1;
      if (byte === 0x5c) {
        const escaped = data[this.position];
        this.position += 1;
        if (escaped >= 48 && escaped <= 55) {
          let code = escaped - 48;
          for (let digits = 1; digits < 3; digits += 1) {
            const digit = data[this.position];
            if (!(digit >= 48 && digit <= 55)) break;
            code = code * 8 + digit - 48;
            this.position += 1;
          }
          bytes.push(code & 0xff);
        } else if (escaped === 13) {
          if (data[this.position] === 10) this.position += 1;
        } else if (escaped !== 10 && escaped !== undefined) {
          const index = "nrtbf".indexOf(toChar(escaped));
          bytes.push(index >= 0 ? [10, 13, 9, 8, 12][index] : escaped);
        }
      } else if (byte === 0x28) {
        level += 1;
        bytes.push(byte);
      } else if (byte === 0x29) {
        level -= 1;
        if (level === 0)
          return { type: "string", bytes: Uint8Array.from(bytes) };
        bytes.push(byte);
      } else if (byte === 13 && !isWide) {
        if (data[this.position] === 10) this.position += 1;
        bytes.push(10);
      } else {
        bytes.push(byte);
      }
    }
    this.isCutOff = true;
    return { type: "string", bytes: Uint8Array.from(bytes) };
  }

  private readHex(): PdfValue {
    const bytes: number[] = [];
    let high = -1;
    this.position += 1;
    while (this.position < this.data.length) {
      const letter = toChar(this.data[this.position]);
      this.position += 1;
      if (letter === ">") {
        if (high >= 0) bytes.push(high * 16);
        return { type: "string", bytes: Uint8Array.from(bytes) };
      }
      const digit = Number.parseInt(letter, 16);
      if (Number.isNaN(digit)) continue;
      if (high < 0) {
        high = digit;
      } else {
        bytes.push(high * 16 + digit);
        high = -1;
      }
    }
    this.isCutOff = true;
    return { type: "string", bytes: Uint8Array.from(bytes) };
  }

  private readName(): PdfValue {
    const bytes: number[] = [];
    this.position += 1;
    while (this.position < this.data.length) {
      const byte = this.data[this.position];
      if (isSpace(byte) || isDelimiter(byte)) break;
      this.position += 1;
      const hex =
        byte === 0x23
          ? latin1.decode(this.data.subarray(this.position, this.position + 2))
          : "";
      if (/^[0-9a-f]{2}$/i.test(hex)) {
        bytes.push(Number.parseInt(hex, 16));
        this.position += 2;
      } else {
        bytes.push(byte);
      }
    }
    return { type: "name", bytes: Uint8Array.from(bytes) };
  }

  private readArray(depth: number): PdfValue {
    const items: PdfValue[] = [];
    this.position += 1;
    for (;;) {
      this.skipSpace();
      if (this.data[this.position] === 0x5d) {
        this.position += 1;
        break;
      }
      const item = this.read(depth + 1);
      if (!item || (item.type === "word" && /^endobj/.test(item.text))) break;
      if (item.type !== "word") items.push(item);
    }
    return { type: "array", items };
  }

  private readDict(depth: number): PdfValue {
    const entries = new Map<string, PdfValue>();
    this.position += 2;
    for (;;) {
      this.skipSpace();
      if (this.data[this.position] === 0x3e) {
        this.position += this.data[this.position + 1] === 0x3e ? 2 : 1;
        break;
      }
      const key = this.read(depth + 1);
      if (!key || (key.type === "word" && /^endobj/.test(key.text))) break;
      if (key.type !== "name") continue;
      this.skipSpace();
      if (this.data[this.position] === 0x3e) continue;
      const value = this.read(depth + 1);
      if (value) entries.set(latin1.decode(key.bytes), value);
    }
    return { type: "dict", entries };
  }

  /** The bytes of a stream, if one follows the dictionary just read. */
  readStream(entries: PdfEntries): PdfValue | undefined {
    const { data } = this;
    this.skipSpace();
    const start = this.position;
    if (latin1.decode(data.subarray(start, start + 6)) !== "stream") {
      return undefined;
    }
    let from = start + 6;
    if (data[from] === 13) from += 1;
    if (data[from] === 10) from += 1;
    const length = entries.get("Length");
    const isEnd = (at: number) =>
      /^\s*endstream/.test(latin1.decode(data.subarray(at, at + 13)));
    let to = length?.type === "number" ? from + length.value : -1;
    if (to < from || !isEnd(to)) {
      to = from;
      while (to < data.length && !(data[to] === 0x65 && isEnd(to))) to += 1;
      if (to >= data.length) this.isCutOff = true;
      this.position = to;
      // The last line break belongs to the keyword.
      if (data[to - 1] === 10) to -= 1;
      if (data[to - 1] === 13) to -= 1;
      to = Math.max(from, to);
    } else {
      this.position = to;
    }
    return { type: "stream", entries, bytes: data.subarray(from, to) };
  }
}

// The letters of PDFDocEncoding that differ from Latin-1.
const pdfDocLetters: Readonly<Record<number, string>> = Object.fromEntries([
  ...Array.from("˘ˇˆ˙˝˛˚˜", (letter, index) => [0x18 + index, letter]),
  ...Array.from("•†‡…—–ƒ⁄‹›−‰„“”‘’‚™ﬁﬂŁŒŠŸŽıłœšž", (letter, index) => [
    0x80 + index,
    letter,
  ]),
  [0xa0, "€"],
]);

const fdfEncodings: Readonly<Record<string, string>> = {
  utf_8: "utf-8",
  Shift_JIS: "shift_jis",
  BigFive: "big5",
  GBK: "gbk",
  UHC: "euc-kr",
};

export function decodePdfText(bytes: Uint8Array, encoding?: string): string {
  const [first, second, third] = bytes;
  if (first === 0xfe && second === 0xff) {
    // The part between two escape signs names the language of the text.
    return new TextDecoder("utf-16be")
      .decode(bytes)
      .replace(/\u001b[^\u001b]{0,12}\u001b/g, "");
  }
  if (first === 0xff && second === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes);
  }
  if (first === 0xef && second === 0xbb && third === 0xbf) {
    return new TextDecoder().decode(bytes);
  }
  const label = encoding && fdfEncodings[encoding];
  if (label) return new TextDecoder(label).decode(bytes);
  return Array.from(
    bytes,
    (byte) => pdfDocLetters[byte] ?? String.fromCharCode(byte),
  ).join("");
}

/** Names have no declared encoding. Newer programs use UTF-8. */
export function decodeName(bytes: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return latin1.decode(bytes);
  }
}

async function readStreamBytes({
  entries,
  bytes,
}: Extract<PdfValue, { type: "stream" }>) {
  const filter = entries.get("Filter");
  const names =
    filter?.type === "array" ? filter.items : filter ? [filter] : [];
  if (names.length === 0) return bytes;
  const [only] = names;
  if (
    names.length > 1 ||
    only.type !== "name" ||
    decodeName(only.bytes) !== "FlateDecode"
  ) {
    return undefined;
  }
  const reader = new Blob([new Uint8Array(bytes)])
    .stream()
    .pipeThrough(new DecompressionStream("deflate"))
    .getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > maxStreamBytes) return undefined;
      parts.push(value);
    }
  } catch {
    return undefined;
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

function normalizeLines(text: string) {
  return text.replace(/\r\n?/g, "\n");
}

export async function parseFdf(data: Uint8Array): Promise<FormData> {
  const reader = new FdfReader(data);
  const objects = new Map<number, PdfValue>();
  let trailer: PdfEntries | undefined;
  const numbers: number[] = [];
  for (;;) {
    let value = reader.read();
    if (!value) break;
    if (value.type === "number") {
      numbers.push(value.value);
      continue;
    }
    if (value.type === "word" && value.text === "obj") {
      const id = numbers.at(-2);
      value = reader.read(1);
      if (value?.type === "dict") {
        value = reader.readStream(value.entries) ?? value;
      }
      if (id !== undefined && value) objects.set(id, value);
    } else if (value.type === "word" && value.text === "trailer") {
      const next = reader.read(1);
      if (next?.type === "dict") trailer = next.entries;
    }
    numbers.length = 0;
  }
  if (trailer?.has("Encrypt")) throw new FormDataError("encrypted");

  const resolve = (value: PdfValue | undefined): PdfValue | undefined => {
    let current = value;
    for (let steps = 0; current?.type === "ref" && steps < 10; steps += 1) {
      current = objects.get(current.id);
    }
    return current?.type === "ref" ? undefined : current;
  };
  const getEntries = (value: PdfValue | undefined) => {
    const resolved = resolve(value);
    return resolved?.type === "dict" || resolved?.type === "stream"
      ? resolved.entries
      : undefined;
  };

  const roots = [getEntries(trailer?.get("Root"))];
  for (const value of objects.values()) roots.push(getEntries(value));
  const root = getEntries(roots.find((item) => item?.has("FDF"))?.get("FDF"));
  if (!root) {
    throw new FormDataError(
      reader.isCutOff && detectKind(data) === "fdf" ? "damaged" : "unknown",
    );
  }

  const encodingName = resolve(root.get("Encoding"));
  const encoding =
    encodingName?.type === "name" ? decodeName(encodingName.bytes) : undefined;
  const toText = async (
    value: PdfValue | undefined,
  ): Promise<string | undefined> => {
    const resolved = resolve(value);
    switch (resolved?.type) {
      case "string":
        return normalizeLines(decodePdfText(resolved.bytes, encoding));
      case "name":
        return decodeName(resolved.bytes);
      case "number":
        return String(resolved.value);
      case "stream": {
        const bytes = await readStreamBytes(resolved);
        return bytes && normalizeLines(decodePdfText(bytes, encoding));
      }
      default:
        return undefined;
    }
  };

  const fields: FormValue[] = [];
  const visited = new Set<PdfEntries>();
  const collect = async (
    list: PdfValue | undefined,
    parent: string,
    depth: number,
  ): Promise<void> => {
    const resolved = resolve(list);
    if (resolved?.type !== "array" || depth > maxDepth) return;
    for (const item of resolved.items) {
      const entries = getEntries(item);
      if (!entries || visited.has(entries)) continue;
      visited.add(entries);
      if (fields.length >= maxFields) throw new FormDataError("damaged");
      const own = await toText(entries.get("T"));
      const name = [parent, own].filter(Boolean).join(".");
      const value = resolve(entries.get("V"));
      if (value && name) {
        const items = value.type === "array" ? value.items : [value];
        const texts = await Promise.all(items.map(toText));
        fields.push({
          name,
          values: texts.filter((text) => text !== undefined),
        });
      }
      await collect(entries.get("Kids"), name, depth + 1);
    }
  };
  await collect(root.get("Fields"), "", 0);

  if (fields.length === 0) {
    throw new FormDataError(
      reader.isCutOff ? "damaged" : root.has("Annots") ? "comments" : "empty",
    );
  }
  const file = resolve(root.get("F"));
  const fileEntries = file?.type === "dict" ? file.entries : undefined;
  return {
    format: "FDF",
    pdfName: getLeafName(
      fileEntries
        ? ((await toText(fileEntries.get("UF"))) ??
            (await toText(fileEntries.get("F"))))
        : await toText(file),
    ),
    fields,
    isCutOff: reader.isCutOff,
  };
}

function getLeafName(path: string | undefined) {
  return path
    ? sanitizeFilename(path.split(/[?#]/)[0]) || undefined
    : undefined;
}

/** Links in XML files write spaces as %20. */
function decodeLink(link: string | null | undefined) {
  if (!link) return undefined;
  try {
    return decodeURI(link);
  } catch {
    return link;
  }
}

function getChildren(element: Element, name: string) {
  return Array.from(element.childNodes).filter(
    (node): node is Element =>
      node.nodeType === 1 && (node as Element).localName === name,
  );
}

/** Formatted text as plain lines. */
function readRichText(element: Element): string {
  const paragraphs = Array.from(element.getElementsByTagNameNS("*", "p"));
  return paragraphs.length > 0
    ? paragraphs.map((item) => item.textContent ?? "").join("\n")
    : (element.textContent ?? "").trim();
}

export function parseXfdf(document: Document): FormData {
  const root = document.documentElement as Element | null;
  if (!root || document.getElementsByTagName("parsererror").length > 0) {
    throw new FormDataError("damaged");
  }
  if (root.localName !== "xfdf") {
    throw new FormDataError(
      ["xdp", "datasets", "data", "form1"].includes(root.localName)
        ? "adobe-data"
        : "unknown",
    );
  }
  const fields: FormValue[] = [];
  const collect = (parent: Element, prefix: string, depth: number) => {
    if (depth > maxDepth) throw new FormDataError("damaged");
    for (const field of getChildren(parent, "field")) {
      const name = [prefix, field.getAttribute("name")]
        .filter(Boolean)
        .join(".");
      const values = getChildren(field, "value").map(
        (item) => item.textContent ?? "",
      );
      if (values.length === 0) {
        values.push(...getChildren(field, "value-richtext").map(readRichText));
      }
      if (name && values.length > 0) {
        if (fields.length >= maxFields) throw new FormDataError("damaged");
        fields.push({ name, values: values.map(normalizeLines) });
      }
      collect(field, name, depth + 1);
    }
  };
  for (const list of getChildren(root, "fields")) collect(list, "", 0);
  if (fields.length === 0) {
    const hasComments = getChildren(root, "annots").some((list) =>
      Array.from(list.childNodes).some((node) => node.nodeType === 1),
    );
    throw new FormDataError(hasComments ? "comments" : "empty");
  }
  return {
    format: "XFDF",
    pdfName: getLeafName(
      decodeLink(getChildren(root, "f")[0]?.getAttribute("href")),
    ),
    fields,
    isCutOff: false,
  };
}

export type FileKind = "pdf" | "fdf" | "xml" | "unknown";

/** Looks at the content, because names and endings are often wrong. */
export function detectKind(head: Uint8Array): FileKind {
  const text = latin1.decode(head.subarray(0, 1024));
  if (text.includes("%FDF-")) return "fdf";
  if (text.includes("%PDF-")) return "pdf";
  if (/^\s*<|^(?:ï»¿|þÿ|ÿþ)\s*\0?</.test(text)) return "xml";
  // Some web shops leave out the first line.
  return /\/FDF\b/.test(text) ? "fdf" : "unknown";
}

export function formatValue(values: readonly string[]) {
  return values.join("; ");
}

export function toCsv(fields: readonly FormValue[]) {
  const quote = (text: string) =>
    /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  const rows = fields.map(
    ({ name, values }) => `${quote(name)},${quote(formatValue(values))}`,
  );
  // Excel only reads UTF-8 correctly with this mark at the start.
  return `\uFEFF${["Field,Value", ...rows].join("\r\n")}\r\n`;
}

export function getStem(name: string) {
  return sanitizeFilename(name.replace(/\.(pdf|x?fdf|xml)$/i, "")) || "form";
}

/** Text of an XML file in the encoding it declares. */
export function decodeXml(bytes: Uint8Array): string {
  const [first, second] = bytes;
  let label = "utf-8";
  if (first === 0xff && second === 0xfe) label = "utf-16le";
  else if (first === 0xfe && second === 0xff) label = "utf-16be";
  else {
    const start = latin1.decode(bytes.subarray(0, 200));
    label = /encoding\s*=\s*["']([\w.:-]+)["']/i.exec(start)?.[1] ?? label;
  }
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}
