import { EmbroideryFileError, StitchCollector, type Design } from "./design";
import { expand } from "./expand";
import {
  brotherThreads,
  husqvarnaThreads,
  janomeThreads,
  type Thread,
} from "./threads";

const unknownThread: Thread = { color: "#7f7f7f", name: "Unknown color" };
const cutShort =
  "The file ends before the design does, so the last stitches may be missing. Export or download it again if you can.";

const latin1 = new TextDecoder("latin1");

/** One character per byte. The latin1 decoder follows Windows for 0x80-0x9f. */
function toBinaryText(bytes: Uint8Array) {
  return String.fromCharCode(...bytes);
}

function decodeText(bytes: Uint8Array) {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    text = latin1.decode(bytes);
  }
  // Names end up in a list and a text file, where control characters and
  // direction marks could disguise something.
  return text
    .replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

function toHex(red: number, green: number, blue: number) {
  return `#${((red << 16) | (green << 8) | blue).toString(16).padStart(6, "0")}`;
}

function joinName(...parts: readonly string[]) {
  return [...new Set(parts.filter(Boolean))].join(" ");
}

/** Reads fields one after the other. Reading past the end throws RangeError. */
class FieldReader {
  private readonly view: DataView;

  constructor(
    readonly bytes: Uint8Array,
    public position = 0,
  ) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  skip(count: number) {
    this.position += count;
  }

  private next(size: number) {
    const start = this.position;
    this.position += size;
    return start;
  }

  u8() {
    return this.view.getUint8(this.next(1));
  }

  i8() {
    return this.view.getInt8(this.next(1));
  }

  u16(littleEndian = true) {
    return this.view.getUint16(this.next(2), littleEndian);
  }

  i16(littleEndian = true) {
    return this.view.getInt16(this.next(2), littleEndian);
  }

  u32(littleEndian = true) {
    return this.view.getUint32(this.next(4), littleEndian);
  }

  i32(littleEndian = true) {
    return this.view.getInt32(this.next(4), littleEndian);
  }

  text(length: number) {
    const start = this.next(length);
    if (this.position > this.bytes.length) throw new RangeError();
    return decodeText(this.bytes.subarray(start, this.position));
  }

  rgb() {
    return toHex(this.u8(), this.u8(), this.u8());
  }

  has(count: number) {
    return this.position + count <= this.bytes.length;
  }
}

// ---------------------------------------------------------------- DST

const dstHeaderSize = 512;

function readDstThreads(bytes: Uint8Array): Thread[] {
  // Some programs add colors to the header as "TC:#rrggbb,name,number".
  const header = toBinaryText(bytes.subarray(0, dstHeaderSize));
  return Array.from(
    header.matchAll(/[\r\n]TC:\s*#?([0-9a-f]{6})([^\r\n\u001a]*)/gi),
    ([, hex = "", rest = ""]) => ({
      color: `#${hex.toLowerCase()}`,
      name: decodeText(Uint8Array.from(rest, (char) => char.charCodeAt(0)))
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part && part !== "None")
        .join(" "),
    }),
  );
}

function readDst(bytes: Uint8Array): Design {
  const stitches = new StitchCollector({
    joinsLongStitches: true,
    jumpsPerTrim: 3,
  });
  let sequins = false;
  let ended = false;
  let records = 0;
  let odd = 0;
  for (
    let position = dstHeaderSize;
    position + 3 <= bytes.length;
    position += 3
  ) {
    const b0 = bytes[position]!;
    const b1 = bytes[position + 1]!;
    const b2 = bytes[position + 2]!;
    const pick = (byte: number, plus: number, minus: number) =>
      ((byte >> plus) & 1) - ((byte >> minus) & 1);
    const dx =
      pick(b0, 0, 1) +
      9 * pick(b0, 2, 3) +
      3 * pick(b1, 0, 1) +
      27 * pick(b1, 2, 3) +
      81 * pick(b2, 2, 3);
    // Tajima counts y upwards.
    const dy = -(
      pick(b0, 7, 6) +
      9 * pick(b0, 5, 4) +
      3 * pick(b1, 7, 6) +
      27 * pick(b1, 5, 4) +
      81 * pick(b2, 5, 4)
    );
    if ((b2 & 0xf3) === 0xf3) {
      ended = true;
      break;
    }
    records += 1;
    if ((b2 & 3) !== 3) odd += 1;
    const command = b2 & 0xc0;
    if (command === 0xc0) {
      stitches.changeThread();
      if (dx !== 0 || dy !== 0) stitches.jump(dx, dy);
    } else if (command === 0x40) {
      sequins = !sequins;
      stitches.note(
        "This design has sequins. They are shown as stitches and are not kept when you convert it.",
      );
    } else if (command === 0x80 && !sequins) stitches.jump(dx, dy);
    else stitches.stitch(dx, dy);
  }
  // The two lowest bits are set in every record of a real file.
  if (odd > records / 20) {
    throw new EmbroideryFileError(
      "This file does not hold Tajima DST stitches. DSB and DSZ files look alike at the start but are not supported, and a damaged file can look like this too. Export the design again as DST.",
    );
  }
  if (!ended) stitches.note(cutShort);
  const threads = readDstThreads(bytes);
  return stitches.finish(
    threads.length > 0 ? (index) => threads[index] ?? unknownThread : undefined,
  );
}

