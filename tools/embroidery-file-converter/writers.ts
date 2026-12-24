import {
  EmbroideryFileError,
  link,
  measure,
  unitsPerMm,
  type Design,
} from "./design";
import { matchBrotherThreads, matchJanomeThreads } from "./threads";

class ByteWriter {
  private bytes = new Uint8Array(4096);
  length = 0;

  private reserve(count: number) {
    if (this.length + count > this.bytes.length) {
      const next = new Uint8Array((this.length + count) * 2);
      next.set(this.bytes);
      this.bytes = next;
    }
  }

  u8(...values: readonly number[]) {
    this.reserve(values.length);
    for (const value of values) this.bytes[this.length++] = value & 0xff;
  }

  u16(...values: readonly number[]) {
    for (const value of values) this.u8(value, value >> 8);
  }

  u32(...values: readonly number[]) {
    for (const value of values) {
      this.u8(value, value >> 8, value >> 16, value >> 24);
    }
  }

  f32(...values: readonly number[]) {
    this.u8(...new Uint8Array(Float32Array.from(values).buffer));
  }

  raw(values: Uint8Array) {
    this.reserve(values.length);
    this.bytes.set(values, this.length);
    this.length += values.length;
  }

  /** ASCII only. */
  text(value: string) {
    this.u8(...Array.from(value, (char) => char.charCodeAt(0)));
  }

  fill(value: number, count: number) {
    this.reserve(count);
    this.bytes.fill(value, this.length, this.length + count);
    this.length += count;
  }

  /** Fills in a number that was not known yet when its place was written. */
  patch(position: number, value: number, size: number) {
    for (let index = 0; index < size; index += 1) {
      this.bytes[position + index] = (value >> (8 * index)) & 0xff;
    }
  }

  finish() {
    return this.bytes.slice(0, this.length);
  }
}

interface RecordWriter {
  stitch(dx: number, dy: number): void;
  jump(dx: number, dy: number): void;
  trim(): void;
  changeThread(): void;
}

/**
 * Walks through the design from the given position. No record moves further
 * than `limit` on either axis.
 */
function writeRecords(
  design: Design,
  limit: number,
  writer: RecordWriter,
  startX = 0,
  startY = 0,
) {
  const { x, y, links } = design;
  let penX = startX;
  let penY = startY;
  for (let index = 0; index < x.length; index += 1) {
    const kind = links[index]!;
    const fromX = penX;
    const fromY = penY;
    const dx = x[index]! - fromX;
    const dy = y[index]! - fromY;
    const parts = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / limit);
    // A long stitch becomes jumps with the needle up and a last part that is
    // sewn. Any other move is all jumps, and then the needle goes down.
    const jumps = kind === link.sew ? parts - 1 : parts;
    if (kind === link.color && index > 0) writer.changeThread();
    if (kind === link.trim) writer.trim();
    for (let part = 1; part <= jumps; part += 1) {
      const nextX = fromX + Math.round((dx * part) / parts);
      const nextY = fromY + Math.round((dy * part) / parts);
      writer.jump(nextX - penX, nextY - penY);
      penX = nextX;
      penY = nextY;
    }
    writer.stitch(x[index]! - penX, y[index]! - penY);
    penX = x[index]!;
    penY = y[index]!;
  }
}

/** Old machines show 8 plain characters and stumble over anything else. */
function toMachineName(name: string) {
  return (
    name
      .normalize("NFD")
      .replace(/[^A-Za-z0-9]/g, "")
      .slice(0, 8) || "Design"
  );
}

// ---------------------------------------------------------------- DST

/** Tajima writes a number as a sum of 1, 3, 9, 27 and 81, each used once. */
function encodeDst(dx: number, up: number, command: number) {
  const bytes = [0, 0, command | 3];
  // Place of the plus bit and the minus bit for x, then for y.
  const places = [
    [81, 2, 2, 3, 5, 4],
    [27, 1, 2, 3, 5, 4],
    [9, 0, 2, 3, 5, 4],
    [3, 1, 0, 1, 7, 6],
    [1, 0, 0, 1, 7, 6],
  ] as const;
  let restX = dx;
  let restY = up;
  for (const [size, byte, plusX, minusX, plusY, minusY] of places) {
    // What the smaller sizes can still make up together.
    const reach = (size - 1) / 2;
    if (Math.abs(restX) > reach) {
      bytes[byte]! |= 1 << (restX > 0 ? plusX : minusX);
      restX -= Math.sign(restX) * size;
    }
    if (Math.abs(restY) > reach) {
      bytes[byte]! |= 1 << (restY > 0 ? plusY : minusY);
      restY -= Math.sign(restY) * size;
    }
  }
  return bytes;
}

