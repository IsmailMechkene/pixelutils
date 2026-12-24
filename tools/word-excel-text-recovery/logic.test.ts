import { deflateRawSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { createStoredZip } from "@/lib/file-tools/zip";

import { crc32, inflate, type Inflated } from "./inflate";
import {
  createOutputName,
  createRepairedName,
  createSheetFiles,
  recoverDocument,
  RecoveryError,
} from "./logic";
import { formatExcelDate, getDateParts } from "./number-format";
import { createDocx, createText } from "./output";
import { undoTextMode } from "./package";
import type { Block } from "./story";
import { decodeXmlText, getXmlAttribute, scanXml } from "./xml";

const utf8 = (value: string) => new TextEncoder().encode(value);
const text = (value: Uint8Array) => new TextDecoder().decode(value);

/** A deflated ZIP like the ones Office writes. */
function pack(parts: Record<string, string | Uint8Array>) {
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(parts)) {
    const data = typeof content === "string" ? utf8(content) : content;
    const packed = deflateRawSync(data);
    const nameBytes = utf8(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc32(data), 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, packed);
    centrals.push(central, nameBytes);
    offset += 30 + nameBytes.length + packed.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(parts).length, 8);
  end.writeUInt16LE(Object.keys(parts).length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return {
    file: new Uint8Array(Buffer.concat([...locals, directory, end])),
    directoryStart: offset,
  };
}

const positionOf = (file: Uint8Array, name: string) =>
  Buffer.from(file).indexOf(name);

const wordNamespace =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="mc"';
const paragraph = (content: string, properties = "") =>
  `<w:p>${properties && `<w:pPr>${properties}</w:pPr>`}<w:r><w:t xml:space="preserve">${content}</w:t></w:r></w:p>`;
const documentXml = (body: string) =>
  `<?xml version="1.0"?><w:document ${wordNamespace}><w:body>${body}<w:sectPr/></w:body></w:document>`;
const typesXml = (...paths: string[]) =>
  `<Types>${paths.map((path) => `<Override PartName="/${path}" ContentType="x"/>`).join("")}</Types>`;
const relationsXml = (...targets: string[]) =>
  `<Relationships>${targets.map((target, index) => `<Relationship Id="rId${index + 1}" Type="x" Target="${target}"/>`).join("")}</Relationships>`;

const stylesXml = `<w:styles><w:style w:styleId="berschrift1"><w:name w:val="heading 1"/></w:style><w:style w:styleId="Mine"><w:basedOn w:val="berschrift1"/><w:name w:val="Mine"/></w:style></w:styles>`;
const numberingXml = `<w:numbering><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%1.%2)"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="x"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`;
const inList = (id: number, level = 0) =>
  `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${id}"/></w:numPr>`;

const wordParts = (body: string): Record<string, string> => ({
  "[Content_Types].xml": typesXml(
    "word/document.xml",
    "word/styles.xml",
    "word/numbering.xml",
  ),
  "_rels/.rels": relationsXml("word/document.xml"),
  "word/document.xml": documentXml(body),
  "word/_rels/document.xml.rels": relationsXml("styles.xml", "numbering.xml"),
  "word/numbering.xml": numberingXml,
  "word/styles.xml": stylesXml,
});

const longBody = Array.from({ length: 3000 }, (_, index) =>
  paragraph(`Line ${index} ${(index * 7919) % 10007} über`),
).join("");

function run(work: Generator<undefined, Inflated>) {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}

async function getCode(data: Uint8Array<ArrayBuffer>) {
  const error = await recoverDocument(data).catch((cause: unknown) => cause);
  expect(error).toBeInstanceOf(RecoveryError);
  return (error as RecoveryError).code;
}

describe("inflate", () => {
  const samples = {
    empty: "",
    short: "a",
    repeated: "abc".repeat(50_000),
    varied: Array.from({ length: 40_000 }, (_, i) => (i * 7919) % 10007).join(),
  };

  it("unpacks every kind of block", () => {
    for (const sample of Object.values(samples)) {
      for (const level of [0, 1, 9]) {
        const packed = deflateRawSync(sample, { level });
        const result = run(inflate(packed, 10_000_000));
        expect(result.complete).toBe(true);
        expect(result.consumed).toBe(packed.length);
        expect(text(result.data)).toBe(sample);
      }
    }
    const fixed = deflateRawSync("fixed codes", { strategy: 4 });
    expect(text(run(inflate(fixed, 1000)).data)).toBe("fixed codes");
  });

  it("keeps what came before a cut, and never invents text", () => {
    const packed = deflateRawSync(samples.varied);
    for (const share of [0.1, 0.5, 0.9]) {
      const cut = packed.subarray(0, Math.floor(packed.length * share));
      const result = run(inflate(cut, 10_000_000));
      expect(result.complete).toBe(false);
      expect(result.data.length).toBeGreaterThan(
        samples.varied.length * share * 0.8,
      );
      expect(samples.varied.startsWith(text(result.data))).toBe(true);
    }
  });

  it("stops at the size limit and at nonsense", () => {
    const packed = deflateRawSync(samples.repeated);
    const limited = run(inflate(packed, 1000));
    expect(limited.complete).toBe(false);
    expect(limited.data.length).toBeLessThanOrEqual(1000);
    expect(run(inflate(new Uint8Array(50).fill(0xff), 1000)).complete).toBe(
      false,
    );
    expect(run(inflate(new Uint8Array(), 1000)).complete).toBe(false);
  });

  it("calculates the standard checksum", () => {
    expect(crc32(utf8("123456789"))).toBe(0xcbf43926);
  });
});

describe("scanXml", () => {
  it("reads tags, text and entities", () => {
    const tokens = [
      ...scanXml(
        `<?xml?><!-- <x> --><a:b c='1>2' d="&quot;"/>x &amp; &#x41;&#0;<![CDATA[<y>]]></a:b>`,
      ),
    ];
    expect(tokens).toEqual([
      {
        kind: "open",
        name: "b",
        attributes: ` c='1>2' d="&quot;"`,
        empty: true,
      },
      { kind: "text", text: "x & A" },
      { kind: "text", text: "<y>" },
      { kind: "close", name: "b" },
    ]);
  });

  it("goes on after broken tags and stops at the end", () => {
    const kinds = [...scanXml(`<a><b c="<d>text</d><!-- open`)].map(
      ({ kind }) => kind,
    );
    expect(kinds).toEqual([
      "open",
      "broken",
      "open",
      "text",
      "close",
      "broken",
    ]);
  });

  it("finds attributes by their whole name", () => {
    expect(getXmlAttribute(' sheetId="1" r:id="rId7"', "id")).toBe("rId7");
    expect(getXmlAttribute(' r="A1" t = "s"', "t")).toBe("s");
    expect(getXmlAttribute(' other="1"', "r")).toBeUndefined();
    expect(decodeXmlText("&unknown; &lt;")).toBe("&unknown; <");
  });
});

describe("recovering Word files", () => {
  it("reads headings, lists, tables and special characters", async () => {
    const body = [
      paragraph("Intro &amp; more", '<w:pStyle w:val="Mine"/>'),
      paragraph("one", inList(1)),
      paragraph("one a", inList(1, 1)),
      paragraph("two", inList(1)),
      paragraph("dot", inList(2)),
      `<w:p><w:pPr><w:tabs><w:tab w:val="left"/></w:tabs></w:pPr><w:r><w:t>a</w:t><w:tab/><w:t>b</w:t><w:br/><w:t>c</w:t></w:r><w:del><w:r><w:delText>gone</w:delText></w:r></w:del></w:p>`,
      `<w:p><w:r><mc:AlternateContent><mc:Choice><w:txbxContent>${paragraph("box")}</w:txbxContent></mc:Choice><mc:Fallback><w:txbxContent>${paragraph("box")}</w:txbxContent></mc:Fallback></mc:AlternateContent></w:r><w:r><w:t>around</w:t></w:r></w:p>`,
      `<w:tbl><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr>${paragraph("wide")}</w:tc></w:tr><w:tr><w:tc>${paragraph("x")}${paragraph("y")}</w:tc><w:tc><w:tbl><w:tr><w:tc>${paragraph("in")}</w:tc><w:tc>${paragraph("ner")}</w:tc></w:tr></w:tbl><w:p/></w:tc></w:tr></w:tbl>`,
    ].join("");
    const result = await recoverDocument(pack(wordParts(body)).file);
    expect(result).toMatchObject({ kind: "word", undamaged: true, lost: [] });
    expect(result.found).toEqual(["8 paragraphs and 1 table"]);
    expect(result.blocks[0]).toEqual({
      kind: "paragraph",
      text: "Intro & more",
      heading: 1,
    });
    expect(createText(result.blocks)).toBe(
      "Intro & more\n\n1. one\n  1.a) one a\n2. two\n• dot\na\tb\nc\nbox\naround\n\nwide\nx / y\tin | ner\n",
    );
    expect(result.blocks.at(-1)).toMatchObject({
      rows: [[{ text: "wide", span: 2 }], [{ span: 1 }, { span: 1 }]],
    });
  });

  it("adds footnotes, comments and one copy of repeated headers", async () => {
    const { file } = pack({
      ...wordParts(
        `<w:p><w:r><w:t>Text</w:t><w:footnoteReference w:id="7"/></w:r></w:p>`,
      ),
      "word/footnotes.xml": `<w:footnotes><w:footnote w:type="separator" w:id="0"><w:p><w:r><w:t>line</w:t></w:r></w:p></w:footnote><w:footnote w:id="7">${paragraph("The note")}</w:footnote></w:footnotes>`,
      "word/comments.xml": `<w:comments><w:comment w:id="0" w:author="Ann">${paragraph("Check")}</w:comment></w:comments>`,
      "word/header1.xml": `<w:hdr>${paragraph("Secret plan")}</w:hdr>`,
      "word/header2.xml": `<w:hdr>${paragraph("Secret plan")}</w:hdr>`,
    });
    const result = await recoverDocument(file);
    expect(createText(result.blocks)).toBe(
      "Text[1]\n\nFootnotes\n\n[1] The note\n\nComments\n\nAnn: Check\n\nHeaders and footers\n\nSecret plan\n",
    );
    expect(result.found).toEqual([
      "1 paragraph",
      "1 footnote",
      "1 comment",
      "1 header or footer",
    ]);
  });

  it("recovers the start of a file that was cut short", async () => {
    const { file } = pack(wordParts(longBody));
    const result = await recoverDocument(
      file.slice(0, Math.floor(file.length * 0.6)),
    );
    const lines = createText(result.blocks).trim().split("\n");
    expect(lines.length).toBeGreaterThan(1500);
    lines.slice(0, -1).forEach((line, index) => {
      expect(line).toBe(`Line ${index} ${(index * 7919) % 10007} über`);
    });
    expect(result.undamaged).toBe(false);
    expect(result.repaired).toBeUndefined();
    expect(result.lost[0]).toMatch(/^Part of the main text/);
    expect(result.lost[1]).toMatch(/^Some styles/);
  });

  it("stops at overwritten data instead of showing nonsense", async () => {
    const { file } = pack(wordParts(longBody));
    file.fill(0, file.length / 2, file.length / 2 + 512);
    const result = await recoverDocument(file);
    const lines = createText(result.blocks).trim().split("\n");
    expect(lines.length).toBeGreaterThan(1000);
    lines.slice(0, -2).forEach((line, index) => {
      expect(line).toBe(`Line ${index} ${(index * 7919) % 10007} über`);
    });
    expect(result.lost[0]).toMatch(/^Part of the main text/);
  });

  it("rebuilds the whole file when only the directory is gone", async () => {
    const parts = wordParts(longBody);
    const { file, directoryStart } = pack(parts);
    const result = await recoverDocument(file.slice(0, directoryStart + 20));
    expect(result.lost).toEqual([]);
    const again = await recoverDocument(result.repaired!);
    expect(again.undamaged).toBe(true);
    expect(again.blocks).toEqual(result.blocks);
  });

  it("offers no repaired file when a part that is needed is gone", async () => {
    const { file } = pack(wordParts(paragraph("Text")));
    const result = await recoverDocument(
      file.slice(0, positionOf(file, "word/styles.xml") - 30),
    );
    expect(result.repaired).toBeUndefined();
    expect(result.lost).toEqual([expect.stringMatching(/^Some styles/)]);
  });

  it("undoes a transfer in text mode", async () => {
    const { file } = pack(wordParts(longBody));
    const changed = Uint8Array.from(
      [...file].flatMap((value) => (value === 10 ? [13, 10] : [value])),
    );
    expect(undoTextMode(changed)).toEqual(file);
    expect(undoTextMode(file)).toBeUndefined();
    const result = await recoverDocument(changed);
    expect(result.lost).toEqual([]);
    expect(result.undamaged).toBe(false);
    expect(result.repaired).toBeDefined();
  });

  it("saves only pictures that are unchanged", async () => {
    const picture = Uint8Array.from({ length: 4000 }, (_, i) => (i * i) % 251);
    const { file } = pack({
      ...wordParts(paragraph("Text")),
      "word/media/image1.png": picture,
      "word/media/image2.jpeg": picture,
    });
    file.fill(7, positionOf(file, "word/media/image2.jpeg") + 60, undefined);
    const result = await recoverDocument(file);
    expect(result.images.map(({ name }) => name)).toEqual(["image1.png"]);
    expect(result.images[0].data).toEqual(picture);
    expect(result.lost).toContain("1 picture, which is damaged or missing.");
  });

  it("ignores documents stored inside the document", async () => {
    const inner = createStoredZip([
      { name: "word/document.xml", data: utf8(documentXml(paragraph("no"))) },
    ]);
    const outer = createStoredZip([
      { name: "word/embeddings/a.docx", data: inner },
      { name: "word/document.xml", data: utf8(documentXml(paragraph("yes"))) },
    ]);
    const result = await recoverDocument(outer.slice(0, outer.length - 30));
    expect(createText(result.blocks)).toBe("yes\n");
  });
});

const cell = (reference: string, value: string, attributes = "") =>
  `<c r="${reference}" ${attributes}><v>${value}</v></c>`;

const excelParts: Record<string, string> = {
  "[Content_Types].xml": typesXml(
    "xl/workbook.xml",
    "xl/worksheets/sheet1.xml",
    "xl/worksheets/sheet2.xml",
    "xl/styles.xml",
    "xl/sharedStrings.xml",
  ),
  "_rels/.rels": relationsXml("xl/workbook.xml"),
  "xl/workbook.xml": `<workbook><sheets><sheet name="Größe &amp; Kosten" sheetId="1" r:id="rId2"/><sheet name="Two" sheetId="2" r:id="rId1"/></sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": relationsXml(
    "worksheets/sheet2.xml",
    "/xl/worksheets/sheet1.xml",
  ),
  "xl/worksheets/sheet1.xml": `<worksheet><sheetData><row r="1">${cell("A1", "0", 't="s"')}${cell("C1", "1", 't="s"')}</row><row r="3">${cell("A3", "0.30000000000000004")}${cell("B3", "45292", 's="1"')}${cell("C3", "1", 't="b"')}${cell("D3", "#N/A", 't="e"')}<c r="E3" t="inlineStr"><is><t>in, line</t></is></c><c r="F3"><f>A3*2</f></c>${cell("G3", "a_x000D_b", 't="str"')}</row></sheetData></worksheet>`,
  "xl/worksheets/sheet2.xml": `<worksheet><sheetData><row><c><v>1</v></c><c/><c><v>2</v></c></row></sheetData></worksheet>`,
  "xl/styles.xml": `<styleSheet><numFmts><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>`,
  "xl/sharedStrings.xml": `<sst><si><t>Name</t></si><si><r><t>rich </t></r><r><t>text</t></r><rPh><t>x</t></rPh></si></sst>`,
};
const readCsv = (data: Uint8Array) =>
  new TextDecoder("utf-8", { ignoreBOM: true }).decode(data);

describe("recovering Excel files", () => {
  it("writes every kind of cell in its own column", async () => {
    const result = await recoverDocument(pack(excelParts).file);
    expect(result).toMatchObject({ kind: "excel", undamaged: true });
    expect(result.found).toEqual(["2 sheets with 4 rows and 11 filled cells"]);
    expect(result.sheets.map(({ name }) => name)).toEqual([
      "Größe & Kosten",
      "Two",
    ]);
    expect(readCsv(result.sheets[0].csv)).toBe(
      '\ufeffName,,rich text\r\n\r\n0.3,2024-01-01,TRUE,#N/A,"in, line",=A3*2,ab\r\n',
    );
    expect(readCsv(result.sheets[1].csv)).toBe("\ufeff1,,2\r\n");
    expect(
      createSheetFiles("Budget.xlsx", result).map(({ name }) => name),
    ).toEqual(["Budget - Größe & Kosten.csv", "Budget - Two.csv"]);
  });

  it("says which texts cannot come back without the list of texts", async () => {
    const { file } = pack(excelParts);
    const result = await recoverDocument(
      file.slice(0, positionOf(file, "xl/sharedStrings.xml") - 30),
    );
    expect(readCsv(result.sheets[0].csv)).toContain(
      "[lost text],,[lost text]\r\n",
    );
    expect(result.lost).toEqual([
      expect.stringContaining("The text of 2 cells"),
    ]);
  });

  it("leaves out a last cell that may hold half a number", async () => {
    const { "xl/worksheets/sheet1.xml": sheet, ...rest } = excelParts;
    const broken = sheet.slice(0, sheet.indexOf('</v></c><c r="C3"') - 2);
    const result = await recoverDocument(
      pack({ ...rest, "xl/worksheets/sheet1.xml": broken }).file,
    );
    expect(readCsv(result.sheets[0].csv)).toBe(
      "\ufeffName,,rich text\r\n\r\n0.3\r\n",
    );
    expect(result.lost[0]).toContain("after row 3");
  });

  it("reads date formats and dates", () => {
    expect(getDateParts("dd/mm/yyyy")).toBe("date");
    expect(getDateParts('[$-409]d "m" yy h:mm AM/PM')).toBe("both");
    expect(getDateParts("mm:ss")).toBe("time");
    expect(getDateParts("[h]:mm:ss")).toBe("elapsed");
    for (const plain of ["General", "0.00", "0.00E+00", '0 "days"', "[Red]0"]) {
      expect(getDateParts(plain)).toBeUndefined();
    }
    expect(formatExcelDate(1, "date", false)).toBe("1900-01-01");
    expect(formatExcelDate(60, "date", false)).toBe("1900-02-29");
    expect(formatExcelDate(61, "date", false)).toBe("1900-03-01");
    expect(formatExcelDate(0, "date", true)).toBe("1904-01-01");
    expect(formatExcelDate(45292.75, "both", false)).toBe(
      "2024-01-01 18:00:00",
    );
    expect(formatExcelDate(1.5, "elapsed", false)).toBe("36:00:00");
    expect(formatExcelDate(-1, "date", false)).toBeUndefined();
  });
});

describe("recovering PowerPoint files", () => {
  const box = (type: string, content: string) =>
    `<p:sp><p:nvSpPr><p:nvPr><p:ph type="${type}"/></p:nvPr></p:nvSpPr><p:txBody>${content}</p:txBody></p:sp>`;
  const line = (content: string, level = 0) =>
    `<a:p><a:pPr lvl="${level}"/><a:r><a:t>${content}</a:t></a:r></a:p>`;
  const slide = (title: string) =>
    `<p:sld>${box("title", line(title))}${box("body", line("Point") + line("Detail", 1))}${box("sldNum", line("9"))}</p:sld>`;
  const parts = {
    "ppt/presentation.xml": `<p:presentation><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId1"/></p:sldIdLst></p:presentation>`,
    "ppt/_rels/presentation.xml.rels": relationsXml(
      "slides/slide1.xml",
      "slides/slide2.xml",
    ),
    "ppt/slides/slide1.xml": slide("Second"),
    "ppt/slides/slide2.xml": slide("First"),
    "ppt/slides/_rels/slide2.xml.rels": relationsXml(
      "../notesSlides/notesSlide1.xml",
    ),
    "ppt/notesSlides/notesSlide1.xml": `<p:notes>${box("body", line("Say hi"))}</p:notes>`,
  };

  it("reads slides in their order, with notes", async () => {
    const result = await recoverDocument(pack(parts).file);
    expect(result.found).toEqual(["2 slides", "speaker notes for 1 slide"]);
    expect(createText(result.blocks)).toBe(
      "Slide 1\n\nFirst\n\nPoint\n  • Detail\n\nSpeaker notes\n\nSay hi\n\nSlide 2\n\nSecond\n\nPoint\n  • Detail\n",
    );
  });

  it("names slides that are gone", async () => {
    const { file } = pack(parts);
    const result = await recoverDocument(
      file.slice(0, positionOf(file, "ppt/slides/slide2.xml") - 30),
    );
    expect(result.lost).toEqual(["Slide 1. This part of the file is missing."]);
    expect(createText(result.blocks)).toContain("Second");
  });
});

