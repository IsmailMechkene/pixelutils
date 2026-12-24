import { DOMParser } from "@xmldom/xmldom";
import { describe, expect, it } from "vitest";

import { listZipEntries, readZipEntry } from "@/lib/file-tools/zip-reader";

import {
  documentToText,
  eachParagraph,
  getParagraphText,
  marks,
  type WordPerfectDocument,
} from "./document";
import { createDocx, hasMorePageTexts } from "./docx";
import { createOutputName, openWordPerfect, WordPerfectError } from "./logic";

type Part = string | number | readonly number[];

const u16 = (value: number) => [value & 255, (value >> 8) & 255];
const u32 = (value: number) => [...u16(value & 65535), ...u16(value >>> 16)];
const join = (parts: readonly Part[], space = 0x20) =>
  parts.flatMap((part) =>
    typeof part === "string"
      ? Array.from(part, (character) =>
          character === " " ? space : character.charCodeAt(0),
        )
      : typeof part === "number"
        ? [part]
        : [...part],
  );

function header({
  start,
  type = 10,
  major,
  minor = 1,
  password = 0,
  index = 0,
  size = 0,
}: {
  start: number;
  type?: number;
  major: number;
  minor?: number;
  password?: number;
  index?: number;
  size?: number;
}) {
  return [
    ...[0xff, 0x57, 0x50, 0x43],
    ...u32(start),
    ...[1, type, major, minor],
    ...u16(password),
    ...u16(index),
    ...u32(0),
    ...u32(size),
    ...new Array<number>(8).fill(0),
  ];
}

/** From version 6 on, a space has a code of its own. */
const join6 = (parts: readonly Part[]) => join(parts, 0x80);

/** A WordPerfect 6 document with optional packets of text. */
function version6(parts: readonly Part[], packets: readonly number[][] = []) {
  const text = join6(parts);
  const indexStart = 32;
  let offset = indexStart + 14 * (packets.length + 1);
  const index = [
    ...[2, 0],
    ...u16(packets.length + 1),
    ...new Array<number>(10).fill(0),
  ];
  for (const packet of packets) {
    index.push(0, 8, 0, 0, 0, 0, ...u32(packet.length), ...u32(offset));
    offset += packet.length;
  }
  return Uint8Array.from([
    ...header({ start: offset, major: 2, index: indexStart }),
    ...index,
    ...packets.flat(),
    ...text,
  ]);
}

const textPacket = (...parts: Part[]) => {
  const text = join6(parts);
  return [...u16(1), ...u32(0), ...u32(text.length), ...text];
};

/** A variable-length code of version 6 and later. */
function code6(
  group: number,
  type: number,
  data: readonly number[] = [],
  packetIds: readonly number[] = [],
) {
  const ids = packetIds.length
    ? [packetIds.length, ...packetIds.flatMap(u16)]
    : [];
  const size = 10 + ids.length + data.length;
  return [
    ...[group, type],
    ...u16(size),
    packetIds.length ? 0x80 : 0,
    ...ids,
    ...u16(data.length),
    ...data,
    ...u16(size),
    group,
  ];
}

const version5 = (...parts: Part[]) =>
  Uint8Array.from([...header({ start: 32, major: 0 }), ...join(parts)]);

function code5(group: number, type: number, data: readonly number[] = []) {
  const size = data.length + 4;
  return [group, type, ...u16(size), ...data, ...u16(size), type, group];
}

const paragraphs = (content: WordPerfectDocument) =>
  [...eachParagraph(content.blocks)].map(getParagraphText);

async function readDocx(content: WordPerfectDocument) {
  const blob = new Blob([createDocx(content) as BlobPart]);
  const files = new Map<string, string>();
  for (const entry of await listZipEntries(blob)) {
    const data = await readZipEntry(blob, entry, { maxBytes: 1e7 });
    const xml = new TextDecoder().decode(data);
    new DOMParser({
      onError: (level, message) => {
        throw new Error(`${level}: ${message}`);
      },
    }).parseFromString(xml, "text/xml");
    files.set(entry.name, xml);
  }
  return files;
}