// ------------------------------------------------- EXP, JEF and SEW

/**
 * Melco and Janome share a scheme: two signed bytes per stitch, and 0x80 in
 * front of a command. Returns false when the end command is missing.
 */
function readPairs(
  bytes: Uint8Array,
  start: number,
  stitches: StitchCollector,
  onCommand: (command: number, dx: number, dy: number) => boolean,
) {
  const reader = new FieldReader(bytes, start);
  while (reader.has(2)) {
    const first = reader.i8();
    const second = reader.u8();
    if (first !== -128) {
      stitches.stitch(first, -((second << 24) >> 24));
      continue;
    }
    if (second === 0x10) return true;
    if (!reader.has(2)) return false;
    const dx = reader.i8();
    const dy = -reader.i8();
    if (!onCommand(second, dx, dy)) {
      throw new EmbroideryFileError(
        "This file contains commands that do not belong in an embroidery design. It is damaged, or another kind of file with the same ending.",
      );
    }
  }
  return false;
}

function readExp(bytes: Uint8Array): Design {
  const stitches = new StitchCollector({ joinsLongStitches: true });
  // EXP has no end command, so a missing one says nothing.
  readPairs(bytes, 0, stitches, (command, dx, dy) => {
    if (command === 0x01) {
      stitches.changeThread();
      if (dx !== 0 || dy !== 0) stitches.jump(dx, dy);
    } else if (command === 0x02 || command === 0x04) stitches.jump(dx, dy);
    // The two bytes after a trim are a fixed 07 00, not a move.
    else if (command === 0x80) stitches.trim();
    else return false;
    return true;
  });
  return stitches.finish(undefined);
}

function readJanomeStitches(bytes: Uint8Array, start: number) {
  const stitches = new StitchCollector({
    joinsLongStitches: true,
    // Janome files have no trim command. Machines cut at longer jumps.
    jumpsPerTrim: Infinity,
    trimDistance: 30,
  });
  const ended = readPairs(bytes, start, stitches, (command, dx, dy) => {
    if (command === 0x01) stitches.changeThread();
    else if (command === 0x02 || command === 0x04) {
      // A jump that goes nowhere is how programs ask for a cut.
      if (dx === 0 && dy === 0) stitches.trim();
    } else return false;
    if (dx !== 0 || dy !== 0) stitches.jump(dx, dy);
    return true;
  });
  return { stitches, ended };
}

function createJanomeLookup(indexes: readonly number[]) {
  // 0 means "stop, but keep the thread".
  let last = 0;
  const used = indexes.map((index) => (last = index === 0 ? last : index));
  return (block: number): Thread => {
    const index = used[block] ?? 0;
    return index === 0
      ? unknownThread
      : (janomeThreads[(index - 1) % janomeThreads.length] ?? unknownThread);
  };
}

const jefHeaderSize = 0x74;

function isJef(bytes: Uint8Array) {
  if (bytes.length < jefHeaderSize) return false;
  const reader = new FieldReader(bytes);
  const start = reader.u32();
  reader.position = 24;
  const colors = reader.u32();
  // JEF+ puts 22 more bytes between the threads and the stitches.
  return (
    colors > 0 &&
    colors < 10_000 &&
    start >= jefHeaderSize + colors * 4 &&
    start <= jefHeaderSize + colors * 8 + 256 &&
    start < bytes.length
  );
}

