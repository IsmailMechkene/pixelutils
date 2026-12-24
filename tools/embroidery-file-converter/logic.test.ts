import { describe, expect, it } from "vitest";

import {
  checkHoops,
  EmbroideryFileError,
  link,
  recolor,
  summarize,
  type Design,
} from "./design";
import { expand } from "./expand";
import {
  convertDesign,
  createColorList,
  formatSize,
  getPictureName,
} from "./logic";
import { readDesign } from "./readers";
import { brotherThreads, janomeThreads, matchBrotherThreads } from "./threads";
import {
  exceedsJanomeHoops,
  outputFormats,
  type OutputFormat,
} from "./writers";

const formats = Object.keys(outputFormats) as OutputFormat[];
const date = new Date(2026, 0, 2, 3, 4, 5);

type Point = readonly [x: number, y: number, kind?: number];

function makeDesign(
  points: readonly Point[],
  colors: readonly string[] = [],
): Design {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const middle = (values: readonly number[]) => {
    const low = values.reduce((a, b) => Math.min(a, b));
    const high = values.reduce((a, b) => Math.max(a, b));
    return Math.round((low + high) / 2);
  };
  const middleX = middle(xs);
  const middleY = middle(ys);
  const links = points.map(([, , kind], index) =>
    index === 0 ? link.color : (kind ?? link.sew),
  );
  const starts = links.flatMap((kind, index) =>
    kind === link.color ? [index] : [],
  );
  return {
    x: Int32Array.from(xs, (value) => value - middleX),
    y: Int32Array.from(ys, (value) => value - middleY),
    links: Uint8Array.from(links),
    blocks: starts.map((start, index) => ({
      start,
      end: starts[index + 1] ?? points.length,
      color: colors[index] ?? "#000000",
      name: "",
    })),
    hasColors: true,
    notes: [],
  };
}

const points = (design: Design) =>
  Array.from(design.x, (x, index) => [x, design.y[index]!]);

const sample = makeDesign(
  [
    [0, 0],
    [10, 20],
    [30, -5],
    // Too long for one record of DST, JEF and EXP, and sewn all the same.
    [230, -5],
    [235, 7],
    [500, 300, link.trim],
    [510, 310],
    [700, -400, link.color],
    [690, -390],
    [670, -390, link.jump],
    [650, -380],
    // Farther than one record of any format.
    [3000, -380, link.trim],
    [3010, -370],
    [2990, -350, link.color],
    [2980, -340],
  ],
  ["#ed171f", "#0a55a3", "#ed171f"],
);

function join(...parts: readonly (readonly number[] | Uint8Array | string)[]) {
  return Uint8Array.from(
    parts.flatMap((part) =>
      typeof part === "string"
        ? Array.from(part, (char) => char.charCodeAt(0))
        : [...part],
    ),
  );
}

const le16 = (value: number) => [value & 255, (value >> 8) & 255];
const le32 = (value: number) => [...le16(value), ...le16(value >> 16)];
const be16 = (value: number) => le16(value).reverse();
const be32 = (value: number) => le32(value).reverse();
const zeros = (count: number) => new Array<number>(count).fill(0);
const ascii = (bytes: Uint8Array) => String.fromCharCode(...bytes);

