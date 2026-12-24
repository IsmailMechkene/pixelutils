import { DOMParser } from "@xmldom/xmldom";
import * as lib from "pdf-lib";
import { describe, expect, it } from "vitest";

import { fillForm, type TextPictureOptions } from "./fill";
import {
  decodePdfText,
  decodeXml,
  detectKind,
  type FormValue,
  getStem,
  parseFdf,
  parseXfdf,
  toCsv,
} from "./logic";

const { PDFDocument, PDFName } = lib;

/** One byte for each letter, so that tests can write binary files. */
const toBytes = (text: string) =>
  Uint8Array.from(text, (letter) => letter.charCodeAt(0));

function createFdf(fields: string, extra = "") {
  return toBytes(
    `%FDF-1.2\n%\xe2\xe3\xcf\xd3\n1 0 obj\n<</FDF<</Fields[${fields}]${extra}>>>>\nendobj\ntrailer\n<</Root 1 0 R>>\n%%EOF\n`,
  );
}

async function readFields(fields: string, extra?: string) {
  const data = await parseFdf(createFdf(fields, extra));
  return data.fields.map(({ name, values }) => [name, ...values]);
}

describe("parseFdf", () => {
  it("reads nested fields, names and lists", async () => {
    expect(
      await readFields(
        "<</T(person)/Kids[<</T(first)/V(Mia)>><</V/Yes#20Sir/T(ok)>>]>>" +
          "<</T(days)/V[(Mon)(Tue)]>><</T(age)/V 42>><</T(blank)/V()>>",
      ),
    ).toEqual([
      ["person.first", "Mia"],
      ["person.ok", "Yes Sir"],
      ["days", "Mon", "Tue"],
      ["age", "42"],
      ["blank", ""],
    ]);
  });

  it("decodes escapes, octal codes, hex and UTF-16", async () => {
    expect(
      await readFields(
        "<</T(a)/V(\\(1\\) \\101\\7z (in) x\\\ny\\nz)>><</T<62>/V<FEFF0141 00F3>>>" +
          "<</T(c)/V(\xfe\xff\x01\x0d\x00a)>><</T(d)/V(\x80 \xa0\x8d)>>",
      ),
    ).toEqual([
      ["a", "(1) A\u0007z (in) xy\nz"],
      ["b", "Łó"],
      ["c", "č" + "a"],
      ["d", "• €“"],
    ]);
  });

  it("follows references and reads the name of the PDF", async () => {
    const data = await parseFdf(
      toBytes(
        "%FDF-1.2\n1 0 obj<</FDF 2 0 R>>endobj 2 0 obj<</F<</F(old.pdf)/UF(C:\\\\Forms\\\\visa.pdf)>>" +
          "/Fields 3 0 R>>endobj 3 0 obj[4 0 R]endobj\n4 0 obj<</T(note)/V 5 0 R>>endobj\n" +
          "5 0 obj<</Length 99>>stream\r\nline 1\rline 2\nendstream endobj trailer<</Root 1 0 R>>",
      ),
    );
    expect(data.pdfName).toBe("visa.pdf");
    expect(data.fields).toEqual([{ name: "note", values: ["line 1\nline 2"] }]);
  });

  it("reads compressed text", async () => {
    const packed = new Uint8Array(
      await new Response(
        new Blob(["Long answer"])
          .stream()
          .pipeThrough(new CompressionStream("deflate")),
      ).arrayBuffer(),
    );
    const content = Array.from(packed, (byte) => String.fromCharCode(byte));
    const data = await parseFdf(
      toBytes(
        `%FDF-1.2\n2 0 obj<</Filter/FlateDecode/Length ${packed.length}>>stream\n${content.join("")}\nendstream endobj 1 0 obj<</FDF<</Fields[<</T(a)/V 2 0 R>>]>>>>endobj`,
      ),
    );
    expect(data.fields[0].values).toEqual(["Long answer"]);
  });

  it("uses the encoding that the file declares", async () => {
    expect(
      await readFields("<</T(a)/V(\xc5\x81)>>", "/Encoding/utf_8"),
    ).toEqual([["a", "Ł"]]);
  });

  it("reads what is left of a file that was cut off", async () => {
    const whole = createFdf("<</T(a)/V(1)>><</T(b)/V(22222222)>>");
    const text = new TextDecoder("latin1").decode(whole);
    const data = await parseFdf(whole.slice(0, text.indexOf("2222") + 4));
    expect(data.isCutOff).toBe(true);
    expect(data.fields).toHaveLength(2);
  });

  it.each([
    ["unknown", "just some text ) > ] } with 1 0 obj"],
    ["empty", "%FDF-1.2\n1 0 obj<</FDF<</Fields[]>>>>endobj"],
    ["comments", "%FDF-1.2\n1 0 obj<</FDF<</Annots[2 0 R]>>>>endobj"],
    ["encrypted", "%FDF-1.2\n1 0 obj<<>>endobj trailer<</Encrypt 2 0 R>>"],
    ["damaged", `%FDF-1.2\n1 0 obj<</FDF ${"[".repeat(100)}`],
  ])("reports a file that is %s", async (problem, text) => {
    await expect(parseFdf(toBytes(text))).rejects.toMatchObject({ problem });
  });

  it("does not loop over fields that contain themselves", async () => {
    const data = await parseFdf(
      toBytes(
        "%FDF-1.2\n1 0 obj<</FDF<</Fields[2 0 R]>>>>endobj 2 0 obj<</T(a)/V(1)/Kids[2 0 R]>>endobj",
      ),
    );
    expect(data.fields).toHaveLength(1);
  });
});