function readJef(bytes: Uint8Array): Design {
  const reader = new FieldReader(bytes);
  const start = reader.u32();
  reader.position = 24;
  const count = reader.u32();
  reader.position = jefHeaderSize;
  const indexes = Array.from({ length: count }, () => Math.abs(reader.i32()));
  const { stitches, ended } = readJanomeStitches(bytes, start);
  if (!ended) stitches.note(cutShort);
  return stitches.finish(createJanomeLookup(indexes));
}

const sewStitchStart = 0x1d78;

function readSew(bytes: Uint8Array): Design {
  const reader = new FieldReader(bytes);
  const count = reader.u16();
  if (count === 0 || count > 200 || bytes.length <= sewStitchStart) {
    throw new EmbroideryFileError(
      "This file ends in .sew but is not a Janome or Elna design. If it is a sewing pattern or another kind of file, open it with the program that made it.",
    );
  }
  const indexes = Array.from({ length: count }, () => reader.u16());
  const { stitches } = readJanomeStitches(bytes, sewStitchStart);
  return stitches.finish(createJanomeLookup(indexes));
}

// ------------------------------------------------------- PEC and PES

const pecStitchesOffset = 0x214;

/** One number of a PEC record: short, or long with jump and trim flags. */
function readPecValue(reader: FieldReader) {
  const first = reader.u8();
  if ((first & 0x80) === 0) {
    return { value: first > 63 ? first - 128 : first, flags: 0 };
  }
  const value = ((first & 15) << 8) | reader.u8();
  return { value: value > 2047 ? value - 4096 : value, flags: first & 0x30 };
}

function readPecBlock(
  bytes: Uint8Array,
  start: number,
  chart: readonly Thread[],
): Design {
  const reader = new FieldReader(bytes, start + 0x30);
  // 0xff stands for "no colors".
  const colorCount = (reader.u8() + 1) & 0xff;
  const indexes = Array.from({ length: colorCount }, () => reader.u8());

  const stitches = new StitchCollector({ joinsLongStitches: false });
  // Brother programs put the first needle point in the header and nowhere
  // else. Some versions of other programs leave this field out and start with
  // the stitches right away.
  reader.position = start + pecStitchesOffset - 4;
  const hasStart =
    bytes[reader.position]! >> 4 === 9 &&
    bytes[reader.position + 2]! >> 4 === 9;
  if (hasStart) {
    stitches.startAt(readPecValue(reader).value, readPecValue(reader).value);
  }

  try {
    while (bytes[reader.position] !== 0xff) {
      if (
        bytes[reader.position] === 0xfe &&
        bytes[reader.position + 1] === 0xb0
      ) {
        stitches.changeThread();
        reader.skip(3);
        continue;
      }
      const x = readPecValue(reader);
      const y = readPecValue(reader);
      const flags = x.flags | y.flags;
      if (flags & 0x20) stitches.trim();
      if (flags) stitches.jump(x.value, y.value);
      else stitches.stitch(x.value, y.value);
    }
  } catch (cause) {
    if (!(cause instanceof RangeError)) throw cause;
    stitches.note(cutShort);
  }
  return stitches.finish(createBrotherLookup(indexes, chart));
}

function createBrotherLookup(
  indexes: readonly number[],
  chart: readonly Thread[],
) {
  // PE-Design lists every thread once, in the order in which the palette
  // positions first appear. Most other programs list one thread per block.
  const perBlock = chart.length >= indexes.length;
  const order = [...new Set(indexes)];
  return (block: number): Thread => {
    const index = indexes[block];
    if (index === undefined) return unknownThread;
    const custom = chart[perBlock ? block : order.indexOf(index)];
    return (
      custom ??
      brotherThreads[(index % (brotherThreads.length + 1)) - 1] ??
      unknownThread
    );
  };
}

/** Bytes between the text fields and the thread list, by PES version. */
const pesLayouts: Readonly<Record<string, readonly [number, number]>> = {
  "0050": [24, 24],
  "0055": [24, 24],
  "0056": [24, 24],
  "0060": [36, 24],
  "0070": [36, 24],
  "0080": [38, 26],
  "0090": [30, 34],
  "0100": [38, 34],
};