describe("writing and reading again", () => {
  it.each(formats)("keeps stitches, trims and threads in %s", (format) => {
    const { name, data } = convertDesign(sample, format, "My rose.vp3", date);
    expect(name).toBe(`My rose.${format}`);
    const { design, format: found } = readDesign(data, name);
    expect(found).toBe(format);
    expect(points(design)).toEqual(points(sample));
    expect(design.blocks.map(({ start, end }) => [start, end])).toEqual(
      sample.blocks.map(({ start, end }) => [start, end]),
    );
    expect(design.links[3]).toBe(link.sew);
    expect(design.links[5]).toBe(link.trim);
    expect(design.links[11]).toBe(link.trim);
    expect(summarize(design).colorChanges).toBe(2);
    expect(design.notes).toEqual([]);
    // Writing what was read gives the same file, so nothing drifts.
    const again = convertDesign(design, format, name, date).data;
    expect(again.findIndex((byte, index) => byte !== data[index])).toBe(-1);
    expect(again.length).toBe(data.length);
  });

  it.each(formats)("handles every step length in %s", (format) => {
    const steps: Point[] = [[0, 0]];
    let x = 0;
    let y = 0;
    for (let size = 1; size <= 300; size += 1) {
      const sign = size % 2 ? 1 : -1;
      x += sign * size;
      y -= sign * (300 - size);
      steps.push([x, y, size % 7 === 0 ? link.jump : link.sew]);
    }
    const design = makeDesign(steps);
    const { data, name } = convertDesign(design, format, "steps", date);
    expect(points(readDesign(data, name).design)).toEqual(points(design));
  });

  it("goes through all formats one after the other", () => {
    let design: Design = sample;
    for (const format of [...formats, ...formats]) {
      const { data, name } = convertDesign(design, format, "chain", date);
      design = readDesign(data, name).design;
    }
    expect(points(design)).toEqual(points(sample));
    expect(design.blocks).toHaveLength(3);
  });

  it("keeps the nearest thread colors in PES and JEF only", () => {
    const read = (format: OutputFormat) => {
      const { data, name } = convertDesign(sample, format, "colors", date);
      return readDesign(data, name).design;
    };
    expect(read("pes").blocks.map(({ name }) => name)).toEqual([
      "Red",
      "Blue",
      "Red",
    ]);
    expect(read("jef").blocks[0]!.color).toBe(read("jef").blocks[2]!.color);
    expect(read("jef").hasColors).toBe(true);
    expect(read("dst").hasColors).toBe(false);
    expect(read("exp").hasColors).toBe(false);
  });

  it("does not freeze on a very large design", () => {
    const rows: Point[] = Array.from({ length: 150_000 }, (_, index) => [
      Math.floor(index / 40),
      (index % 2 ? 39 - (index % 40) : index % 40) * 20,
      index % 5000 === 0 ? link.trim : link.sew,
    ]);
    const design = makeDesign(rows);
    const { data, name } = convertDesign(design, "dst", "large", date);
    expect(readDesign(data, name).design.x.length).toBe(150_000);
  });
});

describe("file headers", () => {
  it("fills in the DST header", () => {
    const { data } = convertDesign(sample, "dst", "Blümchen 2026.pes", date);
    const header = ascii(data.subarray(0, 512));
    expect(header).toMatch(/^LA:Blumchen {8}\rST: +\d+\rCO: {2}2\r/);
    const field = (key: string) =>
      Number(header.slice(header.indexOf(`\r${key}:`) + 4).split("\r")[0]);
    expect(field("ST")).toBe((data.length - 512) / 3);
    expect(field("+X") + field("-X")).toBe(3010);
    expect(field("+Y") + field("-Y")).toBe(710);
    expect(header).toContain("\x1a");
    expect([...data.subarray(-3)]).toEqual([0, 0, 0xf3]);
  });

  it("fills in the JEF header and picks a hoop", () => {
    const hoopOf = (width: number, height: number) => {
      const design = makeDesign([
        [0, 0],
        [width, height, link.jump],
      ]);
      const { data } = convertDesign(design, "jef", "hoop", date);
      return new DataView(data.buffer).getUint32(32, true);
    };
    expect(hoopOf(500, 500)).toBe(1);
    expect(hoopOf(1000, 1000)).toBe(3);
    expect(hoopOf(1300, 1900)).toBe(2);
    expect(hoopOf(1900, 1900)).toBe(4);
    expect(hoopOf(2500, 1900)).toBe(0);
    expect(exceedsJanomeHoops(2500, 1900)).toBe(true);
    expect(exceedsJanomeHoops(1300, 1900)).toBe(false);

    const { data } = convertDesign(sample, "jef", "jef", date);
    const view = new DataView(data.buffer);
    expect(ascii(data.subarray(8, 22))).toBe("20260102030405");
    expect(view.getUint32(0, true)).toBe(0x74 + 3 * 8);
    expect(view.getUint32(24, true)).toBe(3);
    expect(view.getUint32(28, true)).toBe(
      (data.length - view.getUint32(0, true)) / 2,
    );
    expect([...data.subarray(-2)]).toEqual([0x80, 0x10]);
  });

  it("writes a PES part for programs and one for the machine", () => {
    const { data } = convertDesign(sample, "pes", "ünï", date);
    const view = new DataView(data.buffer);
    const pec = view.getUint32(8, true);
    expect(ascii(data.subarray(0, 8))).toBe("#PES0001");
    expect(ascii(data.subarray(pec, pec + 19))).toBe(`LA:uni${" ".repeat(13)}`);
    expect(data[pec + 0x30]).toBe(2);
    // The length of the stitches ends where the small pictures start.
    const length =
      view.getUint16(pec + 0x202, true) + (data[pec + 0x204]! << 16);
    const icons = pec + 0x200 + length;
    expect(data[icons - 1]).toBe(0xff);
    expect(data.length - icons).toBe(4 * 228);
  });

  it("refuses more threads than PES can hold", () => {
    const many = makeDesign(
      Array.from({ length: 512 }, (_, index) => [
        index % 9,
        index,
        index % 2 ? link.sew : link.color,
      ]),
    );
    expect(() => convertDesign(many, "pes", "many", date)).toThrow(
      /up to 255 thread changes/,
    );
    expect(
      convertDesign(many, "dst", "many", date).data.length,
    ).toBeGreaterThan(512);
  });
});

