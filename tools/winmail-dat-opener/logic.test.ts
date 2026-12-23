import { describe, expect, it } from "vitest";

import {
  isRiskyFilename,
  parseWinmail,
  sanitizeFilename,
  WinmailError,
} from "./logic";
import { decompressRtf, rtfToText } from "./rtf";
import { htmlToText } from "./text";

const ascii = (value: string) =>
  Uint8Array.from(value, (character) => character.charCodeAt(0));
const utf16 = (value: string) =>
  Uint8Array.from(
    [...`${value}\0`].flatMap((character) => {
      const code = character.charCodeAt(0);
      return [code & 0xff, code >> 8];
    }),
  );
const uint16 = (value: number) => [value & 0xff, (value >> 8) & 0xff];
const uint32 = (value: number) => [
  ...uint16(value & 0xffff),
  ...uint16(value >>> 16),
];
const bytes = (...parts: Iterable<number>[]) =>
  Uint8Array.from(parts.flatMap((part) => [...part]));

function attribute(level: 1 | 2, id: number, data: Uint8Array) {
  const checksum = data.reduce((total, value) => (total + value) & 0xffff, 0);
  return bytes(
    [level],
    uint32(id),
    uint32(data.length),
    data,
    uint16(checksum),
  );
}

function variableProperty(type: number, id: number, data: Uint8Array) {
  return bytes(
    uint16(type),
    uint16(id),
    uint32(1),
    uint32(data.length),
    data,
    new Uint8Array((4 - (data.length % 4)) % 4),
  );
}

const properties = (...items: Uint8Array[]) =>
  bytes(uint32(items.length), ...items);
const tnef = (...attributes: Uint8Array[]) =>
  bytes(uint32(0x223e9f78), uint16(1), ...attributes);
const attachment = (title: string, data: Uint8Array) =>
  bytes(
    attribute(2, 0x00069002, new Uint8Array(14)),
    attribute(2, 0x00018010, ascii(`${title}\0`)),
    attribute(2, 0x0006800f, data),
  );

describe("parseWinmail", () => {
  it("extracts attachments, subject, and body", () => {
    const result = parseWinmail(
      tnef(
        attribute(1, 0x00018004, ascii("Invoice\0")),
        attribute(1, 0x0002800c, ascii("Hello\r\nthere\0")),
        attachment("a.txt", ascii("one")),
        attachment("b.bin", Uint8Array.of(0, 255, 1)),
      ),
    );

    expect(result).toMatchObject({
      subject: "Invoice",
      text: "Hello\nthere",
      incomplete: false,
    });
    expect(result.attachments.map((item) => item.name)).toEqual([
      "a.txt",
      "b.bin",
    ]);
    expect([...result.attachments[1].data]).toEqual([0, 255, 1]);
  });

  it("prefers the long Unicode name and declared type", () => {
    const [item] = parseWinmail(
      tnef(
        attachment("RESUME~1.PDF", ascii("x")),
        attribute(
          2,
          0x00069005,
          properties(
            variableProperty(0x1f, 0x3707, utf16("Résumé 履歴書.pdf")),
            variableProperty(0x1e, 0x370e, ascii("application/pdf\0")),
          ),
        ),
      ),
    ).attachments;

    expect(item).toMatchObject({
      name: "Résumé 履歴書.pdf",
      mimeType: "application/pdf",
    });
  });

  it("decodes names using the message code page", () => {
    const [item] = parseWinmail(
      tnef(
        attribute(1, 0x00069007, bytes(uint32(1251), uint32(0))),
        bytes(
          attribute(2, 0x00069002, new Uint8Array(14)),
          attribute(2, 0x00018010, Uint8Array.of(0xc4, 0xe0, 0x2e, 0x74, 0)),
          attribute(2, 0x0006800f, ascii("x")),
        ),
      ),
    ).attachments;

    expect(item.name).toBe("Да.t");
  });

  it("unpacks embedded messages and nested winmail.dat files", () => {
    const inner = tnef(attachment("inner.txt", ascii("nested")));
    const messageId = [7, 3, 2, 0, 0, 0, 0, 0, 0xc0, 0, 0, 0, 0, 0, 0, 0x46];
    const result = parseWinmail(
      tnef(
        attachment("winmail.dat", inner),
        attribute(2, 0x00069002, new Uint8Array(14)),
        attribute(
          2,
          0x00069005,
          properties(variableProperty(0x0d, 0x3701, bytes(messageId, inner))),
        ),
      ),
    );

    expect(result.attachments.map((item) => item.name)).toEqual([
      "inner.txt",
      "inner (2).txt",
    ]);
  });

  it("stops unpacking after a fixed nesting depth", () => {
    let data = tnef(attachment("deep.txt", ascii("x")));
    for (let level = 0; level < 12; level += 1) {
      data = tnef(attachment("winmail.dat", data));
    }

    expect(parseWinmail(data).attachments.map((item) => item.name)).toEqual([
      "winmail.dat",
    ]);
  });

  it("keeps readable files from a truncated stream", () => {
    const data = tnef(
      attachment("kept.txt", ascii("safe")),
      attachment("lost.txt", ascii("a longer attachment")),
    );
    const result = parseWinmail(data.slice(0, -8));

    expect(result.incomplete).toBe(true);
    expect(result.attachments.map((item) => item.name)).toEqual(["kept.txt"]);
  });

  it("survives truncation at every byte and hostile property counts", () => {
    const data = tnef(
      attribute(
        1,
        0x00069003,
        properties(variableProperty(0x1f, 0x0037, utf16("Subject"))),
      ),
      attachment("a.txt", ascii("one")),
    );
    for (let length = 6; length < data.length; length += 1) {
      expect(() => parseWinmail(data.slice(0, length))).not.toThrow();
    }
    const hostile = parseWinmail(
      tnef(attribute(1, 0x00069003, bytes(uint32(0xffffffff), uint32(0)))),
    );
    expect(hostile.incomplete).toBe(true);
  });

  it("ignores unrelated bytes after a complete stream", () => {
    const result = parseWinmail(
      bytes(tnef(attachment("a.txt", ascii("one"))), ascii("\r\n--end")),
    );

    expect(result.incomplete).toBe(false);
    expect(result.attachments).toHaveLength(1);
  });

  it("explains empty and unrelated files", () => {
    expect(() => parseWinmail(new Uint8Array())).toThrow(WinmailError);
    expect(() => parseWinmail(ascii("%PDF-1.7 not tnef"))).toThrow(
      /not a winmail\.dat/,
    );
  });

  it("previews an HTML-only message as text", () => {
    const html = "<style>p{}</style><p>Hi &amp; bye</p><script>bad()</script>";
    const result = parseWinmail(
      tnef(
        attribute(
          1,
          0x00069003,
          properties(variableProperty(0x0102, 0x1013, ascii(html))),
        ),
      ),
    );

    expect(result.text).toBe("Hi & bye");
  });
});