describe("WordPerfect 6 and later", () => {
  it("reads text, line ends, tabs and characters of other scripts", () => {
    const result = openWordPerfect(
      version6([
        ...[
          "Dear",
          0x80,
          "Zo",
          [0xf0, 0x2d, 1, 0xf0],
          0xcf,
          "next",
          0x80,
          "line",
          0xcc,
        ],
        ...[
          code6(0xe0, 0x11),
          [0xf0, 0, 8, 0xf0],
          [0xf0, 1, 10, 0xf0],
          0x84,
          "x",
        ],
      ]),
    );
    expect(result.version).toBe("WordPerfect 6 or later");
    expect(result.damaged).toBe(false);
    expect(paragraphs(result)).toEqual(["Dear Zoë next line", "\tΑа-x"]);
  });

  it("keeps bold, italic, size and alignment", () => {
    const size = code6(0xd4, 0x1b, u16(24 * 50));
    const normal = code6(0xd4, 0x1b, u16(12 * 50));
    const { blocks } = openWordPerfect(
      version6([
        ...[code6(0xd3, 5, [2]), size, "Big title", 0xcc, normal],
        ...[
          code6(0xd3, 5, [0]),
          "Some ",
          [0xf2, 12, 0xf2],
          "bold",
          [0xf3, 12, 0xf3],
        ],
        ...[" and ", [0xf2, 8, 0xf2], "italic", [0xf3, 8, 0xf3], " text here"],
      ]),
    );
    expect(blocks[0]).toMatchObject({ align: "center", heading: 1 });
    expect(blocks[1]).toMatchObject({
      align: "left",
      heading: 0,
      runs: [
        { text: "Some ", marks: 0 },
        { text: "bold", marks: marks.bold },
        { text: " and ", marks: 0 },
        { text: "italic", marks: marks.italic },
        { text: " text here", marks: 0 },
      ],
    });
  });

  it("reads footnotes, headers and text boxes from their packets", () => {
    const result = openWordPerfect(
      version6(
        [
          ...[code6(0xd6, 0, [], [2]), "Text", code6(0xd7, 0, [], [1])],
          ...[
            "1",
            code6(0xd7, 1),
            " goes on",
            code6(0xdf, 0, [], [3]),
            0xcc,
            "End",
          ],
        ],
        [
          textPacket("The note"),
          textPacket("The header"),
          textPacket("In a box"),
        ],
      ),
    );
    expect(paragraphs(result)).toEqual(["Text[1] goes on", "In a box", "End"]);
    expect(documentToText(result)).toBe(
      "[Header] The header\n\nText[1] goes on\nIn a box\nEnd\n\nNotes\n[1] The note",
    );
  });

  it("reads tables with joined cells", () => {
    const cell = (type: number, details: number[] = []) =>
      code6(0xd0, type, [...u16(0), ...details]);
    const { blocks } = openWordPerfect(
      version6([
        ...["Before", 0xcc, code6(0xd4, 0x2a)],
        ...[cell(11, [0x85, 2, 1, 0x85]), "Wide"],
        ...[cell(11), "Left", cell(10), "Right", code6(0xd0, 17), "After"],
      ]),
    );
    expect(blocks.map((block) => block.kind)).toEqual([
      "paragraph",
      "table",
      "paragraph",
    ]);
    const table = blocks[1];
    if (table.kind !== "table") throw new Error("No table");
    expect(table.rows.map((row) => row.length)).toEqual([1, 2]);
  });

  it("leaves out deleted text, but not when the end of it is missing", () => {
    const start = [0xf1, 0, 0, 0, 0xf1];
    const end = [0xf1, 1, 0, 0, 0xf1];
    expect(
      paragraphs(openWordPerfect(version6(["Yes", start, "no", end, "!"]))),
    ).toEqual(["Yes!"]);
    expect(
      paragraphs(openWordPerfect(version6(["Yes", start, " all"]))),
    ).toEqual(["Yes all"]);
  });

  it("goes on after damaged codes and says so", () => {
    const result = openWordPerfect(
      version6(["Start", [0xd4, 0x1b, 0xff, 0xff, 0], " end"]),
    );
    expect(paragraphs(result).join("")).toContain("Start");
    expect(paragraphs(result).join("")).toContain(" end");
    expect(result.damaged).toBe(true);
  });
});