describe("files that cannot be recovered", () => {
  it("explains each of them", async () => {
    expect(await getCode(new Uint8Array())).toBe("empty");
    expect(await getCode(new Uint8Array(5000))).toBe("zeros");
    expect(await getCode(utf8("%PDF-1.4\n%x"))).toBe("other-file");
    expect(
      await getCode(createStoredZip([{ name: "a", data: utf8("x") }])),
    ).toBe("other-zip");
    expect(
      await getCode(
        createStoredZip([{ name: "content.xml", data: utf8("x") }]),
      ),
    ).toBe("open-document");
    expect(
      await getCode(
        createStoredZip([{ name: "xl/workbook.bin", data: utf8("x") }]),
      ),
    ).toBe("binary-excel");
    expect(await getCode(pack(wordParts("")).file)).toBe("no-text");
    expect(await getCode(pack(wordParts(longBody)).file.slice(0, 200))).toBe(
      "nothing-left",
    );
  });

  it("recognises old and protected Office files", async () => {
    const compound = (name: string) => {
      const data = new Uint8Array(512 * 4);
      const view = new DataView(data.buffer);
      data.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
      view.setUint16(30, 9, true);
      view.setUint32(48, 1, true);
      view.setUint32(76, 0, true);
      view.setUint32(512 + 4, 0xfffffffe, true);
      [...name].forEach((character, index) =>
        view.setUint16(1024 + index * 2, character.charCodeAt(0), true),
      );
      view.setUint16(1024 + 64, (name.length + 1) * 2, true);
      view.setUint8(1024 + 66, 2);
      return data;
    };
    expect(await getCode(compound("EncryptedPackage"))).toBe("password");
    expect(await getCode(compound("WordDocument"))).toBe("old-word");
    expect(await getCode(compound("Workbook"))).toBe("old-excel");
    expect(await getCode(compound("PowerPoint Document"))).toBe(
      "old-powerpoint",
    );
  });
});