function writeDst(design: Design, { name }: WriteOptions) {
  const records = new ByteWriter();
  const jump = (dx: number, dy: number) =>
    records.u8(...encodeDst(dx, -dy, 0x80));
  writeRecords(design, 121, {
    stitch: (dx, dy) => records.u8(...encodeDst(dx, -dy, 0)),
    jump,
    // DST has no trim command. Machines cut at three jumps in a row, so these
    // go a little way out and come back to the same place.
    trim: () => {
      jump(2, 2);
      jump(-4, -4);
      jump(2, 2);
    },
    changeThread: () => records.u8(0, 0, 0xc3),
  });
  records.u8(0, 0, 0xf3);

  const { left, right, top, bottom } = measure(design.x, design.y);
  const last = design.x.length - 1;
  const signed = (value: number) =>
    `${value < 0 ? "-" : "+"}${String(Math.abs(value)).padStart(5)}`;
  const field = (key: string, value: number, width: number) =>
    `${key}:${String(value).padStart(width)}\r`;
  const writer = new ByteWriter();
  writer.text(
    [
      `LA:${toMachineName(name).padEnd(16)}\r`,
      field("ST", records.length / 3, 7),
      field("CO", design.blocks.length - 1, 3),
      field("+X", Math.max(0, right), 5),
      field("-X", Math.max(0, -left), 5),
      // Tajima counts y upwards.
      field("+Y", Math.max(0, -top), 5),
      field("-Y", Math.max(0, bottom), 5),
      `AX:${signed(design.x[last]!)}\r`,
      `AY:${signed(-design.y[last]! || 0)}\r`,
      "MX:+    0\rMY:+    0\rPD:******\r\x1a",
    ].join(""),
  );
  writer.fill(0x20, 512 - writer.length);
  writer.raw(records.finish());
  return writer.finish();
}

// --------------------------------------------------------- EXP and JEF

function writeExp(design: Design) {
  const writer = new ByteWriter();
  writeRecords(design, 127, {
    stitch: (dx, dy) => writer.u8(dx, -dy),
    jump: (dx, dy) => writer.u8(0x80, 0x04, dx, -dy),
    trim: () => writer.u8(0x80, 0x80, 0x07, 0x00),
    changeThread: () => writer.u8(0x80, 0x01, 0x00, 0x00),
  });
  return writer.finish();
}

const janomeHoops = [
  { code: 1, width: 50, height: 50 },
  { code: 3, width: 126, height: 110 },
  { code: 2, width: 140, height: 200 },
  { code: 4, width: 200, height: 200 },
] as const;

/** Too large for the hoops that have a known code. */
export function exceedsJanomeHoops(width: number, height: number) {
  return !findJanomeHoop(width, height);
}

function findJanomeHoop(width: number, height: number) {
  return janomeHoops.find(
    (hoop) =>
      width <= hoop.width * unitsPerMm && height <= hoop.height * unitsPerMm,
  );
}

function writeJef(design: Design, { date }: WriteOptions) {
  const threads = matchJanomeThreads(design.blocks.map(({ color }) => color));
  const records = new ByteWriter();
  writeRecords(design, 127, {
    stitch: (dx, dy) => records.u8(dx, -dy),
    jump: (dx, dy) => records.u8(0x80, 0x02, dx, -dy),
    // Janome machines cut the thread at three jumps in a row.
    trim: () => records.u8(0x80, 2, 0, 0, 0x80, 2, 0, 0, 0x80, 2, 0, 0),
    changeThread: () => records.u8(0x80, 0x01, 0x00, 0x00),
  });
  records.u8(0x80, 0x10);

  const { left, right, top, bottom } = measure(design.x, design.y);
  const edges = [-left, -top, right, bottom];
  const writer = new ByteWriter();
  writer.u32(0x74 + threads.length * 8, 0x14);
  const digits = (value: number, width: number) =>
    String(value).padStart(width, "0");
  writer.text(
    digits(date.getFullYear(), 4) +
      [
        date.getMonth() + 1,
        date.getDate(),
        date.getHours(),
        date.getMinutes(),
        date.getSeconds(),
      ]
        .map((value) => digits(value, 2))
        .join(""),
  );
  writer.u16(0);
  // The length counts pairs of bytes, the end command included.
  writer.u32(threads.length, records.length / 2);
  // Larger hoops have no documented code. Other programs write 0 for them,
  // and the machine lets the user choose.
  writer.u32(findJanomeHoop(right - left, bottom - top)?.code ?? 0);
  writer.u32(...edges);
  // The room left on each side of three hoops and of the chosen one, or -1.
  for (const [width, height] of [
    [110, 110],
    [50, 50],
    [140, 200],
    [140, 200],
  ] as const) {
    const room = edges.map(
      (edge, side) =>
        ((side % 2 === 0 ? width : height) * unitsPerMm) / 2 - edge,
    );
    writer.u32(...(Math.min(...room) < 0 ? [-1, -1, -1, -1] : room));
  }
  writer.u32(...threads);
  writer.u32(...threads.map(() => 0x0d));
  writer.raw(records.finish());
  return writer.finish();
}