describe("WordPerfect 5", () => {
  it("reads text, formatting and the character sets", () => {
    const result = openWordPerfect(
      version5(
        ...[
          "Caf",
          [0xc0, 41, 1, 0xc0],
          0x0d,
          "is ",
          [0xc3, 12, 0xc3],
          "open",
          [0xc4, 12, 0xc4],
        ],
        ...[
          0x0a,
          [0xc1, 0xc0, 0, 0, 0, 0, 0, 0, 0xc1],
          "Middle",
          0x0a,
          "co",
          0xac,
          0x0d,
          "op",
        ],
      ),
    );
    expect(result.version).toBe("WordPerfect 5.1");
    expect(result.blocks).toMatchObject([
      { runs: [{ text: "Café is " }, { text: "open", marks: marks.bold }] },
      { align: "center" },
      {},
    ]);
  });

  it("reads tables and endnotes", () => {
    const cell = (column: number, span = 1) =>
      code5(0xdc, 0, [0, column, span, 1, ...new Array<number>(8).fill(0)]);
    const result = openWordPerfect(
      version5(
        ...[
          "Text",
          code5(0xd6, 1, [...new Array<number>(7).fill(0), ...join(["Why"])]),
          0x0a,
        ],
        ...[code5(0xd2, 11, new Array<number>(60).fill(0))],
        ...[code5(0xdc, 1), cell(0), "A", cell(1), "B"],
        ...[code5(0xdc, 1), cell(0, 2), "Both", code5(0xdc, 2)],
      ),
    );
    expect(result.notes).toHaveLength(1);
    expect(result.notes[0].kind).toBe("endnote");
    expect(documentToText(result)).toBe(
      "Text[1]\nA\tB\nBoth\n\nNotes\n[1] Why",
    );
  });
});

describe("older and other versions", () => {
  it("reads WordPerfect 4.2 without a header", () => {
    const result = openWordPerfect(
      Uint8Array.from(
        join([
          "A ",
          0x9d,
          "bold",
          0x9c,
          " word and ",
          [0xe1, 0x82, 0xe1],
          "t",
          [0xe1, 0x82, 0xe1],
          0x0a,
          "Two",
        ]),
      ),
    );
    expect(result.version).toBe("WordPerfect 4.2");
    expect(paragraphs(result)).toEqual(["A bold word and été", "Two"]);
  });

  it("reads documents from a Mac, also in a MacBinary file", () => {
    const softReturn = [0xdc, 0, 0, 2, 0, 0xdc];
    const document = [
      ...header({ start: 32, major: 3, type: 44 }),
      ...join(["Hello", softReturn, [0xc3, 0, 1, 0xc3], "Mac", 0x80, "Bye"]),
    ];
    for (const file of [
      document,
      [...new Array<number>(128).fill(0), ...document],
    ]) {
      const result = openWordPerfect(Uint8Array.from(file));
      expect(result.version).toBe("WordPerfect for Mac");
      expect(result.damaged).toBe(false);
      expect(paragraphs(result)).toEqual(["Hello Mac", "Bye"]);
    }
  });

  it("finds the document in an OLE container", () => {
    const document = version6(["Inside ", "x".repeat(5000)]);
    const sectors = Math.ceil(document.length / 512);
    const file = new Uint8Array(512 * (3 + sectors));
    const view = new DataView(file.buffer);
    file.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    view.setUint16(30, 9, true);
    view.setUint16(32, 6, true);
    view.setUint32(48, 1, true);
    view.setUint32(56, 4096, true);
    view.setUint32(60, 0xfffffffe, true);
    view.setUint32(68, 0xfffffffe, true);
    for (let index = 1; index < 109; index += 1) {
      view.setUint32(76 + index * 4, 0xffffffff, true);
    }
    view.setUint32(516, 0xfffffffe, true);
    for (let index = 0; index < sectors; index += 1) {
      view.setUint32(
        512 + (index + 2) * 4,
        index === sectors - 1 ? 0xfffffffe : index + 3,
        true,
      );
    }
    const name = "PerfectOffice_MAIN";
    Array.from(name).forEach((character, index) =>
      view.setUint16(1024 + index * 2, character.charCodeAt(0), true),
    );
    view.setUint16(1024 + 64, name.length * 2 + 2, true);
    file[1024 + 66] = 2;
    view.setUint32(1024 + 116, 2, true);
    view.setUint32(1024 + 120, document.length, true);
    file.set(document, 1536);
    expect(paragraphs(openWordPerfect(file))[0]).toMatch(/^Inside x{5000}$/);
  });
});