/** The exact colors, which only PES version 5 and later store. */
function readPesThreads(bytes: Uint8Array, pecStart: number): Thread[] {
  const version = toBinaryText(bytes.subarray(4, 8));
  const layout = pesLayouts[version];
  if (!layout) return [];
  const reader = new FieldReader(bytes, 16);
  const text = () => reader.text(reader.u8());
  try {
    for (let field = 0; field < 5; field += 1) text();
    if (version === "0090" || version === "0100") {
      reader.skip(14);
      text();
    }
    reader.skip(layout[0]);
    text();
    reader.skip(layout[1]);
    // Fill, motif and feather patterns would come first, in unknown layouts.
    if (reader.u16() || reader.u16() || reader.u16()) return [];
    const count = reader.u16();
    if (count > 1000) return [];
    const threads = Array.from({ length: count }, () => {
      const number = text();
      const color = reader.rgb();
      reader.skip(5);
      const name = text();
      const brand = text();
      text();
      return { color, name: describePesThread(number, name, brand) };
    });
    return reader.position <= pecStart ? threads : [];
  } catch (cause) {
    if (cause instanceof RangeError) return [];
    throw cause;
  }
}

function describePesThread(number: string, name: string, brand: string) {
  // PE-Design writes only the palette position as the name. Programs that
  // know no brand write one of these fixed words.
  const palette = /^\d+$/.test(name)
    ? (brotherThreads[Number(name) - 1]?.name ?? "")
    : name;
  const known = /^(embroidery|pes|none)$/i.test(brand) ? "" : brand;
  return joinName(known, number === "None" ? "" : number, palette);
}

function readPes(bytes: Uint8Array): Design {
  const start = new FieldReader(bytes, 8).u32();
  if (start + pecStitchesOffset > bytes.length) {
    throw new EmbroideryFileError(
      "This PES file is cut off before the part with the stitches. Export or download it again.",
    );
  }
  return readPecBlock(bytes, start, readPesThreads(bytes, start));
}

// --------------------------------------------------------------- VP3

function readVp3(bytes: Uint8Array): Design {
  const reader = new FieldReader(bytes, 6);
  const skipText = () => reader.skip(reader.u16(false));
  // The header counts in 0.001 mm.
  const position = () => reader.i32(false) / 100;
  skipText();
  reader.skip(7);
  skipText();
  reader.skip(32);
  const centerX = position();
  const centerY = position();
  reader.skip(27);
  skipText();
  reader.skip(24);
  skipText();
  const count = reader.u16(false);

  const threads: Thread[] = [];
  const stitches = new StitchCollector({ joinsLongStitches: false });
  let penX = 0;
  let penY = 0;
  for (let block = 0; block < count; block += 1) {
    reader.skip(3);
    const length = reader.u32(false);
    const end = reader.position + length;
    // The header counts y upwards and the stitches count it downwards.
    const startX = Math.round(centerX + position());
    const startY = -Math.round(centerY + position());
    if (block > 0) stitches.changeThread();
    if (block === 0) stitches.moveOrigin(startX, startY);
    else if (startX !== penX || startY !== penY) {
      stitches.jump(startX - penX, startY - penY);
    }
    penX = startX;
    penY = startY;
    threads.push(readVp3Thread(reader));
    // The end position, the tag and length of the stitches, and 0a f6 00.
    reader.skip(18);
    if (end > bytes.length) stitches.note(cutShort);
    const last = Math.min(end, bytes.length) - 1;
    while (reader.position < last) {
      let dx = reader.i8();
      let dy = reader.i8();
      if (dx === -128) {
        if (dy === 3) stitches.trim();
        if (dy !== 1 || reader.position + 4 > last) continue;
        dx = reader.i16(false);
        dy = reader.i16(false);
      }
      penX += dx;
      penY += dy;
      stitches.stitch(dx, dy);
    }
    if (end > bytes.length) break;
    reader.position = end;
  }
  return stitches.finish((index) => threads[index] ?? unknownThread);
}