describe("decodePdfText", () => {
  it("removes language codes", () => {
    const text = "\xfe\xff\x00\x1b\x00e\x00n\x00\x1b\x00H\x00i";
    expect(decodePdfText(toBytes(text))).toBe("Hi");
  });
});

describe("parseXfdf", () => {
  const parse = (text: string) =>
    parseXfdf(
      new DOMParser().parseFromString(text, "text/xml") as unknown as Document,
    );

  it("reads nested fields, lists and formatted text", () => {
    const data = parse(
      `<?xml version="1.0"?><xfdf xmlns="http://ns.adobe.com/xfdf/"><f href="../a/visa%20form.pdf"/><fields>
        <field name="person"><field name="first"><value>Żaneta &amp; co</value></field></field>
        <field name="days"><value>Mon</value><value>Tue</value></field>
        <field name="note"><value-richtext><body xmlns="http://www.w3.org/1999/xhtml"><p>One <b>two</b></p><p>three</p></body></value-richtext></field>
      </fields></xfdf>`,
    );
    expect(data.fields).toEqual([
      { name: "person.first", values: ["Żaneta & co"] },
      { name: "days", values: ["Mon", "Tue"] },
      { name: "note", values: ["One two\nthree"] },
    ]);
    expect(data.pdfName).toBe("visa form.pdf");
  });

  it.each([
    ["unknown", "<html/>"],
    ["adobe-data", '<xdp:xdp xmlns:xdp="http://ns.adobe.com/xdp/"/>'],
    ["empty", "<xfdf><fields/></xfdf>"],
    ["comments", "<xfdf><annots><text/></annots></xfdf>"],
  ])("reports a file that is %s", (problem, text) => {
    expect(() => parse(text)).toThrow(expect.objectContaining({ problem }));
  });

  it("follows the declared encoding", () => {
    const start = '<?xml version="1.0" encoding="ISO-8859-1"?>';
    expect(decodeXml(toBytes(`${start}<a>\xfc</a>`))).toContain("ü");
    expect(decodeXml(toBytes("\xff\xfe<\0a\0"))).toBe("<a");
  });
});

describe("helpers", () => {
  it("recognises files by their content", () => {
    expect(detectKind(toBytes("\n%FDF-1.4"))).toBe("fdf");
    expect(detectKind(toBytes("%PDF-1.7"))).toBe("pdf");
    expect(detectKind(toBytes("\xef\xbb\xbf<?xml"))).toBe("xml");
    expect(detectKind(toBytes("PK\x03\x04"))).toBe("unknown");
  });

  it("writes a table for spreadsheets", () => {
    expect(
      toCsv([
        { name: "a", values: ['say "hi", you'] },
        { name: "b", values: ["1", "2"] },
      ]),
    ).toBe('\uFEFFField,Value\r\na,"say ""hi"", you"\r\nb,1; 2\r\n');
  });

  it("names the output", () => {
    expect(getStem("visa.PDF")).toBe("visa");
    expect(getStem(".fdf")).toBe("form");
  });
});

