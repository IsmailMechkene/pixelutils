/** MP4 and MOV files are a tree of boxes: a length, a four-letter type, data. */

export interface Box {
  readonly type: string;
  readonly start: number;
  /** Where the content begins, after the length and type. */
  readonly body: number;
  /** The end, but never beyond the data that exists. */
  readonly end: number;
  /** The end that the box itself claims. */
  readonly statedEnd: number;
}

export type Bytes = Uint8Array<ArrayBuffer>;

export const viewOf = (data: Uint8Array) =>
  new DataView(data.buffer, data.byteOffset, data.byteLength);

export function readText(data: Uint8Array, start: number, length: number) {
  return String.fromCharCode(...data.subarray(start, start + length));
}

/** Reads one box header. Undefined when these bytes cannot be one. */
export function readBoxHeader(
  data: Uint8Array,
  offset: number,
  start: number,
  limit: number,
): Box | undefined {
  if (offset + 8 > data.length) return undefined;
  const type = readText(data, offset + 4, 4);
  if (!/^[\xa9\x20-\x7e][\x20-\x7e]{3}$/.test(type)) return undefined;
  const view = viewOf(data);
  let size = view.getUint32(offset);
  let headerSize = 8;
  if (size === 1) {
    if (offset + 16 > data.length) return undefined;
    headerSize = 16;
    size = view.getUint32(offset + 8) * 2 ** 32 + view.getUint32(offset + 12);
  } else if (size === 0) {
    size = limit - start; // The box runs to the end of the file.
  }
  if (size < headerSize) return undefined;
  const statedEnd = start + size;
  return {
    type,
    start,
    body: start + headerSize,
    end: Math.min(statedEnd, limit),
    statedEnd,
  };
}

/** Lists the boxes in memory. Stops at the first thing that is not a box. */
export function readBoxes(data: Uint8Array, start = 0, end = data.length) {
  const boxes: Box[] = [];
  for (let position = start; position + 8 <= end;) {
    const box = readBoxHeader(data, position, position, end);
    if (!box) break;
    boxes.push(box);
    position = box.end;
  }
  return boxes;
}

const maxFileBoxes = 400_000;

/** Lists the outermost boxes of a file, reading only their headers. */
export async function readFileBoxes(
  file: Blob,
  start = 0,
  end = file.size,
): Promise<Box[]> {
  const boxes: Box[] = [];
  for (
    let position = start;
    position + 8 <= end && boxes.length < maxFileBoxes;
  ) {
    const header = await readBytes(
      file,
      position,
      Math.min(position + 16, end),
    );
    const box = readBoxHeader(header, 0, position, end);
    if (!box) break;
    boxes.push(box);
    position = box.end;
  }
  return boxes;
}

export async function readBytes(
  file: Blob,
  start: number,
  end: number,
): Promise<Bytes> {
  return new Uint8Array(await file.slice(start, end).arrayBuffer());
}

export function concat(parts: readonly Uint8Array[]): Bytes {
  const output = new Uint8Array(
    parts.reduce((total, part) => total + part.length, 0),
  );
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

export function uint32(...values: number[]): Bytes {
  const output = new Uint8Array(values.length * 4);
  const view = viewOf(output);
  values.forEach((value, index) => view.setUint32(index * 4, value));
  return output;
}

export function makeBox(type: string, ...parts: readonly Uint8Array[]): Bytes {
  const size = parts.reduce((total, part) => total + part.length, 8);
  return concat([
    uint32(size),
    Uint8Array.from(type, (character) => character.charCodeAt(0)),
    ...parts,
  ]);
}

export function findBox(data: Uint8Array, ...path: readonly string[]) {
  let current: Bytes | undefined = data as Bytes;
  for (const type of path) {
    const parent: Bytes = current;
    const [self] = readBoxes(parent);
    const box: Box | undefined =
      self && readBoxes(parent, self.body).find((item) => item.type === type);
    if (!box) return undefined;
    current = parent.subarray(box.start, box.end);
  }
  return current;
}

/**
 * Copies a box and lets `change` replace what is inside. It gets every child
 * and returns the new bytes, nothing to drop it, or the child to keep it.
 */
export function rebuildBox(
  data: Uint8Array,
  change: (type: string, child: Bytes) => readonly Uint8Array[],
): Bytes {
  const [self] = readBoxes(data);
  if (!self) return new Uint8Array(0);
  return makeBox(
    self.type,
    ...readBoxes(data, self.body).flatMap((box) =>
      change(box.type, data.subarray(box.start, box.end) as Bytes),
    ),
  );
}