function readVp3Thread(reader: FieldReader): Thread {
  const colors = reader.u8();
  reader.skip(1);
  let color = unknownThread.color;
  for (let index = 0; index < colors; index += 1) {
    const next = reader.rgb();
    if (index === 0) color = next;
    reader.skip(3);
  }
  reader.skip(2);
  const text = () => reader.text(reader.u16(false));
  const number = text();
  const name = text();
  const brand = text();
  return {
    color,
    name: joinName(
      brand === "PES" ? "" : brand,
      number,
      name.startsWith("#") ? "" : name,
    ),
  };
}

// --------------------------------------------------------------- HUS

const maxHusStitches = 3_000_000;

function readHus(bytes: Uint8Array): Design {
  const reader = new FieldReader(bytes, 4);
  const count = reader.u32();
  const colorCount = reader.u32();
  reader.skip(8);
  const commandsAt = reader.u32();
  const xAt = reader.u32();
  const yAt = reader.u32();
  reader.skip(10);
  if (
    count > maxHusStitches ||
    colorCount > 1000 ||
    commandsAt < 42 + 2 * colorCount ||
    commandsAt > xAt ||
    xAt > yAt ||
    yAt >= bytes.length
  ) {
    throw new RangeError();
  }
  const threads = Array.from(
    { length: colorCount },
    () => husqvarnaThreads[reader.u16()] ?? unknownThread,
  );
  const commands = expand(bytes.subarray(commandsAt, xAt), count);
  const x = expand(bytes.subarray(xAt, yAt), count);
  const y = expand(bytes.subarray(yAt), count);

  const stitches = new StitchCollector({ joinsLongStitches: true });
  const length = Math.min(commands.length, x.length, y.length);
  for (let index = 0; index < length; index += 1) {
    const command = commands[index];
    if (command === 0x90) break;
    const dx = (x[index]! << 24) >> 24;
    const dy = -((y[index]! << 24) >> 24);
    if (command === 0x80) stitches.stitch(dx, dy);
    else if (command === 0x81 || command === 0x84 || command === 0x88) {
      if (command === 0x84) stitches.changeThread();
      if (command === 0x88) stitches.trim();
      if (dx !== 0 || dy !== 0) stitches.jump(dx, dy);
    } else throw new RangeError();
  }
  if (length < count) stitches.note(cutShort);
  return stitches.finish((index) => threads[index] ?? unknownThread);
}

// --------------------------------------------------------------- XXX

function readXxx(bytes: Uint8Array): Design {
  const reader = new FieldReader(bytes, 0xfc);
  // Where the end command is. Some programs leave this empty.
  const endAt = reader.u32();
  const stitches = new StitchCollector({ joinsLongStitches: true });
  let ended = false;
  while (!ended && reader.has(2)) {
    const first = reader.u8();
    if (first === 0x7d || first === 0x7e) {
      if (!reader.has(4)) break;
      const dx = reader.i16();
      const dy = -reader.i16();
      if (first === 0x7d) stitches.stitch(dx, dy);
      else stitches.jump(dx, dy);
      continue;
    }
    if (first !== 0x7f) {
      stitches.stitch((first << 24) >> 24, -reader.i8());
      continue;
    }
    if (!reader.has(3)) break;
    const command = reader.u8();
    const dx = reader.i8();
    const dy = -reader.i8();
    // 0x18 ends the design in some files and picks needle 16 in others.
    const endsHere = command === 0x18 && reader.position > endAt;
    if (command === 0x7f || endsHere) ended = true;
    else if (command === 0x01) stitches.jump(dx, dy);
    else if (command === 0x03) {
      stitches.trim();
      if (dx !== 0 || dy !== 0) stitches.jump(dx, dy);
    } else if (command >= 0x08 && command <= 0x28) stitches.changeThread();
    else {
      throw new EmbroideryFileError(
        "This file ends in .xxx but does not hold a Singer design, or it is damaged. Export or download it again.",
      );
    }
  }
  if (!ended) stitches.note(cutShort);

  // One slot of 00 RR GG BB per color. Some programs leave them all empty.
  const threads: Thread[] = [];
  reader.skip(2);
  while (threads.length < 21 && reader.has(4)) {
    reader.skip(1);
    threads.push({ color: reader.rgb(), name: "" });
  }
  const filled = threads.some(({ color }) => color !== "#000000");
  return stitches.finish(
    filled && stitches.threadIndex < threads.length
      ? (index) => threads[index] ?? unknownThread
      : undefined,
  );
}

