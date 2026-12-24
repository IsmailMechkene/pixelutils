/** Reads TrueType and OpenType fonts and cuts them down to the used glyphs. */

export class FontError extends Error {}

/**
 * Fonts in XPS files are scrambled with the GUID in their own name. Returns
 * the font unchanged when the name holds none.
 */
export function unscrambleFont(bytes: Uint8Array, name: string): Uint8Array {
  const guid =
    /([0-9a-f]{8})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{4})-?([0-9a-f]{12})/i.exec(
      name.split("/").pop() ?? "",
    );
  if (!guid || bytes.length < 32) return bytes;
  const key = (guid.slice(1).join("").match(/../g) ?? [])
    .map((pair) => Number.parseInt(pair, 16))
    .reverse();
  const output = bytes.slice();
  for (let index = 0; index < 32; index += 1) output[index] ^= key[index % 16];
  return output;
}

export function isFont(bytes: Uint8Array): boolean {
  const start = String.fromCharCode(...bytes.subarray(0, 4));
  return ["\0\x01\0\0", "OTTO", "true", "ttcf"].includes(start);
}

interface Table {
  readonly offset: number;
  readonly length: number;
}

const keptTables = ["cvt ", "fpgm", "head", "hhea", "hmtx", "maxp", "prep"];
/** Readers expect more of a font whose outlines are not TrueType. */
const keptCffTables = [
  "CFF ",
  "OS/2",
  "cmap",
  "head",
  "hhea",
  "hmtx",
  "maxp",
  "name",
  "post",
];

export class XpsFont {
  readonly isCff: boolean;
  readonly unitsPerEm: number;
  readonly glyphCount: number;
  /** Bounds of all glyphs, in font units. */
  readonly box: readonly [number, number, number, number];
  readonly ascent: number;
  readonly descent: number;
  private readonly view: DataView;
  private readonly tables = new Map<string, Table>();
  private readonly metricCount: number;
  private readonly lookup: (code: number) => number;

  constructor(
    private readonly bytes: Uint8Array,
    /** Position inside a font collection. */
    index = 0,
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const { view } = this;
    if (bytes.length < 12 || !isFont(bytes)) throw new FontError("not a font");
    let start = 0;
    if (view.getUint32(0) === 0x74746366) {
      if (index >= view.getUint32(8)) throw new FontError("no such font");
      start = view.getUint32(12 + index * 4);
    }
    const count = view.getUint16(start + 4);
    for (let at = start + 12; at < start + 12 + count * 16; at += 16) {
      const tag = String.fromCharCode(...bytes.subarray(at, at + 4));
      const offset = view.getUint32(at + 8);
      const length = Math.min(view.getUint32(at + 12), bytes.length - offset);
      if (length > 0) this.tables.set(tag, { offset, length });
    }
    const head = this.getTable("head", 54);
    const maxp = this.getTable("maxp", 6);
    const hhea = this.getTable("hhea", 36);
    this.isCff = this.tables.has("CFF ");
    if (!this.isCff && (!this.tables.has("glyf") || !this.tables.has("loca"))) {
      throw new FontError("no outlines");
    }
    this.unitsPerEm = view.getUint16(head.offset + 18) || 1000;
    this.box = [36, 38, 40, 42].map((at) =>
      view.getInt16(head.offset + at),
    ) as [number, number, number, number];
    this.glyphCount = view.getUint16(maxp.offset + 4);
    this.ascent = view.getInt16(hhea.offset + 4);
    this.descent = view.getInt16(hhea.offset + 6);
    this.metricCount = view.getUint16(hhea.offset + 34);
    this.lookup = this.readCharacterMap();
  }

  private getTable(tag: string, minLength = 1): Table {
    const table = this.tables.get(tag);
    if (!table || table.length < minLength) throw new FontError(`no ${tag}`);
    return table;
  }

  /** The advance width in font units. */
  getAdvance(glyph: number): number {
    const table = this.tables.get("hmtx");
    if (!table || this.metricCount === 0) return this.unitsPerEm / 2;
    const at = Math.min(glyph, this.metricCount - 1) * 4;
    return at + 2 <= table.length
      ? this.view.getUint16(table.offset + at)
      : this.unitsPerEm / 2;
  }