// --------------------------------------------------------------- PES

const pecIconWidth = 48;
const pecIconHeight = 38;
const pecIconBytes = (pecIconWidth / 8) * pecIconHeight;

/** An empty picture: a frame with round corners, as Brother programs draw. */
function createPecIcon() {
  const icon = new Uint8Array(pecIconBytes);
  // Distance of the frame from the side, for the rows from the edge inwards.
  const inset = [undefined, 4, 3, 2];
  for (let row = 0; row < pecIconHeight; row += 1) {
    const fromEdge = Math.min(row, pecIconHeight - 1 - row);
    if (fromEdge === 0) continue;
    const side = inset[fromEdge] ?? 1;
    if (fromEdge === 1) {
      for (let column = 4; column < pecIconWidth - 4; column += 1) {
        markPixel(icon, column, row);
      }
    } else {
      markPixel(icon, side, row);
      markPixel(icon, pecIconWidth - 1 - side, row);
    }
  }
  return icon;
}

function markPixel(icon: Uint8Array, column: number, row: number) {
  icon[row * 6 + (column >> 3)]! |= 1 << (column & 7);
}

/** Small pictures for the machine's screen: the design, then each color. */
function writePecIcons(writer: ByteWriter, design: Design) {
  const { left, right, top, bottom } = measure(design.x, design.y);
  const margin = 8;
  const scale = Math.min(
    (pecIconWidth - margin) / Math.max(1, right - left),
    (pecIconHeight - margin) / Math.max(1, bottom - top),
  );
  const draw = (start: number, end: number) => {
    const icon = createPecIcon();
    let lastX = 0;
    let lastY = 0;
    for (let index = start; index < end; index += 1) {
      const pointX =
        (design.x[index]! - (left + right) / 2) * scale + pecIconWidth / 2;
      const pointY =
        (design.y[index]! - (top + bottom) / 2) * scale + pecIconHeight / 2;
      const isSewn = design.links[index] === link.sew;
      const steps = isSewn
        ? Math.ceil(
            Math.max(Math.abs(pointX - lastX), Math.abs(pointY - lastY)),
          )
        : 0;
      for (let step = 0; step <= steps; step += 1) {
        const rest = steps === 0 ? 0 : step / steps;
        markPixel(
          icon,
          Math.floor(pointX + (lastX - pointX) * rest),
          Math.floor(pointY + (lastY - pointY) * rest),
        );
      }
      lastX = pointX;
      lastY = pointY;
    }
    writer.raw(icon);
  };
  draw(0, design.x.length);
  for (const block of design.blocks) draw(block.start, block.end);
}

const maxPecMove = 2047;

function writePecBlock(
  writer: ByteWriter,
  design: Design,
  threads: readonly number[],
  name: string,
) {
  writer.text(`LA:${toMachineName(name).padEnd(16)}\r`);
  writer.fill(0x20, 12);
  writer.u8(0xff, 0x00, pecIconWidth / 8, pecIconHeight);
  writer.fill(0x20, 12);
  writer.u8(threads.length - 1, ...threads);
  writer.fill(0x20, 463 - threads.length);

  const { left, right, top, bottom } = measure(design.x, design.y);
  const start = writer.length;
  writer.u16(0);
  writer.u8(0, 0, 0);
  writer.u8(0x31, 0xff, 0xf0);
  writer.u16(right - left, bottom - top, 0x1e0, 0x1b0);
  // Where the needle starts, seen from the top left corner of the design.
  const startX = Math.min(maxPecMove, design.x[0]! - left);
  const startY = Math.min(maxPecMove, design.y[0]! - top);
  writer.u8(0x90 | (startX >> 8), startX, 0x90 | (startY >> 8), startY);

  const long = (value: number, flag: number) =>
    writer.u8(0x80 | flag | ((value >> 8) & 15), value);
  const short = (value: number) => {
    if (value > -64 && value < 63) writer.u8(value & 0x7f);
    else long(value, 0);
  };
  let changes = 0;
  let trims = false;
  writeRecords(
    design,
    maxPecMove,
    {
      stitch: (dx, dy) => {
        // The cut is a flag on the next jump. Without one, add an empty jump.
        if (trims) writer.u8(0xa0, 0, 0xa0, 0);
        trims = false;
        short(dx);
        short(dy);
      },
      jump: (dx, dy) => {
        long(dx, trims ? 0x20 : 0x10);
        long(dy, trims ? 0x20 : 0x10);
        trims = false;
      },
      trim: () => {
        trims = true;
      },
      changeThread: () => {
        writer.u8(0xfe, 0xb0, changes % 2 === 0 ? 2 : 1);
        changes += 1;
      },
    },
    startX + left,
    startY + top,
  );
  writer.u8(0xff);
  writer.patch(start + 2, writer.length - start, 3);
  writePecIcons(writer, design);
}