// ----------------------------------------------------- Choosing a reader

export const inputFormats = {
  pes: { name: "Brother PES", read: readPes },
  pec: { name: "Brother PEC", read: (bytes) => readPecBlock(bytes, 8, []) },
  dst: { name: "Tajima DST", read: readDst },
  jef: { name: "Janome JEF", read: readJef },
  exp: { name: "Melco / Bernina EXP", read: readExp },
  vp3: { name: "Husqvarna Viking / Pfaff VP3", read: readVp3 },
  hus: { name: "Husqvarna HUS", read: readHus },
  xxx: { name: "Singer XXX", read: readXxx },
  sew: { name: "Janome SEW", read: readSew },
} as const satisfies Readonly<
  Record<string, { name: string; read: (bytes: Uint8Array) => Design }>
>;

export type InputFormat = keyof typeof inputFormats;

const signatures: readonly (readonly [string, InputFormat])[] = [
  ["#PES", "pes"],
  ["#PEC", "pec"],
  ["%vsm%\0", "vp3"],
  ["\x5d\xfc\xc8\0", "hus"],
  ["\x5b\xaf\xc8\0", "hus"],
  ["LA:", "dst"],
];

const otherFiles: readonly (readonly [RegExp, string])[] = [
  [
    /^\xd0\xcf\x11\xe0/,
    "This is a working file from digitizing software, such as Wilcom EMB or Bernina ART. Only that software can read it. Ask the person who made it to export a stitch file, for example DST or PES.",
  ],
  [
    /^(\x89PNG|\xff\xd8\xff|GIF8|BM|RIFF[^]{4}WEBP|%PDF|<svg|<\?xml|[^]{4}ftyp)/,
    "This is a picture or document, not an embroidery file. It holds no stitches, and a picture cannot be turned into stitches here. That is done by hand in digitizing software.",
  ],
  [
    /^(PK\x03\x04|Rar!|7z\xbc\xaf)/,
    "This is an archive with files inside. Unpack it first, then choose the design file, for example the one that ends in .pes or .dst.",
  ],
  [
    /^(\x5d\xfc\x90\x01|%[Vv]p4%)/,
    "VIP and VP4 files from Husqvarna Viking and Pfaff are not supported. Save the design as VP3 in the program that made it, then choose that file.",
  ],
];

function identify(bytes: Uint8Array, filename: string): InputFormat {
  const start = toBinaryText(bytes.subarray(0, 16));
  const signature = signatures.find(([text]) => start.startsWith(text));
  if (signature) return signature[1];
  const other = otherFiles.find(([pattern]) => pattern.test(start));
  if (other) throw new EmbroideryFileError(other[1]);

  const extension = filename.split(".").pop()?.toLowerCase() ?? "";
  const claimed = Object.hasOwn(inputFormats, extension)
    ? (extension as InputFormat)
    : extension === "jef+"
      ? "jef"
      : undefined;
  if (isJef(bytes) && (claimed === "jef" || !claimed)) return "jef";
  // These start without a signature, so the ending has to be trusted and the
  // reader checks the content. The others always start with one.
  if (
    claimed === "dst" ||
    claimed === "exp" ||
    claimed === "xxx" ||
    claimed === "sew"
  ) {
    return claimed;
  }
  throw new EmbroideryFileError(
    claimed
      ? `The name ends in .${extension}, but the content is not ${inputFormats[claimed].name}. The file is damaged or was renamed. Export or download it again.`
      : "This is not an embroidery file that can be read here. Choose a PES, PEC, DST, JEF, EXP, VP3, HUS, XXX or SEW file.",
  );
}

export interface OpenedDesign {
  readonly design: Design;
  readonly format: InputFormat;
}

export function readDesign(bytes: Uint8Array, filename: string): OpenedDesign {
  if (bytes.length === 0) {
    throw new EmbroideryFileError(
      "This file is empty. Copy or download it again.",
    );
  }
  const format = identify(bytes, filename);
  try {
    return { design: inputFormats[format].read(bytes), format };
  } catch (cause) {
    if (!(cause instanceof RangeError)) throw cause;
    throw new EmbroideryFileError(
      `This ${format.toUpperCase()} file is damaged or incomplete, and its stitches could not be read. Export or download it again.`,
    );
  }
}