describe("reading single formats", () => {
  it("reads DST with colors in the header and y upwards", () => {
    const header = "LA:x\rTC:#FF8000,Orange,12\r".padEnd(512, " ");
    const dst = join(header, [
      ...[0, 0, 3],
      // 1 to the right and 1 up, then 81 to the right.
      ...[0x81, 0, 3],
      ...[0, 0, 7],
      ...[0, 0, 0xf3],
    ]);
    const { design } = readDesign(dst, "a.dst");
    expect(points(design)).toEqual([
      [-41, 0],
      [-40, -1],
      [41, -1],
    ]);
    expect(design.blocks[0]).toMatchObject({
      color: "#ff8000",
      name: "Orange 12",
    });
  });

  it("reads EXP with jumps, a trim and a thread change", () => {
    const exp = join(
      [0, 0, 10, 0, 0x80, 0x80, 7, 0, 0x80, 4, 50, 0, 0, 0],
      [5, 251, 0x80, 1, 0, 0, 5, 0],
    );
    const { design } = readDesign(exp, "a.exp");
    expect([...design.links]).toEqual([3, 0, 2, 0, 3]);
    expect(points(design).at(-1)).toEqual([35, 2]);
  });

  it("treats a long travel in JEF as a cut, not as a stitch", () => {
    const { data } = convertDesign(
      makeDesign([
        [0, 0],
        [900, 0, link.sew],
        [905, 0],
      ]),
      "jef",
      "travel",
      date,
    );
    expect(readDesign(data, "travel.jef").design.links[1]).toBe(link.trim);
  });

  it("keeps the thread at a JEF stop without a color", () => {
    const { data } = convertDesign(sample, "jef", "stop", date);
    new DataView(data.buffer).setUint32(0x74 + 4, 0, true);
    const { blocks } = readDesign(data, "stop.jef").design;
    expect(blocks).toHaveLength(3);
    expect(blocks[1]!.color).toBe(blocks[0]!.color);
  });

  it("reads SEW threads and stitches", () => {
    const sew = join(
      le16(2),
      le16(1),
      le16(2),
      zeros(0x1d78 - 6),
      [0, 0, 10, 0, 0x80, 1, 0, 0, 0, 246, 0x80, 0x10],
    );
    const { design } = readDesign(sew, "a.sew");
    expect(design.blocks.map(({ name }) => name)).toEqual([
      janomeThreads[0]!.name,
      janomeThreads[1]!.name,
    ]);
    expect(points(design)).toEqual([
      [-5, -5],
      [5, -5],
      [5, 5],
    ]);
  });

  it("reads XXX with long stitches and colors", () => {
    const xxx = join(
      zeros(0x100),
      [0, 0, 0x7d, ...le16(300), ...le16(-20), 0x7f, 3, 0, 0],
      [0x7f, 1, 50, 0, 0, 0, 0x7f, 8, 0, 0, 10, 0, 0x7f, 0x7f, 0, 0],
      [0, 0, 0, 0xff, 0, 0, 0, 0, 0x80, 0],
    );
    const { design } = readDesign(xxx, "a.xxx");
    expect([...design.links]).toEqual([3, 0, 2, 3]);
    expect(design.blocks.map(({ color }) => color)).toEqual([
      "#ff0000",
      "#008000",
    ]);
    expect(summarize(design)).toMatchObject({ width: 360, height: 20 });
  });

  it("reads VP3 blocks with their own start and Unicode names", () => {
    const text = (value: string) => {
      const bytes = new TextEncoder().encode(value);
      return [...be16(bytes.length), ...bytes];
    };
    const block = (x: number, y: number, name: string, stitches: number[]) => {
      const body = [
        ...be32(x * 100),
        ...be32(y * 100),
        ...[1, 0, 0x12, 0x34, 0x56, 0, 0, 0, 0, 0],
        ...text("7"),
        ...text(name),
        ...text("Robison"),
        ...zeros(18),
        ...stitches,
        0,
      ];
      return [0, 5, 0, ...be32(body.length), ...body];
    };
    const vp3 = join(
      "%vsm%\0",
      text("maker"),
      zeros(7),
      text("note"),
      zeros(32),
      be32(0),
      be32(0),
      zeros(27),
      text(""),
      zeros(24),
      text("maker"),
      be16(2),
      block(0, 0, "Himmel\u202e blå", [0, 0, 20, 0, 128, 1, 1, 44, 0, 0]),
      block(320, -50, "", [0, 0, 0, 10]),
    );
    const { design } = readDesign(vp3, "a.vp3");
    expect(points(design)).toEqual([
      [-160, -30],
      [-140, -30],
      [160, -30],
      [160, 20],
      [160, 30],
    ]);
    expect(design.blocks[0]).toMatchObject({
      color: "#123456",
      name: "Robison 7 Himmel blå",
    });
    expect(design.blocks[1]!.start).toBe(3);
  });

  it("reads exact thread colors from PES version 6", () => {
    const { data } = convertDesign(sample, "pes", "v6", date);
    const pec = data.subarray(new DataView(data.buffer).getUint32(8, true));
    const text = (value: string) => [
      value.length,
      ...Array.from(value, (char) => char.charCodeAt(0)),
    ];
    const thread = (name: string, rgb: readonly number[]) => [
      ...text("123"),
      ...rgb,
      ...zeros(5),
      ...text(name),
      ...text("Madeira"),
      ...text(""),
    ];
    const start = [
      ...[1, 0, 0x30, 0x32],
      ...zeros(5),
      ...zeros(36),
      ...text(""),
      ...zeros(24),
      ...zeros(6),
      ...le16(3),
      ...thread("Tomato", [250, 60, 40]),
      ...thread("Sea", [10, 90, 160]),
      ...thread("Tomato", [250, 60, 40]),
    ];
    const pes = join("#PES0060", le32(12 + start.length), start, pec);
    const { blocks } = readDesign(pes, "v6.pes").design;
    expect(blocks[0]).toMatchObject({
      color: "#fa3c28",
      name: "Madeira 123 Tomato",
    });
    expect(blocks[1]!.color).toBe("#0a5aa0");

    // The same stitches on their own, as Brother PEC.
    const { design, format } = readDesign(join("#PEC0001", pec), "v6.pec");
    expect(format).toBe("pec");
    expect(points(design)).toEqual(points(sample));
  });

  it("reads HUS", () => {
    // Every value has a code of 9 bits, which needs no search for repeats.
    const pack = (values: readonly number[]) => {
      const bits = [
        [values.length, 16],
        [0, 5],
        [11, 5],
        [511, 9],
        [0, 5],
        [0, 5],
        ...values.map((value) => [value, 9] as const),
      ]
        .map(([value, size]) => value!.toString(2).padStart(size!, "0"))
        .join("");
      return (bits.match(/.{1,8}/g) ?? []).map((byte) =>
        Number.parseInt(byte.padEnd(8, "0"), 2),
      );
    };
    // The last symbol stands for "repeat the byte before 3 times".
    expect([...expand(Uint8Array.from(pack([65, 256, 66])), 5)]).toEqual([
      65, 65, 65, 65, 66,
    ]);
    expect(() => expand(Uint8Array.from(pack([256])), 5)).toThrow(/damaged/);

    const commands = pack([0x80, 0x80, 0x84, 0x80, 0x90]);
    const x = pack([0, 10, 0, 246, 0]);
    const y = pack([0, 0, 0, 20, 0]);
    const at = 42 + 4;
    const hus = join(
      [0x5d, 0xfc, 0xc8, 0],
      le32(5),
      le32(2),
      zeros(8),
      le32(at),
      le32(at + commands.length),
      le32(at + commands.length + x.length),
      zeros(10),
      le16(0),
      le16(1),
      commands,
      x,
      y,
    );
    const { design } = readDesign(hus, "a.hus");
    expect(points(design)).toEqual([
      [-5, 10],
      [5, 10],
      [-5, -10],
    ]);
    expect(design.blocks).toHaveLength(2);
  });
});