  /** Height of the cell and top of the glyph, for text set sideways. */
  getVertical(glyph: number): { advance: number; top: number } {
    const os2 = this.tables.get("OS/2");
    const [top, bottom] =
      os2 && os2.length >= 72
        ? [68, 70].map((at) => this.view.getInt16(os2.offset + at))
        : [this.ascent, this.descent];
    const fallback = { advance: top - bottom, top };
    const vhea = this.tables.get("vhea");
    const vmtx = this.tables.get("vmtx");
    if (!vhea || vhea.length < 36 || !vmtx) return fallback;
    const count = this.view.getUint16(vhea.offset + 34);
    if (count === 0) return fallback;
    const at = Math.min(glyph, count - 1) * 4;
    if (at + 4 > vmtx.length) return fallback;
    const advance = this.view.getUint16(vmtx.offset + at);
    const outline = this.getOutline(glyph);
    if (!outline || outline.length < 10) return { ...fallback, advance };
    const bearing = this.view.getInt16(vmtx.offset + at + 2);
    return { advance, top: this.view.getInt16(outline.offset + 8) + bearing };
  }

  /** The glyph for a character, or 0 when the font does not have it. */
  getGlyph(code: number): number {
    const glyph = this.lookup(code);
    return glyph < this.glyphCount ? glyph : 0;
  }

  private readCharacterMap(): (code: number) => number {
    const table = this.tables.get("cmap");
    if (!table || table.length < 4) return () => 0;
    const { view } = this;
    const end = table.offset + table.length;
    const count = view.getUint16(table.offset + 2);
    const ranks = [
      "3.10",
      "0.6",
      "0.4",
      "3.1",
      "0.3",
      "0.2",
      "0.1",
      "0.0",
      "3.0",
      "1.0",
    ];
    let best: { rank: number; offset: number; isSymbol: boolean } | undefined;
    for (let index = 0; index < count; index += 1) {
      const at = table.offset + 4 + index * 8;
      if (at + 8 > end) break;
      const kind = `${view.getUint16(at)}.${view.getUint16(at + 2)}`;
      const rank = ranks.indexOf(kind);
      const offset = table.offset + view.getUint32(at + 4);
      if (rank < 0 || offset + 6 > end || (best && best.rank <= rank)) continue;
      best = { rank, offset, isSymbol: kind === "3.0" };
    }
    if (!best) return () => 0;
    const { offset, isSymbol } = best;
    const format = view.getUint16(offset);
    const read16 = (at: number) => (at + 2 <= end ? view.getUint16(at) : 0);
    if (format === 0) {
      return (code) =>
        code < 256 && offset + 6 + code < end
          ? view.getUint8(offset + 6 + code)
          : 0;
    }
    if (format === 6) {
      const first = read16(offset + 6);
      const length = read16(offset + 8);
      return (code) =>
        code >= first && code < first + length
          ? read16(offset + 10 + (code - first) * 2)
          : 0;
    }
    if (format === 12 && offset + 16 <= end) {
      const groups = Math.min(
        view.getUint32(offset + 12),
        Math.floor((end - offset - 16) / 12),
      );
      return (code) => {
        let low = 0;
        let high = groups - 1;
        while (low <= high) {
          const middle = (low + high) >> 1;
          const at = offset + 16 + middle * 12;
          if (code < view.getUint32(at)) high = middle - 1;
          else if (code > view.getUint32(at + 4)) low = middle + 1;
          else return view.getUint32(at + 8) + code - view.getUint32(at);
        }
        return 0;
      };
    }
    if (format !== 4) return () => 0;
    const segments = read16(offset + 6) / 2;
    const find = (code: number) => {
      for (let index = 0; index < segments; index += 1) {
        const endAt = offset + 14 + index * 2;
        if (code > read16(endAt)) continue;
        const startAt = endAt + segments * 2 + 2;
        const start = read16(startAt);
        if (code < start) return 0;
        const delta = read16(startAt + segments * 2);
        const rangeAt = startAt + segments * 4;
        const range = read16(rangeAt);
        if (range === 0) return (code + delta) & 0xffff;
        const glyph = read16(rangeAt + range + (code - start) * 2);
        return glyph ? (glyph + delta) & 0xffff : 0;
      }
      return 0;
    };
    // Symbol fonts keep their signs in a private area.
    return (code) =>
      find(code) || (isSymbol && code < 256 ? find(0xf000 + code) : 0);
  }

