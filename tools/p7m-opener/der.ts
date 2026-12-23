/** Reads the DER and BER encoding that signature files are written in. */

const maxDepth = 32;

export class DerError extends Error {
  constructor(message = "The data is not valid DER.") {
    super(message);
    this.name = "DerError";
  }
}

export interface DerNode {
  /** The whole first byte: class, constructed flag and number. */
  readonly tag: number;
  readonly start: number;
  readonly end: number;
  /** Where the next element starts. */
  readonly next: number;
  readonly data: Uint8Array;
}

/** Finds the end of an element that has no length and closes with two zeros. */
function findOpenEnd(
  data: Uint8Array,
  start: number,
  limit: number,
  depth: number,
) {
  let offset = start;
  while (offset + 2 <= limit) {
    if (data[offset] === 0 && data[offset + 1] === 0) return offset;
    offset = readNode(data, offset, limit, depth + 1).next;
  }
  throw new DerError();
}

export function readNode(
  data: Uint8Array,
  offset = 0,
  limit = data.length,
  depth = 0,
): DerNode {
  if (depth > maxDepth || offset + 2 > limit) throw new DerError();
  const tag = data[offset];
  // Tag numbers above 30 use extra bytes. Signature files never need them.
  if ((tag & 0x1f) === 0x1f) throw new DerError();

  const first = data[offset + 1];
  let start = offset + 2;
  if (first === 0x80) {
    if ((tag & 0x20) === 0) throw new DerError();
    const end = findOpenEnd(data, start, limit, depth);
    return { tag, start, end, next: end + 2, data };
  }
  let length = first;
  if (first > 0x80) {
    const count = first & 0x7f;
    if (count > 6 || start + count > limit) throw new DerError();
    length = 0;
    for (let index = 0; index < count; index += 1) {
      length = length * 256 + data[start + index];
    }
    start += count;
  }
  const end = start + length;
  if (end > limit) throw new DerError();
  return { tag, start, end, next: end, data };
}

export function readChildren(node: DerNode): DerNode[] {
  const children: DerNode[] = [];
  let offset = node.start;
  while (offset < node.end) {
    const child = readNode(node.data, offset, node.end);
    children.push(child);
    offset = child.next;
  }
  return children;
}

export function getBytes(node: DerNode): Uint8Array {
  return node.data.subarray(node.start, node.end);
}

/** Joins an octet string, which BER may store in many small pieces. */
export function getOctets(node: DerNode): Uint8Array<ArrayBuffer> {
  const pieces: Uint8Array[] = [];
  const collect = (item: DerNode, depth: number) => {
    if (depth > maxDepth) throw new DerError();
    if ((item.tag & 0x20) === 0) pieces.push(getBytes(item));
    else readChildren(item).forEach((child) => collect(child, depth + 1));
  };
  collect(node, 0);

  const result = new Uint8Array(
    pieces.reduce((total, piece) => total + piece.length, 0),
  );
  let offset = 0;
  for (const piece of pieces) {
    result.set(piece, offset);
    offset += piece.length;
  }
  return result;
}

export function getObjectId(node: DerNode): string {
  if (node.tag !== 0x06) throw new DerError();
  const parts: number[] = [];
  let value = 0;
  for (const byte of getBytes(node)) {
    value = value * 128 + (byte & 0x7f);
    if ((byte & 0x80) === 0) {
      parts.push(value);
      value = 0;
    }
  }
  const [head = 0, ...rest] = parts;
  const root = Math.min(2, Math.floor(head / 40));
  return [root, head - root * 40, ...rest].join(".");
}

const textEncodings: Readonly<Record<number, string>> = {
  0x0c: "utf-8",
  0x14: "windows-1252",
  0x1e: "utf-16be",
};

export function getText(node: DerNode): string {
  return new TextDecoder(textEncodings[node.tag] ?? "utf-8")
    .decode(getBytes(node))
    .replace(
      /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g,
      "",
    )
    .trim();
}

/** Reads UTCTime and GeneralizedTime. Both are in UTC in signature files. */
export function getTime(node: DerNode): Date | undefined {
  const match =
    /^(\d{2}|\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(?:\.\d+)?Z$/.exec(
      getText(node),
    );
  if (!match) return undefined;
  const [, yearText, ...rest] = match;
  let year = Number(yearText);
  if (yearText.length === 2) year += year < 50 ? 2000 : 1900;
  const [month, day, hour, minute, second = 0] = rest.map((part) =>
    Number(part ?? 0),
  );
  const date = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  return Number.isNaN(date.getTime()) ? undefined : date;
}
