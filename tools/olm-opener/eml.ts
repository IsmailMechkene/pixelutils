import type { MailAddress, OlmMessage } from "./message";

export interface MailFile {
  readonly name: string;
  readonly mimeType: string;
  readonly data: Uint8Array;
  /** Set when the HTML text shows this picture. */
  readonly contentId?: string;
}

export type LineBreak = "\r\n" | "\n";

const encoder = new TextEncoder();
const alphabet = encoder.encode(
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/",
);
const lineBytes = 57;

/** Base64 in lines of 76 characters, each with a line break. */
export function encodeBase64(
  data: Uint8Array,
  lineBreak: LineBreak = "\r\n",
): Uint8Array<ArrayBuffer> {
  const lines = Math.ceil(data.length / lineBytes);
  const output = new Uint8Array(
    Math.ceil(data.length / 3) * 4 + lines * lineBreak.length,
  );
  let at = 0;
  for (let index = 0; index < data.length; index += 3) {
    const left = data.length - index;
    const value =
      (data[index] << 16) |
      ((data[index + 1] ?? 0) << 8) |
      (data[index + 2] ?? 0);
    output[at++] = alphabet[value >> 18];
    output[at++] = alphabet[(value >> 12) & 63];
    output[at++] = left > 1 ? alphabet[(value >> 6) & 63] : 61;
    output[at++] = left > 2 ? alphabet[value & 63] : 61;
    if (left <= 3 || (index + 3) % lineBytes === 0) {
      if (lineBreak === "\r\n") output[at++] = 13;
      output[at++] = 10;
    }
  }
  return output;
}

const isPlainAscii = (value: string) => /^[ -~]*$/.test(value);

/** Line breaks in a value could add headers that nobody wrote. */
const cleanHeader = (value: string) =>
  value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Writes text that is not plain English as RFC 2047 encoded words. */
export function encodeWords(value: string): string {
  const text = cleanHeader(value);
  if (isPlainAscii(text) && !text.includes("=?")) return text;
  const words: string[] = [];
  let word = "";
  let bytes = 0;
  const flush = () => {
    if (!word) return;
    const packed = new TextDecoder().decode(encodeBase64(encoder.encode(word)));
    words.push(`=?UTF-8?B?${packed.replace(/\s/g, "")}?=`);
    word = "";
    bytes = 0;
  };
  // An encoded word has at most 75 characters and never splits a character.
  for (const character of text) {
    const size = encoder.encode(character).length;
    if (bytes + size > 45) flush();
    word += character;
    bytes += size;
  }
  flush();
  return words.join(" ");
}

/** Breaks a long header at its spaces. Mail programs join it again. */
function foldHeader(line: string, lineBreak: LineBreak) {
  const lines: string[] = [];
  let current = "";
  for (const word of line.split(" ")) {
    // The first word stays next to the name, because an empty first line
    // confuses some mail programs.
    const isName = lines.length === 0 && !current.includes(" ");
    if (current && !isName && current.length + 1 + word.length > 76) {
      lines.push(current);
      current = "";
    }
    current += `${current || lines.length > 0 ? " " : ""}${word}`;
  }
  return [...lines, current].join(lineBreak) + lineBreak;
}

/** Archives hold internal Exchange names and bare names as addresses too. */
const isMailAddress = (address: string) =>
  /^[^\s<>()",;:]+@[^\s<>()",;:]+$/.test(address);
const missingAddress = "address-missing@olm.invalid";

function formatAddress({ name, address }: MailAddress) {
  const cleanName = cleanHeader(
    name || (isMailAddress(address) ? "" : address),
  );
  const target = isMailAddress(address) ? address : missingAddress;
  if (!cleanName) return target;
  const label =
    isPlainAscii(cleanName) && !cleanName.includes("=?")
      ? `"${cleanName.replace(/["\\]/g, "\\$&")}"`
      : encodeWords(cleanName);
  return `${label} <${target}>`;
}

const formatAddresses = (addresses: readonly MailAddress[]) =>
  addresses.map(formatAddress).join(", ");

const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const pad = (value: number) => String(value).padStart(2, "0");

const formatClock = (date: Date) =>
  [date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds()]
    .map(pad)
    .join(":");

export function formatMailDate(time: number) {
  const date = new Date(time);
  return `${days[date.getUTCDay()]}, ${pad(date.getUTCDate())} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()} ${formatClock(date)} +0000`;
}

const formatIds = (value: string) =>
  cleanHeader(value)
    .split(/[\s,]+/)
    .map((id) => id.replace(/^<+|>+$/g, ""))
    .filter((id) => id && isPlainAscii(id))
    .map((id) => `<${id}>`)
    .join(" ");

