import { deflateSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import {
  createCodebookCsv,
  createDataCsv,
  readFirstCases,
  readSpssFile,
  type ExportOptions,
} from "./logic";

const systemMissing = -Number.MAX_VALUE;
const encoder = new TextEncoder();

interface TestVariable {
  readonly name: string;
  readonly width?: number;
  readonly format?: number;
  readonly label?: string;
  readonly missingCount?: number;
  readonly missing?: readonly (number | string)[];
  readonly labels?: readonly (readonly [number | string, string])[];
}

interface TestFile {
  readonly variables: readonly TestVariable[];
  readonly cases: readonly (readonly (number | string)[])[];
  readonly littleEndian?: boolean;
  readonly compression?: 0 | 1 | 2;
  readonly caseCount?: number;
  readonly extensions?: readonly (readonly [number, number, Uint8Array])[];
  readonly encode?: (text: string) => Uint8Array;
}

/** Writes a system file the way SPSS does, so that the parser can read it. */
function buildSav({
  variables,
  cases,
  littleEndian = true,
  compression = 0,
  caseCount = cases.length,
  extensions = [],
  encode = (text) => encoder.encode(text),
}: TestFile): Uint8Array<ArrayBuffer> {
  const output: number[] = [];
  const add = (bytes: Iterable<number>) => {
    for (const byte of bytes) output.push(byte);
  };
  const number = (size: number, write: (view: DataView) => void) => {
    const bytes = new Uint8Array(size);
    write(new DataView(bytes.buffer));
    return bytes;
  };
  const int = (value: number) =>
    number(4, (view) => view.setInt32(0, value, littleEndian));
  const long = (value: number) =>
    number(8, (view) => view.setBigInt64(0, BigInt(value), littleEndian));
  const float = (value: number) =>
    number(8, (view) => view.setFloat64(0, value, littleEndian));
  const text = (value: string, length: number) => {
    const bytes = new Uint8Array(length).fill(0x20);
    bytes.set(encode(value).subarray(0, length));
    return bytes;
  };
  const either = (value: number | string) =>
    typeof value === "number" ? float(value) : text(value, 8);

  add(encoder.encode(compression === 2 ? "$FL3" : "$FL2"));
  add(text("@(#) SPSS DATA FILE test", 60));
  for (const value of [2, 0, compression, 0, caseCount]) add(int(value));
  add(float(100));
  add(text("23 Dec 26", 9));
  add(text("12:00:00", 8));
  add(text("Survey", 64));
  add([0, 0, 0]);

  const variableRecord = (
    width: number,
    variable: Partial<TestVariable> & { name: string },
  ) => {
    add(int(2));
    add(int(width));
    add(int(variable.label ? 1 : 0));
    add(int(variable.missingCount ?? variable.missing?.length ?? 0));
    const format = ((variable.format ?? (width > 0 ? 1 : 5)) << 16) | (8 << 8);
    add(int(format));
    add(int(format));
    add(text(variable.name, 8));
    if (variable.label) {
      const label = encode(variable.label);
      add(int(label.length));
      add(label);
      add(new Uint8Array((4 - (label.length % 4)) % 4));
    }
    for (const value of variable.missing ?? []) add(either(value));
    for (let rest = 8; rest < width; rest += 8) {
      add(int(2));
      add(int(-1));
      for (let index = 0; index < 4; index += 1) add(int(0));
      add(text("", 8));
    }
    return Math.max(1, Math.ceil(width / 8));
  };

  let position = 0;
  const positions = variables.map((variable) => {
    const start = position;
    const width = variable.width ?? 0;
    if (width <= 255) position += variableRecord(width, variable);
    for (let left = width, part = 0; width > 255 && left > 0; left -= 252) {
      position += variableRecord(left > 252 ? 255 : left, {
        ...(part === 0 ? variable : {}),
        name: part === 0 ? variable.name : `V${part}`,
      });
      part += 1;
    }
    return start;
  });
  variables.forEach(({ labels }, index) => {
    if (!labels) return;
    add(int(3));
    add(int(labels.length));
    for (const [value, label] of labels) {
      const bytes = encode(label);
      add(either(value));
      add([bytes.length]);
      add(bytes);
      add(new Uint8Array((8 - ((bytes.length + 1) % 8)) % 8));
    }
    add(int(4));
    add(int(1));
    add(int(positions[index] + 1));
  });
  for (const [subtype, size, data] of extensions) {
    add(int(7));
    add(int(subtype));
    add(int(size));
    add(int(data.length / size));
    add(data);
  }
  add(int(999));
  add(int(0));

  // Every value as 8-byte units.
  const units: { bytes: Uint8Array; value?: number }[] = [];
  for (const row of cases) {
    row.forEach((value, index) => {
      if (typeof value === "number") {
        units.push({ bytes: float(value), value });
        return;
      }
      const width = variables[index].width ?? 0;
      const bytes = text(value, width);
      const stored: number[] = [];
      if (width <= 255) stored.push(...text(value, Math.ceil(width / 8) * 8));
      for (let part = 0; width > 255 && part * 252 < width; part += 1) {
        const left = width - part * 252;
        const segment = new Uint8Array(Math.ceil(Math.min(left, 255) / 8) * 8);
        segment.fill(0x20);
        segment.set(bytes.subarray(part * 255, (part + 1) * 255));
        stored.push(...segment);
      }
      for (let start = 0; start < stored.length; start += 8) {
        units.push({ bytes: Uint8Array.from(stored.slice(start, start + 8)) });
      }
    });
  }
  if (compression === 0) {
    units.forEach(({ bytes }) => add(bytes));
    return Uint8Array.from(output);
  }
  const packed: number[] = [];
  for (let start = 0; start <= units.length; start += 8) {
    const group = units.slice(start, start + 8);
    const codes = group.map(({ bytes, value }) => {
      if (value === systemMissing) return 255;
      if (
        value !== undefined &&
        Number.isInteger(value) &&
        value > -100 &&
        value < 152
      ) {
        return value + 100;
      }
      return bytes.every((byte) => byte === 0x20) ? 254 : 253;
    });
    packed.push(...codes, ...(codes.length < 8 ? [252] : []));
    while (packed.length % 8 > 0) packed.push(0);
    group.forEach(({ bytes }, index) => {
      if (codes[index] === 253) packed.push(...bytes);
    });
  }
  if (compression === 1) {
    add(packed);
    return Uint8Array.from(output);
  }
  // Two blocks, split where a command and its data can fall apart.
  const split = 8;
  const blocks = [packed.slice(0, split), packed.slice(split)].map((block) =>
    deflateSync(Uint8Array.from(block)),
  );
  const start = output.length;
  const trailer = start + 24 + blocks[0].length + blocks[1].length;
  for (const value of [start, trailer, 24 + blocks.length * 24])
    add(long(value));
  blocks.forEach(add);
  add(long(-100));
  add(long(0));
  add(int(split));
  add(int(blocks.length));
  let offset = start + 24;
  blocks.forEach((block, index) => {
    add(long(start + index * split));
    add(long(offset));
    add(int(index === 0 ? split : packed.length - split));
    add(int(block.length));
    offset += block.length;
  });
  return Uint8Array.from(output);
}

const defaults: ExportOptions = {
  values: "codes",
  separator: ",",
  blankMissing: false,
};

async function toCsv(file: TestFile, options: Partial<ExportOptions> = {}) {
  const { parts } = await createDataCsv(readSpssFile(buildSav(file)), {
    ...defaults,
    ...options,
  });
  return parts.join("").replace("\ufeff", "").trimEnd().split("\r\n");
}

const survey: TestFile = {
  variables: [
    {
      name: "SEX",
      label: "Gender of the person",
      labels: [
        [1, "Male"],
        [2, "Female"],
        [99, "No answer"],
      ],
      missing: [99],
    },
    { name: "CITY", width: 12 },
    { name: "SCORE", missingCount: -3, missing: [-10, -1, 0] },
  ],
  cases: [
    [1, "Köln", 1.5],
    [2, "", systemMissing],
    [99, "=1+1", -5],
    [2, "New York, NY", 250],
  ],
};

describe("reading cases", () => {
  it.each([
    ["uncompressed", 0, true],
    ["compressed", 1, true],
    ["ZLIB compressed", 2, true],
    ["uncompressed big endian", 0, false],
    ["compressed big endian", 1, false],
    ["ZLIB compressed big endian", 2, false],
  ] as const)("reads %s files", async (_, compression, littleEndian) => {
    const extensions = [[20, 1, encoder.encode("UTF-8")]] as const;
    expect(
      await toCsv({ ...survey, compression, littleEndian, extensions }),
    ).toEqual([
      "SEX,CITY,SCORE",
      "1,Köln,1.5",
      "2,,",
      "99,'=1+1,-5",
      '2,"New York, NY",250',
    ]);
  });

  it("writes labels and leaves missing values blank on request", async () => {
    const extensions = [[20, 1, encoder.encode("UTF-8")]] as const;
    expect(
      await toCsv(
        { ...survey, extensions },
        { values: "labels", blankMissing: true, separator: ";" },
      ),
    ).toEqual([
      "SEX;CITY;SCORE",
      "Male;Köln;1,5",
      "Female;;",
      ";'=1+1;",
      'Female;"New York, NY";250',
    ]);
  });

  it("joins text over 255 bytes and uses the long names", async () => {
    const long = Array.from({ length: 700 }, (_, index) =>
      String.fromCharCode(97 + (index % 26)),
    ).join("");
    const file: TestFile = {
      variables: [{ name: "COMMENT", width: 700 }, { name: "AFTER" }],
      cases: [
        [long, 5],
        ["short", 6],
      ],
      extensions: [
        [13, 1, encoder.encode("COMMENT=What_do_you_think\tAFTER=Next")],
        [14, 1, encoder.encode("COMMENT=00700\0\t")],
      ],
    };
    for (const compression of [0, 1, 2] as const) {
      expect(await toCsv({ ...file, compression })).toEqual([
        "What_do_you_think,Next",
        `${long},5`,
        "short,6",
      ]);
    }
  });

  it("converts dates and times", async () => {
    const day = 86_400;
    // 23 December 2026 is this many days after 14 October 1582.
    const today = 162_238 * day;
    const formats = [20, 22, 21, 25, 3];
    const file: TestFile = {
      variables: formats.map((format, index) => ({
        name: `V${index}`,
        format,
      })),
      cases: [
        [today, today + 3661.5, 90_061, -60, today],
        [systemMissing, -1, 0, 0, 0],
      ],
    };
    expect(await toCsv(file)).toEqual([
      "V0,V1,V2,V3,V4",
      `2026-12-23,2026-12-23 01:01:01.500,25:01:01,-00:01:00,${today}`,
      ",-1,00:00:00,00:00:00,0",
    ]);
  });

  it("reads many cases in batches", async () => {
    const cases = Array.from({ length: 2500 }, (_, index) => [index, "x"]);
    const lines = await toCsv({
      variables: [{ name: "ID" }, { name: "T", width: 1 }],
      cases,
      compression: 2,
      caseCount: -1,
    });
    expect(lines).toHaveLength(2501);
    expect(lines[2500]).toBe("2499,x");
  });
});

describe("encodings", () => {
  const cyrillic = (text: string) =>
    Uint8Array.from(text, (character) => {
      const code = character.charCodeAt(0);
      return code > 0x400 ? code - 0x350 : code;
    });
  const file: TestFile = {
    variables: [
      { name: "Q1", width: 8, label: "Ответ", labels: [["да", "Согласен"]] },
    ],
    cases: [["да"]],
    encode: cyrillic,
  };
  const machineInfo = (code: number) => {
    const bytes = new Uint8Array(32);
    new DataView(bytes.buffer).setInt32(28, code, true);
    return [3, 4, bytes] as const;
  };

  it("uses the encoding that the file names", () => {
    for (const extension of [
      [20, 1, encoder.encode("windows-1251")] as const,
      [20, 1, encoder.encode("CP1251")] as const,
      machineInfo(1251),
    ]) {
      const data = readSpssFile(buildSav({ ...file, extensions: [extension] }));
      expect(data.encodingKnown).toBe(true);
      expect(data.variables[0].label).toBe("Ответ");
      expect([...data.variables[0].valueLabels]).toEqual([["да", "Согласен"]]);
    }
  });

  it("says when it had to guess, and accepts a choice", async () => {
    const bytes = buildSav({ ...file, extensions: [machineInfo(2)] });
    const guess = readSpssFile(bytes);
    expect(guess.encodingKnown).toBe(false);
    expect(guess.encoding).toBe("windows-1252");
    const chosen = readSpssFile(bytes, "windows-1251");
    expect(chosen.variables[0].label).toBe("Ответ");
    expect((await readFirstCases(chosen, 5)).rows).toEqual([["да"]]);
  });

  it("drops half a character at the end of cut text", async () => {
    expect(
      await toCsv({
        variables: [{ name: "T", width: 4 }],
        cases: [["abcé"]],
        extensions: [[20, 1, encoder.encode("UTF-8")]],
      }),
    ).toEqual(["T", "abc"]);
  });
});

describe("codebook", () => {
  it("lists labels, types and missing values", () => {
    const longLabels = (parts: readonly string[]) => {
      const bytes: number[] = [];
      const int = (value: number) => bytes.push(value, 0, 0, 0);
      const text = (value: string) => {
        int(value.length);
        bytes.push(...encoder.encode(value));
      };
      text(parts[0]);
      int(20);
      int(1);
      text(parts[1].padEnd(20));
      text(parts[2]);
      return Uint8Array.from(bytes);
    };
    const longMissing = Uint8Array.from([
      ...[7, 0, 0, 0],
      ...encoder.encode("ANSWER2"),
      1,
      ...[8, 0, 0, 0],
      ...encoder.encode("unknown "),
    ]);
    const data = readSpssFile(
      buildSav({
        ...survey,
        variables: [
          ...survey.variables,
          { name: "ANSWER2", width: 20 },
          {
            name: "LOW",
            missingCount: -2,
            missing: [-Number.MAX_VALUE, 0],
          },
        ],
        cases: [],
        extensions: [
          [21, 1, longLabels(["ANSWER2", "definitely", "Yes"])],
          [22, 1, longMissing],
        ],
      }),
    );
    expect(data.fileLabel).toBe("Survey");
    expect(
      createCodebookCsv(data, ",")
        .replace("\ufeff", "")
        .trimEnd()
        .split("\r\n"),
    ).toEqual([
      "Variable,Label,Type,Value labels,Missing values",
      'SEX,Gender of the person,Number,"1 = Male; 2 = Female; 99 = No answer",99',
      "CITY,,Text (12),,",
      'SCORE,,Number,,"-10 to -1; 0"',
      "ANSWER2,,Text (20),definitely = Yes,unknown",
      "LOW,,Number,,lowest to 0",
    ]);
  });
});

describe("files with problems", () => {
  const bytesOf = (text: string) =>
    Uint8Array.from(text.padEnd(600), (character) => character.charCodeAt(0));

  it.each([
    ["portable file", bytesOf(`${" ".repeat(300)}\r\nSPSS\r\nPORT`)],
    ["output file (.spv)", bytesOf("PK\u0003\u0004 META-INF/MANIFEST.MF")],
    ["ZIP archive", bytesOf("PK\u0003\u0004 word/document.xml")],
    ["(.spo)", bytesOf("\u00d0\u00cf\u0011\u00e0")],
    ["Stata", bytesOf("<stata_dta>")],
    ["SAS", bytesOf(`${" ".repeat(84)}SAS FILE`)],
    ["locked with a password", bytesOf(`${" ".repeat(8)}ENCRYPTEDSAV`)],
    ["mainframe", bytesOf("[\u00c6\u00d3\u00f2")],
    ["not an SPSS data file", bytesOf("id,name")],
    ["not an SPSS data file", new Uint8Array(0)],
    ["damaged or incomplete", buildSav(survey).slice(0, 300)],
    ["damaged or incomplete", buildSav({ variables: [], cases: [] })],
  ])("explains the problem: %s", (text, bytes) => {
    expect(() => readSpssFile(bytes)).toThrow(text);
  });

  it("does not trust sizes written in the file", () => {
    const bytes = buildSav(survey);
    new DataView(bytes.buffer).setInt32(176 + 28 + 4, 0x7fffffff, true);
    expect(() => readSpssFile(bytes)).toThrow("damaged or incomplete");
  });

  it.each([0, 1, 2] as const)(
    "keeps the cases before the damage (compression %i)",
    async (compression) => {
      const cases = Array.from({ length: 50 }, (_, index) => [index + 0.5]);
      const bytes = buildSav({
        variables: [{ name: "A" }],
        cases,
        compression,
      });
      const cut =
        compression === 2 ? bytes : bytes.slice(0, bytes.length - 100);
      if (compression === 2) {
        const file = readSpssFile(cut);
        // Break the second ZLIB block.
        cut.fill(0xff, file.dataStart + 60, file.dataStart + 90);
      }
      const csv = await createDataCsv(readSpssFile(cut), defaults);
      expect(csv.incomplete).toBe(true);
      expect(csv.rowCount).toBeLessThan(50);
      if (compression !== 2) expect(csv.rowCount).toBeGreaterThan(30);
    },
  );
});