describe("files that cannot be used", () => {
  const refuse = (bytes: Uint8Array, name: string) => {
    try {
      readDesign(bytes, name);
    } catch (cause) {
      expect(cause).toBeInstanceOf(EmbroideryFileError);
      return (cause as Error).message;
    }
    throw new Error("The file was accepted");
  };

  it("explains what else was chosen", () => {
    expect(refuse(new Uint8Array(), "a.pes")).toMatch(/is empty/);
    expect(refuse(join([0xd0, 0xcf, 0x11, 0xe0], zeros(600)), "a.emb")).toMatch(
      /working file/,
    );
    expect(refuse(join("\x89PNG\r\n", zeros(600)), "a.pes")).toMatch(/picture/);
    expect(refuse(join("PK\x03\x04", zeros(600)), "a.dst")).toMatch(/archive/);
    expect(refuse(join("%Vp4%", zeros(600)), "a.vp4")).toMatch(/VP3/);
    expect(refuse(join("hello".repeat(200)), "a.pes")).toMatch(/not Brother/);
    expect(refuse(join("hello".repeat(200)), "a.txt")).toMatch(/Choose a PES/);
    expect(refuse(join("hello".repeat(200)), "constructor")).toMatch(
      /Choose a PES/,
    );
  });

  it("refuses text that only has the right ending", () => {
    const text = join("Dear customer, here is the design.\n".repeat(60));
    for (const name of ["a.dst", "a.xxx", "a.sew"]) refuse(text, name);
  });

  it("refuses designs without stitches", () => {
    const empty = join("LA:empty".padEnd(512, " "), [0, 0, 0xf3]);
    expect(refuse(empty, "a.dst")).toMatch(/no stitches/);
  });

  it("never fails in an unexpected way on cut or damaged files", () => {
    for (const format of formats) {
      const { data, name } = convertDesign(sample, format, "cut", date);
      const attempt = (bytes: Uint8Array) => {
        try {
          expect(readDesign(bytes, name).design.x.length).toBeGreaterThan(1);
        } catch (cause) {
          expect(cause).toBeInstanceOf(EmbroideryFileError);
        }
      };
      for (let length = 1; length < data.length; length += 3) {
        attempt(data.slice(0, length));
      }
      for (let index = 0; index < data.length; index += 1) {
        const broken = data.slice();
        broken[index]! ^= 0xff;
        attempt(broken);
      }
    }
  });

  it("says so when a file ends too early", () => {
    for (const format of ["dst", "jef"] as const) {
      const { data, name } = convertDesign(sample, format, "cut", date);
      const { notes } = readDesign(data.slice(0, -9), name).design;
      expect(notes.join()).toMatch(/ends before the design does/);
    }
  });
});