  private getOutline(glyph: number): Table | undefined {
    const loca = this.tables.get("loca");
    const glyf = this.tables.get("glyf");
    if (!loca || !glyf || glyph >= this.glyphCount) return undefined;
    const isLong = this.view.getInt16(this.getTable("head").offset + 50) !== 0;
    const size = isLong ? 4 : 2;
    if ((glyph + 2) * size > loca.length) return undefined;
    const read = (index: number) =>
      isLong
        ? this.view.getUint32(loca.offset + index * 4)
        : this.view.getUint16(loca.offset + index * 2) * 2;
    const start = read(glyph);
    const end = Math.min(read(glyph + 1), glyf.length);
    return end > start
      ? { offset: glyf.offset + start, length: end - start }
      : undefined;
  }

  /** Glyphs that an accented letter is put together from. */
  private getComponents(outline: Table): number[] {
    const { view } = this;
    if (outline.length < 12 || view.getInt16(outline.offset) >= 0) return [];
    const output: number[] = [];
    const end = outline.offset + outline.length;
    let at = outline.offset + 10;
    while (at + 4 <= end) {
      const flags = view.getUint16(at);
      output.push(view.getUint16(at + 2));
      at += 4 + (flags & 1 ? 4 : 2);
      if (flags & 8) at += 2;
      else if (flags & 0x40) at += 4;
      else if (flags & 0x80) at += 8;
      if (!(flags & 0x20)) break;
    }
    return output;
  }

  private copyTables(tags: readonly string[]) {
    const parts = new Map<string, Uint8Array>();
    for (const tag of tags) {
      const table = this.tables.get(tag);
      if (!table) continue;
      parts.set(
        tag,
        this.bytes.slice(table.offset, table.offset + table.length),
      );
    }
    return parts;
  }

  /**
   * The font program with only these glyphs. Their numbers stay the same. CFF
   * fonts are kept whole.
   */
  createSubset(glyphs: Iterable<number>): Uint8Array {
    if (this.isCff) return writeFont(this.copyTables(keptCffTables), true);
    const kept = new Set<number>([0]);
    const waiting = [...glyphs];
    for (let glyph = waiting.pop(); glyph !== undefined;) {
      if (!kept.has(glyph) || glyph === 0) {
        kept.add(glyph);
        const outline = this.getOutline(glyph);
        for (const part of outline ? this.getComponents(outline) : []) {
          if (!kept.has(part)) waiting.push(part);
        }
      }
      glyph = waiting.pop();
    }
    const outlines = [...kept]
      .sort((first, second) => first - second)
      .flatMap((glyph) => {
        const outline = this.getOutline(glyph);
        return outline ? [{ glyph, outline }] : [];
      });
    const size = outlines.reduce(
      (sum, { outline }) => sum + ((outline.length + 3) & ~3),
      0,
    );
    const glyf = new Uint8Array(Math.max(4, size));
    const loca = new DataView(new ArrayBuffer((this.glyphCount + 1) * 4));
    let position = 0;
    let next = 0;
    for (const { glyph, outline } of outlines) {
      for (; next <= glyph; next += 1) loca.setUint32(next * 4, position);
      glyf.set(
        this.bytes.subarray(outline.offset, outline.offset + outline.length),
        position,
      );
      position += (outline.length + 3) & ~3;
    }
    for (; next <= this.glyphCount; next += 1) {
      loca.setUint32(next * 4, position);
    }
    const parts = this.copyTables(keptTables);
    const head = parts.get("head");
    // The new index always uses 32 bits.
    if (head) new DataView(head.buffer).setInt16(50, 1);
    parts.set("glyf", glyf);
    parts.set("loca", new Uint8Array(loca.buffer));
    return writeFont(parts, false);
  }

  /**
   * PDF finds glyphs of some Asian CFF fonts by a character number of the
   * font. Returns the number for each glyph, or nothing when they are equal.
   */
  getCffNumbers(): Uint16Array | undefined {
    if (!this.isCff) return undefined;
    const { offset, length } = this.getTable("CFF ", 4);
    return readCffNumbers(
      new DataView(this.view.buffer, this.view.byteOffset + offset, length),
      this.glyphCount,
    );
  }
}