describe("filenames", () => {
  it("removes paths, control characters, and direction overrides", () => {
    expect(sanitizeFilename("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFilename("C:\\Temp\\a:b.txt")).toBe("a_b.txt");
    expect(sanitizeFilename("report\u202efdp.exe")).toBe("reportfdp.exe");
    expect(sanitizeFilename("..")).toBe("");
    expect(sanitizeFilename(`${"a".repeat(300)}.pdf`)).toMatch(/^a{176}\.pdf$/);
  });

  it("flags files that can run programs", () => {
    expect(isRiskyFilename("invoice.pdf.EXE")).toBe(true);
    expect(isRiskyFilename("invoice.pdf")).toBe(false);
  });
});

describe("message text", () => {
  it("expands the MS-OXRTFCP reference example", () => {
    const compressed = Uint8Array.from(
      (
        "2d0000002b0000004c5a4675f1c5c7a703000a00726370673132354232" +
        "0af32068656c090020627705b06c647d0a800fa0"
      ).match(/../g) ?? [],
      (value) => Number.parseInt(value, 16),
    );
    const rtf = decompressRtf(compressed);

    expect(new TextDecoder().decode(rtf)).toBe(
      "{\\rtf1\\ansi\\ansicpg1252\\pard hello world}\r\n",
    );
    expect(rtfToText(rtf ?? new Uint8Array())).toBe("hello world");
  });

  it("rejects unknown or oversized RTF", () => {
    expect(decompressRtf(new Uint8Array(16))).toBeUndefined();
    expect(
      decompressRtf(
        bytes(uint32(20), uint32(0x7fffffff), uint32(0x75465a4c), uint32(0)),
      ),
    ).toBeUndefined();
  });

  it("reads RTF escapes and skips non-text groups", () => {
    const rtf =
      "{\\rtf1\\ansicpg1252{\\fonttbl{\\f0 Arial;}}{\\*\\generator X;}Caf\\'e9\\par \\u8364?5 \\{ok\\}}";
    expect(rtfToText(ascii(rtf))).toBe("Café\n€5 {ok}");
  });

  it("decodes HTML entities once", () => {
    expect(htmlToText("a&#8364;<br>&amp;lt;b&#x41;&unknown;")).toBe(
      "a€\n&lt;bA&unknown;",
    );
  });
});