describe("files that cannot be opened", () => {
  const start = { start: 32, major: 2 };
  it.each([
    ["empty", [], /empty/],
    ["password", header({ ...start, password: 0x1234 }), /password/],
    ["old password", [0xfe, 0xff, 0x61, 0x61, 1, 2], /password/],
    ["PDF", join(["%PDF-1.4"]), /a PDF/],
    ["ZIP", join(["PK", 3, 4, "abc"]), /ZIP/],
    ["picture", header({ ...start, type: 22, major: 1 }), /picture/],
    ["cut off", header({ start: 5000, major: 2 }), /cut off/],
    [
      "unknown version",
      [...header({ start: 32, major: 9 }), 65, 65],
      /version/,
    ],
    ["no text", [...header(start), 0xcc], /no text/],
    [
      "noise",
      Array.from({ length: 400 }, (_, index) => (index * 37) % 251),
      /not look like/,
    ],
  ])("explains a problem with a file: %s", (_, bytes, message) => {
    const open = () => openWordPerfect(Uint8Array.from(bytes));
    expect(open).toThrow(WordPerfectError);
    expect(open).toThrow(message);
  });

  it("survives files that are cut off or changed anywhere", () => {
    const file = version6(
      [
        "Text",
        code6(0xd7, 0, [], [1]),
        code6(0xd7, 1),
        code6(0xd4, 0x2a),
        code6(0xd0, 11),
        "Cell",
      ],
      [textPacket("Note", code6(0xd7, 0, [], [1]), code6(0xd7, 1))],
    );
    for (let index = 0; index < file.length; index += 1) {
      const changed = file.slice();
      changed[index] ^= 0xff;
      for (const data of [file.slice(0, index), changed]) {
        try {
          openWordPerfect(data);
        } catch (error) {
          expect(error).toBeInstanceOf(WordPerfectError);
        }
      }
    }
  });
});

describe("the Word file", () => {
  it("holds formatting, notes, tables, headers and safe text", async () => {
    const cell = (type: number, details: number[] = []) =>
      code6(0xd0, type, [...u16(0), ...details]);
    const content = openWordPerfect(
      version6(
        [
          ...[
            code6(0xd6, 0, [], [2]),
            code6(0xd6, 2, [], [3]),
            code6(0xd6, 2, [], [1]),
          ],
          ...[
            "a < b & c",
            0x7f,
            code6(0xd7, 0, [], [1]),
            code6(0xd7, 1),
            0xc7,
            "Two",
          ],
          ...[
            code6(0xd4, 0x2a),
            cell(11, [0x85, 1, 2, 0x85]),
            "Tall",
            cell(10),
            "B",
          ],
          ...[cell(11, [0x85, 1, 0x81, 0x85]), cell(10), "C", code6(0xd0, 17)],
        ],
        [
          textPacket("Note"),
          textPacket("Head"),
          textPacket("Page ", code6(0xda, 4), "7", code6(0xda, 5)),
        ],
      ),
    );
    const files = await readDocx(content);
    const document = files.get("word/document.xml") ?? "";
    expect(document).toContain("a &lt; b &amp; c");
    expect(document).toContain('<w:footnoteReference w:id="1"/>');
    expect(document).toContain("<w:pageBreakBefore/>");
    expect(document).toContain('<w:vMerge w:val="restart"/>');
    expect(document).toContain("<w:vMerge/>");
    expect(document.match(/<w:tc>/g)).toHaveLength(4);
    expect(files.get("word/footnotes.xml")).toContain("Note");
    expect(files.get("word/header.xml")).toContain("Head");
    expect(files.get("word/footer.xml")).toContain('w:instr=" PAGE "');
    expect(hasMorePageTexts(content)).toBe(true);
  });

  it("gets a safe name", () => {
    expect(createOutputName("LETTER.WPD", "docx")).toBe("LETTER.docx");
    expect(createOutputName("letter", "txt")).toBe("letter.txt");
    expect(createOutputName("", "txt")).toBe("document.txt");
  });
});