describe("facts and texts", () => {
  it("shows sizes in mm and inches", () => {
    expect(formatSize(1016, 508)).toEqual({
      mm: "101.6 x 50.8 mm",
      inches: "4.00 x 2.00 in",
    });
  });

  it("checks the sewing field of common hoops", () => {
    expect(checkHoops(1000, 1000).map(({ fit }) => fit)).toEqual([
      "yes",
      "yes",
      "yes",
      "yes",
      "yes",
    ]);
    expect(checkHoops(1700, 1200).map(({ fit }) => fit)).toEqual([
      "no",
      "turned",
      "turned",
      "yes",
      "yes",
    ]);
  });

  it("uses picked colors when it converts", () => {
    const { data, name } = convertDesign(
      recolor(sample, ["#ffff00", "#000000", "#ffff00"]),
      "pes",
      "picked",
      date,
    );
    expect(
      readDesign(data, name).design.blocks.map((block) => block.name),
    ).toEqual(["Yellow", "Black", "Yellow"]);
  });

  it("gives different colors different Brother threads", () => {
    const close = ["#ed171f", "#ee181f", "#ef1a22", "#ed171f"];
    const matched = matchBrotherThreads(close);
    expect(matched[0]).toBe(matched[3]);
    expect(new Set(matched).size).toBe(3);
    expect(brotherThreads[matched[0]! - 1]!.name).toBe("Red");
  });

  it("lists the threads and cleans file names", () => {
    const { name, text } = createColorList(sample, "vp3", "../a/Rosé.vp3");
    expect(name).toMatch(/Rosé-colors\.txt$/);
    expect(name).not.toContain("/");
    expect(text).toContain("1. #ED171F (7 stitches)");
    expect(text).toContain("301.0 x 71.0 mm");
    expect(text).not.toContain("stores no colors");
    expect(getPictureName("Rosé.vp3")).toBe("Rosé.png");
    expect(getPictureName(".pes")).toMatch(/\.png$/);
    expect(
      createColorList({ ...sample, hasColors: false }, "dst", "a.dst").text,
    ).toContain("stores no colors");
  });
});
