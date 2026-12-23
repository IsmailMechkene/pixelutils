const codepageLabels: Readonly<Record<number, string>> = {
  874: "windows-874",
  932: "shift_jis",
  936: "gbk",
  949: "euc-kr",
  950: "big5",
  20866: "koi8-r",
  21866: "koi8-u",
  50220: "iso-2022-jp",
  51932: "euc-jp",
  54936: "gb18030",
  65001: "utf-8",
};

function getEncodingLabel(codepage: number) {
  if (codepage >= 1250 && codepage <= 1258) return `windows-${codepage}`;
  if (codepage >= 28592 && codepage <= 28606) {
    return `iso-8859-${codepage - 28590}`;
  }
  return codepageLabels[codepage] ?? "windows-1252";
}

/** Decodes text for a Windows code page, falling back to Windows-1252. */
export function decodeBytes(data: Uint8Array, codepage: number): string {
  try {
    return new TextDecoder(getEncodingLabel(codepage)).decode(data);
  } catch {
    return new TextDecoder("windows-1252").decode(data);
  }
}

export function decodeUtf16(data: Uint8Array): string {
  return new TextDecoder("utf-16le").decode(data);
}

export function trimNull(value: string): string {
  const end = value.indexOf("\0");
  return end === -1 ? value : value.slice(0, end);
}

const htmlEntities: Readonly<Record<string, string>> = {
  amp: "&",
  apos: "'",
  copy: "©",
  euro: "€",
  gt: ">",
  hellip: "…",
  laquo: "«",
  ldquo: "“",
  lsquo: "‘",
  lt: "<",
  mdash: "—",
  nbsp: "\u00a0",
  ndash: "–",
  quot: '"',
  raquo: "»",
  rdquo: "”",
  reg: "®",
  rsquo: "’",
};

function decodeEntity(entity: string, body: string) {
  if (!body.startsWith("#")) return htmlEntities[body.toLowerCase()] ?? entity;
  const code = /^#x/i.test(body)
    ? Number.parseInt(body.slice(2), 16)
    : Number.parseInt(body.slice(1), 10);
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
}

/**
 * Reduces an HTML message to plain text. The result is untrusted text: render
 * it as a text node, never as markup.
 */
export function htmlToText(html: string): string {
  return trimNull(html)
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(head|style|script|title)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/\s+/g, " ")
    .replace(/<(?:br|\/p|\/div|\/tr|\/li|\/h[1-6])\b[^>]*>/gi, "\n")
    .replace(/<\/t[dh]\s*>/gi, "\t")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, decodeEntity)
    .replace(/[ \t\u00a0]*\n[ \t\u00a0]*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