const maxSectionPoints = 1000;

/**
 * The part that PE-Design and other programs edit. Machines ignore it. It
 * repeats the stitches as sections: 0 is sewn, 1 is a move.
 */
function writePesObjects(
  writer: ByteWriter,
  design: Design,
  threads: readonly number[],
) {
  const { left, right, top, bottom } = measure(design.x, design.y);
  const width = right - left;
  const height = bottom - top;
  writer.u16(7);
  writer.text("CEmbOne");
  writer.fill(0, 16);
  // Places the design in the middle of a 130 x 180 mm hoop.
  writer.f32(1, 0, 0, 1);
  writer.f32(350 + 1300 / 2 - width / 2, 100 + height + 1800 / 2 - height / 2);
  writer.u16(1, 0, 0, width, height);
  writer.fill(0, 8);
  const sectionCountAt = writer.length;
  writer.u16(0, 0xffff, 0, 7);
  writer.text("CSewSeg");

  let sections = 0;
  const changes: (readonly [section: number, thread: number])[] = [];
  const point = (index: number) =>
    writer.u16(design.x[index]! - left, design.y[index]! - bottom);
  const section = (kind: 0 | 1, thread: number, from: number, to: number) => {
    if (sections > 0) writer.u16(0x8003);
    writer.u16(kind, thread, to - from);
    for (let index = from; index < to; index += 1) point(index);
    sections += 1;
  };
  design.blocks.forEach((block, blockIndex) => {
    const thread = threads[blockIndex]!;
    changes.push([sections, thread]);
    let from = block.start;
    while (from < block.end) {
      let to = from + 1;
      while (
        to < block.end &&
        to - from < maxSectionPoints &&
        design.links[to] === link.sew
      ) {
        to += 1;
      }
      const isFull = to - from === maxSectionPoints;
      if (from > 0 && design.links[from] !== link.sew) {
        section(1, thread, from - 1, from + 1);
      }
      section(0, thread, from, to);
      // A section that goes on in the next one repeats its last point there.
      from =
        isFull && to < block.end && design.links[to] === link.sew ? to - 1 : to;
    }
  });
  writer.u16(changes.length, ...changes.flat());
  writer.patch(sectionCountAt, sections, 2);
  writer.u16(0, 0);
  return sections;
}

const maxPesThreads = 255;
const maxPesSections = 65_535;

function writePes(design: Design, { name }: WriteOptions) {
  if (design.blocks.length > maxPesThreads) {
    throw new EmbroideryFileError(
      `PES holds up to ${maxPesThreads} thread changes, and this design has more. Convert it to another format, or combine colors in embroidery software first.`,
    );
  }
  const threads = matchBrotherThreads(design.blocks.map(({ color }) => color));
  const writeHeader = (writer: ByteWriter, objects: 0 | 1) => {
    writer.text("#PES0001");
    writer.u32(0);
    writer.u16(1, 1, objects, objects ? 0xffff : 0, 0);
  };
  let writer = new ByteWriter();
  writeHeader(writer, 1);
  if (writePesObjects(writer, design, threads) > maxPesSections) {
    // The count does not fit. The part is optional, so leave it out.
    writer = new ByteWriter();
    writeHeader(writer, 0);
  }
  writer.patch(8, writer.length, 4);
  writePecBlock(writer, design, threads, name);
  return writer.finish();
}

// ----------------------------------------------------- Choosing a writer

export interface WriteOptions {
  readonly name: string;
  readonly date: Date;
}

export const outputFormats = {
  pes: { name: "PES", machines: "Brother, Baby Lock", write: writePes },
  dst: { name: "DST", machines: "Tajima and most brands", write: writeDst },
  jef: { name: "JEF", machines: "Janome, Elna", write: writeJef },
  exp: { name: "EXP", machines: "Bernina, Melco", write: writeExp },
} as const satisfies Readonly<
  Record<
    string,
    {
      name: string;
      machines: string;
      write: (design: Design, options: WriteOptions) => Uint8Array<ArrayBuffer>;
    }
  >
>;

export type OutputFormat = keyof typeof outputFormats;

export function writeDesign(
  design: Design,
  format: OutputFormat,
  options: WriteOptions,
) {
  return outputFormats[format].write(design, options);
}