/** Writes a file name so that every script survives, in short lines. */
function formatFilename(name: string, lineBreak: LineBreak) {
  const clean = cleanHeader(name) || "attachment";
  if (isPlainAscii(clean) && clean.length <= 60) {
    return `; filename="${clean.replace(/["\\]/g, "\\$&")}"`;
  }
  const encoded = encodeURIComponent(
    clean.replace(/[\ud800-\udfff]/gu, "_"),
  ).replace(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  const pieces = encoded.match(/(?:%..|[^%]){1,50}/g) ?? [];
  return pieces
    .map(
      (piece, index) =>
        `;${lineBreak} filename*${index}*=${index === 0 ? "UTF-8''" : ""}${piece}`,
    )
    .join("");
}

function getSafeType({ mimeType }: MailFile) {
  // Whole messages may not be sent as Base64 under their own type.
  return /^(?!message\/|multipart\/)[\w.+-]+\/[\w.+-]+$/.test(mimeType)
    ? mimeType
    : "application/octet-stream";
}

type Part = string | Uint8Array<ArrayBuffer>;

const sliceBytes = lineBytes * 64 * 1024;

/**
 * Builds a standard email as a list of pieces for a Blob. Every body is Base64,
 * whose lines never hold a space or a hyphen. So no line can be mistaken for a
 * boundary, or for the "From " line between two emails in an .mbox file.
 */
export function createEml(
  message: OlmMessage,
  files: readonly MailFile[],
  {
    lineBreak = "\r\n",
    folder,
  }: { readonly lineBreak?: LineBreak; readonly folder?: string } = {},
): Part[] {
  const parts: Part[] = [];
  const addHeader = (name: string, value: string) => {
    if (value) parts.push(foldHeader(`${name}: ${value}`, lineBreak));
  };
  const addLine = (line = "") => parts.push(line + lineBreak);
  const addBody = (data: Uint8Array) => {
    addLine("Content-Transfer-Encoding: base64");
    addLine();
    for (let start = 0; start < data.length; start += sliceBytes) {
      parts.push(
        encodeBase64(data.subarray(start, start + sliceBytes), lineBreak),
      );
    }
  };
  const addText = (type: "plain" | "html", text: string) => {
    addLine(`Content-Type: text/${type}; charset=utf-8`);
    addBody(encoder.encode(text.replace(/\r\n|\r|\n/g, "\r\n")));
  };
  const addFile = (file: MailFile, isInline: boolean) => {
    addLine(`Content-Type: ${getSafeType(file)}`);
    if (isInline) addHeader("Content-ID", formatIds(file.contentId ?? ""));
    addLine(
      `Content-Disposition: ${isInline ? "inline" : "attachment"}${formatFilename(file.name, lineBreak)}`,
    );
    addBody(file.data);
  };
  const addMultipart = (type: string, contents: readonly (() => void)[]) => {
    if (contents.length === 1) {
      contents[0]();
      return;
    }
    const boundary = `=_${type}`;
    addLine(`Content-Type: multipart/${type}; boundary="${boundary}"`);
    addLine();
    for (const addContent of contents) {
      addLine(`--${boundary}`);
      addContent();
    }
    addLine(`--${boundary}--`);
  };

  addHeader("From", formatAddresses(message.from.slice(0, 1)));
  addHeader("To", formatAddresses(message.to));
  addHeader("Cc", formatAddresses(message.cc));
  addHeader("Bcc", formatAddresses(message.bcc));
  addHeader("Reply-To", formatAddresses(message.replyTo));
  addHeader("Subject", encodeWords(message.subject));
  if (message.date !== undefined) {
    addHeader("Date", formatMailDate(message.date));
  }
  addHeader("Message-ID", formatIds(message.messageId));
  addHeader("In-Reply-To", formatIds(message.inReplyTo));
  addHeader("References", formatIds(message.references));
  if (message.priority !== "normal") {
    addHeader("X-Priority", message.priority === "high" ? "1" : "5");
  }
  addHeader("X-Folder", encodeWords(folder ?? ""));
  addLine("MIME-Version: 1.0");

  const { html, text } = message;
  const isInline = ({ contentId }: MailFile) =>
    Boolean(contentId && html?.includes(`cid:${contentId}`));
  const texts = () =>
    addMultipart("alternative", [
      ...(text || !html ? [() => addText("plain", text)] : []),
      ...(html ? [() => addText("html", html)] : []),
    ]);
  const related = () =>
    addMultipart("related", [
      texts,
      ...files.filter(isInline).map((file) => () => addFile(file, true)),
    ]);
  addMultipart("mixed", [
    related,
    ...files
      .filter((file) => !isInline(file))
      .map((file) => () => addFile(file, false)),
  ]);
  return parts;
}

/** The line that starts every email in an .mbox file. */
export function createMboxSeparator({ from, date }: OlmMessage) {
  const address = from[0]?.address ?? "";
  const time = new Date(date ?? 0);
  return `From ${isMailAddress(address) ? address : "MAILER-DAEMON"} ${days[time.getUTCDay()]} ${months[time.getUTCMonth()]} ${String(time.getUTCDate()).padStart(2)} ${formatClock(time)} ${time.getUTCFullYear()}\n`;
}