describe("fillForm", () => {
  // One transparent pixel.
  const picture = toBytes(
    atob(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
    ),
  );

  async function createForm() {
    const document = await PDFDocument.create();
    const page = document.addPage([400, 600]);
    const form = document.getForm();
    const place = (y: number) => ({ x: 20, y, width: 150, height: 20 });
    form.createTextField("person.first").addToPage(page, place(500));
    const short = form.createTextField("code");
    short.setMaxLength(3);
    short.addToPage(page, place(470));
    form.createCheckBox("agree").addToPage(page, place(440));
    const color = form.createRadioGroup("color");
    color.addOptionToPage("red", page, place(410));
    color.addOptionToPage("blue", page, place(380));
    const country = form.createDropdown("country");
    country.addToPage(page, place(350));
    country.acroField.setOptions(
      [
        ["PL", "Poland"],
        ["PT", "Portugal"],
      ].map(([value, display]) => ({
        value: lib.PDFHexString.fromText(value),
        display: lib.PDFHexString.fromText(display),
      })),
    );
    const days = form.createOptionList("days");
    days.setOptions(["Mon", "Tue", "Wed"]);
    days.enableMultiselect();
    days.addToPage(page, { x: 200, y: 400, width: 100, height: 80 });
    return document;
  }

  async function fill(
    data: Record<string, string[]>,
    flatten = false,
    source?: lib.PDFDocument,
  ) {
    const drawnTexts: TextPictureOptions[] = [];
    const fields: FormValue[] = Object.entries(data).map(([name, values]) => ({
      name,
      values,
    }));
    const document = await PDFDocument.load(
      await (source ?? (await createForm())).save(),
    );
    const report = await fillForm(lib, document, fields, {
      flatten,
      drawText: async (options) => {
        drawnTexts.push(options);
        return picture;
      },
    });
    const output = await PDFDocument.load(report.bytes);
    return { report, output, drawnTexts };
  }

  const readValue = (document: lib.PDFDocument, name: string) => {
    const value = document.getForm().getField(name).acroField.V();
    return value instanceof lib.PDFHexString
      ? value.decodeText()
      : value?.toString();
  };

  it("fills every kind of field", async () => {
    const { report, output } = await fill({
      "person.first": ["José"],
      agree: ["Yes"],
      color: ["blue"],
      country: ["PT"],
      days: ["Mon", "Wed"],
    });
    expect(report).toMatchObject({
      filled: 5,
      unmatched: [],
      rejected: [],
      drawn: [],
      pending: [],
      wasSigned: false,
    });
    const form = output.getForm();
    expect(readValue(output, "person.first")).toBe("José");
    expect(form.getCheckBox("agree").isChecked()).toBe(true);
    expect(form.getRadioGroup("color").getSelected()).toBe("blue");
    // The value of the choice is stored, not the text on the page.
    expect(readValue(output, "country")).toBe("PT");
    expect(form.getOptionList("days").getSelected()).toEqual(["Mon", "Wed"]);
  });

  it("accepts other words for a tick and unticks", async () => {
    const { output } = await fill({ agree: ["true"] });
    expect(output.getForm().getCheckBox("agree").isChecked()).toBe(true);
    const off = await fill({ agree: ["Off"] });
    expect(off.output.getForm().getCheckBox("agree").isChecked()).toBe(false);
  });

  it("reports fields that do not fit", async () => {
    const { report, output } = await fill({
      code: ["12345"],
      color: ["green"],
      country: ["Mars"],
      PERSON_X: ["?"],
      "Person.First": ["Ann"],
    });
    expect(report.unmatched).toEqual(["PERSON_X"]);
    expect(report.rejected).toEqual(["code", "color", "country"]);
    expect(report.filled).toBe(1);
    expect(readValue(output, "code")).toBe("123");
    expect(readValue(output, "person.first")).toBe("Ann");
  });

  it("draws letters that the standard fonts lack", async () => {
    const { report, output, drawnTexts } = await fill({
      "person.first": ["Żółć 東京"],
    });
    expect(report.drawn).toEqual(["person.first"]);
    expect(report.pending).toEqual([]);
    expect(drawnTexts[0]).toMatchObject({
      text: "Żółć 東京",
      isMultiline: false,
      alignment: "left",
      color: [0, 0, 0],
    });
    expect(readValue(output, "person.first")).toBe("Żółć 東京");
  });

  it("flattens the answers into the page", async () => {
    const { output } = await fill({ "person.first": ["Mia"] }, true);
    expect(output.catalog.has(PDFName.of("AcroForm"))).toBe(false);
    const { node } = output.getPage(0);
    expect(node.Annots()?.size()).toBe(0);
    const drawings = node
      .Resources()
      ?.lookup(PDFName.of("XObject"), lib.PDFDict);
    expect(drawings?.keys().length).toBeGreaterThan(0);
  });

  it("explains forms that cannot be filled", async () => {
    const empty = await PDFDocument.create();
    empty.addPage();
    await expect(fill({ a: ["1"] }, false, empty)).rejects.toMatchObject({
      problem: "no-form",
    });
    const adobe = await PDFDocument.create();
    adobe.addPage();
    adobe.catalog.set(
      PDFName.of("AcroForm"),
      adobe.context.obj({ Fields: [], XFA: [] }),
    );
    await expect(fill({ a: ["1"] }, false, adobe)).rejects.toMatchObject({
      problem: "adobe-form",
    });
    await expect(fill({ other: ["1"] })).rejects.toMatchObject({
      problem: "no-match",
    });
  });

  it("notices a signature and drops the notes that depend on it", async () => {
    const document = await createForm();
    const { context, catalog } = document;
    const signature = context.register(
      context.obj({
        FT: "Sig",
        T: lib.PDFString.of("sign"),
        V: { Type: "Sig" },
        Rect: [0, 0, 0, 0],
        Subtype: "Widget",
      }),
    );
    catalog.getAcroForm()?.addField(signature);
    catalog.set(PDFName.of("Perms"), context.obj({ UR3: {} }));
    const { report, output } = await fill({ agree: ["Yes"] }, false, document);
    expect(report.wasSigned).toBe(true);
    expect(output.catalog.has(PDFName.of("Perms"))).toBe(false);
  });
});
