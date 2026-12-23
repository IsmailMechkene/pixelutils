import { decodeBytes } from "@/lib/file-tools/text";

const compressedSignature = 0x75465a4c; // "LZFu"
const uncompressedSignature = 0x414c454d; // "MELA"
const dictionarySize = 4096;
export const maxRtfBytes = 20 * 1024 * 1024;

// The fixed dictionary preload defined by MS-OXRTFCP.
const dictionaryPreload =
  "{\\rtf1\\ansi\\mac\\deff0\\deftab720{\\fonttbl;}{\\f0\\fnil \\froman \\fswiss " +
  "\\fmodern \\fscript \\fdecor MS Sans SerifSymbolArialTimes New RomanCourier" +
  "{\\colortbl\\red0\\green0\\blue0\r\n\\par \\pard\\plain\\f0\\fs20\\b\\i\\u\\tab\\tx";

/** Expands a PidTagRtfCompressed value. Returns undefined when it is unusable. */
export function decompressRtf(data: Uint8Array): Uint8Array | undefined {
  if (data.length < 16) return undefined;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const compressedSize = view.getUint32(0, true);
  const rawSize = view.getUint32(4, true);
  const signature = view.getUint32(8, true);
  if (rawSize > maxRtfBytes) return undefined;

  if (signature === uncompressedSignature) {
    return data.slice(16, Math.min(data.length, 16 + rawSize));
  }
  if (signature !== compressedSignature) return undefined;

  const dictionary = new Uint8Array(dictionarySize).fill(0x20);
  for (let index = 0; index < dictionaryPreload.length; index += 1) {
    dictionary[index] = dictionaryPreload.charCodeAt(index);
  }

  const output = new Uint8Array(rawSize);
  // The compressed size counts every byte after its own four-byte field.
  const end = Math.min(data.length, compressedSize + 4);
  let write = dictionaryPreload.length;
  let read = 16;
  let length = 0;

  while (read < end && length < rawSize) {
    const control = data[read++];
    for (let bit = 0; bit < 8 && length < rawSize; bit += 1) {
      if (control & (1 << bit)) {
        if (read + 1 >= end) return output.slice(0, length);
        const token = (data[read] << 8) | data[read + 1];
        read += 2;
        const offset = token >> 4;
        if (offset === write) return output.slice(0, length);
        const runLength = (token & 0xf) + 2;
        for (let step = 0; step < runLength && length < rawSize; step += 1) {
          const value = dictionary[(offset + step) % dictionarySize];
          output[length++] = value;
          dictionary[write] = value;
          write = (write + 1) % dictionarySize;
        }
      } else {
        if (read >= end) return output.slice(0, length);
        const value = data[read++];
        output[length++] = value;
        dictionary[write] = value;
        write = (write + 1) % dictionarySize;
      }
    }
  }

  return output.slice(0, length);
}

const skippedDestinations = new Set([
  "fonttbl",
  "colortbl",
  "stylesheet",
  "info",
  "pict",
  "object",
  "header",
  "footer",
]);

const wordText: Readonly<Record<string, string>> = {
  par: "\n",
  line: "\n",
  row: "\n",
  tab: "\t",
  cell: "\t",
  emdash: "—",
  endash: "–",
  bullet: "•",
  lquote: "‘",
  rquote: "’",
  ldblquote: "“",
  rdblquote: "”",
};

/** Produces a readable plain-text preview. Formatting is intentionally dropped. */
export function rtfToText(data: Uint8Array): string {
  const source = decodeBytes(data, 28591);
  const token =
    /\\([a-z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\([^a-z])|([{}])|[\r\n]+|([^\\{}\r\n]+)/gi;
  const stack: { skip: boolean; unicodeSkip: number }[] = [];
  const output: string[] = [];
  let state = { skip: false, unicodeSkip: 1 };
  let codepage = 1252;
  let pendingSkip = 0;
  let bytes: number[] = [];

  function flush() {
    // A lone 0xA0 is a non-breaking space, even in multi-byte code pages.
    if (bytes.length === 1 && bytes[0] === 0xa0) output.push("\u00a0");
    else if (bytes.length) {
      output.push(decodeBytes(Uint8Array.from(bytes), codepage));
    }
    bytes = [];
  }

  for (const match of source.matchAll(token)) {
    const [, word, parameter, hex, symbol, brace, text] = match;
    // Consecutive hex escapes can form one multi-byte character.
    if (hex === undefined) flush();

    if (brace === "{") {
      stack.push({ ...state });
      pendingSkip = 0;
    } else if (brace === "}") {
      state = stack.pop() ?? state;
      pendingSkip = 0;
    } else if (word) {
      if (word === "bin") return output.join("").trim();
      if (skippedDestinations.has(word)) state.skip = true;
      else if (word === "ansicpg") codepage = Number(parameter) || 1252;
      else if (word === "uc") state.unicodeSkip = Number(parameter ?? 1);
      else if (word === "u" && parameter && !state.skip) {
        output.push(String.fromCharCode(Number(parameter) & 0xffff));
        pendingSkip = state.unicodeSkip;
      } else if (!state.skip && Object.hasOwn(wordText, word)) {
        output.push(wordText[word]);
      }
    } else if (hex) {
      if (pendingSkip > 0) pendingSkip -= 1;
      else if (!state.skip) bytes.push(Number.parseInt(hex, 16));
    } else if (symbol) {
      if (symbol === "*") state.skip = true;
      else if (!state.skip && "\\{}".includes(symbol)) output.push(symbol);
      else if (!state.skip && symbol === "~") output.push("\u00a0");
    } else if (text && !state.skip) {
      const skipped = Math.min(pendingSkip, text.length);
      pendingSkip -= skipped;
      output.push(text.slice(skipped));
    }
  }
  flush();

  return output
    .join("")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