function writeFont(
  parts: ReadonlyMap<string, Uint8Array>,
  isCff: boolean,
): Uint8Array {
  const tags = [...parts.keys()].sort();
  const headerSize = 12 + tags.length * 16;
  let size = headerSize;
  for (const part of parts.values()) size += (part.length + 3) & ~3;
  const output = new Uint8Array(size);
  const view = new DataView(output.buffer);
  const power = Math.floor(Math.log2(tags.length));
  view.setUint32(0, isCff ? 0x4f54544f : 0x10000);
  view.setUint16(4, tags.length);
  view.setUint16(6, 16 << power);
  view.setUint16(8, power);
  view.setUint16(10, (tags.length << 4) - (16 << power));
  let offset = headerSize;
  tags.forEach((tag, index) => {
    const part = parts.get(tag) as Uint8Array;
    output.set(part, offset);
    let sum = 0;
    for (let at = offset; at < offset + part.length; at += 4) {
      sum = (sum + view.getUint32(at)) >>> 0;
    }
    const entry = 12 + index * 16;
    for (let at = 0; at < 4; at += 1) output[entry + at] = tag.charCodeAt(at);
    view.setUint32(entry + 4, sum);
    view.setUint32(entry + 8, offset);
    view.setUint32(entry + 12, part.length);
    offset += (part.length + 3) & ~3;
  });
  return output;
}

/** Skips a list of a CFF font. Returns its items and where it ends. */
function readCffIndex(view: DataView, start: number) {
  const count = view.getUint16(start);
  if (count === 0) return { items: [], end: start + 2 };
  const size = view.getUint8(start + 2);
  if (size < 1 || size > 4) throw new FontError("damaged list");
  const read = (index: number) => {
    let value = 0;
    for (let at = 0; at < size; at += 1) {
      value = value * 256 + view.getUint8(start + 3 + index * size + at);
    }
    return value;
  };
  const base = start + 2 + (count + 1) * size;
  // Only the first item is of interest, and the end of the last one.
  return {
    items: [{ offset: base + read(0), end: base + read(1) }],
    end: base + read(count),
  };
}

function readCffNumbers(
  view: DataView,
  glyphCount: number,
): Uint16Array | undefined {
  try {
    const names = readCffIndex(view, view.getUint8(2));
    const [dictionary] = readCffIndex(view, names.end).items;
    if (!dictionary) return undefined;
    let isKeyed = false;
    let charset = 0;
    let operand = 0;
    for (let at = dictionary.offset; at < dictionary.end;) {
      const byte = view.getUint8(at);
      at += 1;
      if (byte === 12) {
        if (view.getUint8(at) === 30) isKeyed = true;
        at += 1;
      } else if (byte <= 21) {
        if (byte === 15) charset = operand;
      } else if (byte === 28) {
        operand = view.getInt16(at);
        at += 2;
      } else if (byte === 29) {
        operand = view.getInt32(at);
        at += 4;
      } else if (byte === 30) {
        while ((view.getUint8(at) & 15) !== 15) at += 1;
        at += 1;
      } else if (byte >= 32 && byte <= 246) operand = byte - 139;
      else if (byte >= 247 && byte <= 250) {
        operand = (byte - 247) * 256 + view.getUint8(at) + 108;
        at += 1;
      } else if (byte >= 251 && byte <= 254) {
        operand = -(byte - 251) * 256 - view.getUint8(at) - 108;
        at += 1;
      }
    }
    if (!isKeyed || charset < 3) return undefined;
    const output = new Uint16Array(glyphCount);
    const format = view.getUint8(charset);
    let at = charset + 1;
    let glyph = 1;
    while (glyph < glyphCount) {
      const first = view.getUint16(at);
      at += 2;
      let left = 0;
      if (format === 1) {
        left = view.getUint8(at);
        at += 1;
      } else if (format === 2) {
        left = view.getUint16(at);
        at += 2;
      }
      for (let index = 0; index <= left && glyph < glyphCount; index += 1) {
        output[glyph] = first + index;
        glyph += 1;
      }
    }
    return output;
  } catch (error) {
    if (error instanceof RangeError) return undefined;
    throw error;
  }
}