describe("the new Word file", () => {
  const blocks: readonly Block[] = [
    { kind: "paragraph", text: "Title <1>", heading: 1 },
    { kind: "paragraph", text: "a\u0000\ud800\tb\nc", marker: "•", level: 1 },
    {
      kind: "table",
      rows: [[{ text: "wide", span: 2 }], [{ text: "x\ny", span: 1 }]],
    },
  ];

  it("opens again with the same content", async () => {
    const docx = createDocx(blocks);
    const result = await recoverDocument(docx);
    expect(result.undamaged).toBe(true);
    expect(createText(result.blocks)).toBe(
      "Title <1>\n\n•\ta\tb\nc\n\nwide\nx / y\n",
    );
  });

  it("follows the rules that Word insists on", () => {
    const xml = text(createDocx(blocks));
    expect(xml).toContain("Title &lt;1&gt;");
    expect(xml).toContain(">a</w:t><w:tab/>");
    // A cell needs a paragraph, a row needs all columns, and the document
    // may not end with a table.
    expect(xml).toContain("</w:tbl><w:p/><w:sectPr>");
    expect(xml).not.toContain("</w:tcPr></w:tc>");
    expect(xml.match(/<w:gridCol /g)).toHaveLength(2);
    const wide = createDocx([
      {
        kind: "table",
        rows: [Array.from({ length: 80 }, () => ({ text: "x", span: 1 }))],
      },
    ]);
    expect(text(wide)).not.toContain("<w:tbl>");
    expect(text(createDocx([]))).toContain("<w:body><w:p/><w:sectPr>");
  });

  it("gets a clear name", () => {
    expect(createOutputName("a/Report v1.2.docx", "txt")).toBe(
      "Report v1.2 recovered.txt",
    );
    expect(createOutputName("", "docx")).toBe("document recovered.docx");
    expect(createRepairedName("Plan.DOCM", "word")).toBe("Plan repaired.docm");
    expect(createRepairedName("Plan.docx", "excel")).toBe("Plan repaired.xlsx");
  });
});
