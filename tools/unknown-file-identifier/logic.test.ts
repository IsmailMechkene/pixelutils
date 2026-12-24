import { describe, expect, it } from "vitest";

import { findTool } from "@/lib/catalog/registry";
import { createStoredZip } from "@/lib/file-tools/zip";

import {
  getCorrectName,
  getMisleadingExtension,
  hasMatchingName,
  identifyFile,
  readText,
  UnknownFileError,
} from "./logic";
import { nextTools } from "./types";

const latin1 = (value: string) =>
  Uint8Array.from(value, (character) => character.charCodeAt(0));
const utf8 = (value: string) => new Uint8Array(new TextEncoder().encode(value));
const zip = (files: Record<string, string>) =>
  createStoredZip(
    Object.entries(files).map(([name, content]) => ({
      name,
      data: utf8(content),
    })),
  );
const extensionOf = (data: Uint8Array<ArrayBuffer>) =>
  identifyFile(data).kind?.extensions[0];

/** Moves the place of the directory into the records for large archives. */
function asZip64(archive: Uint8Array) {
  const end = archive.length - 22;
  const data = new Uint8Array(archive.length + 76);
  const view = new DataView(data.buffer);
  data.set(archive.subarray(0, end));
  view.setUint32(end, 0x06064b50, true);
  view.setUint32(
    end + 48,
    new DataView(archive.buffer).getUint32(end + 16, true),
    true,
  );
  view.setUint32(end + 56, 0x07064b50, true);
  view.setUint32(end + 64, end, true);
  view.setUint32(end + 76, 0x06054b50, true);
  data.fill(0xff, end + 80, end + 96);
  return data;
}

/** One directory sector after the header, with a table that ends the chain. */
function compoundFile(names: readonly string[], rootClass: number[] = []) {
  const data = new Uint8Array(512 * 4);
  const view = new DataView(data.buffer);
  data.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  view.setUint16(30, 9, true);
  view.setUint32(48, 1, true);
  view.setUint32(76, 0, true);
  // Sector 0 is the allocation table; sector 1 continues in sector 2.
  view.setUint32(512 + 4, 2, true);
  view.setUint32(512 + 8, 0xfffffffe, true);
  ["Root Entry", ...names].forEach((name, index) => {
    const offset = 1024 + index * 128;
    [...name].forEach((character, position) =>
      view.setUint16(offset + position * 2, character.charCodeAt(0), true),
    );
    view.setUint16(offset + 64, (name.length + 1) * 2, true);
    data[offset + 66] = index ? 2 : 5;
    if (!index) data.set(rootClass, offset + 80);
  });
  return data;
}

describe("binary files", () => {
  it.each([
    ["\x89PNG\r\n\x1a\n\0\0\0\rIHDR", "png"],
    ["\xff\xd8\xff\xe0\0\x10JFIF", "jpg"],
    ["%PDF-1.7\n%\xe2\xe3\xcf\xd3", "pdf"],
    ["\r\n\r\n%PDF-1.4\n", "pdf"],
    ["\0\0\0\x18ftypheic\0\0\0\0", "heic"],
    ["\0\0\0\x18ftypisom\0\0\0\0", "mp4"],
    ["\0\0\0\x14ftypqt  \0\0\0\0", "mov"],
    ["\0\0\0\x18ftypM4A \0\0\0\0", "m4a"],
    ["\0\0\0\x10ftypqt  \0\0\0\0\0\0\0\x18moov....hdlr....soun", "qta"],
    ["\0\0\0\x10ftypqt  \0\0\0\0\0\0\0\x20moov....hdlr....soun....vide", "mov"],
    ["DHAV\xfd\0\0\0", "dav"],
    ["\0\x01\0\0Standard ACE DB\0", "accdb"],
    ["$FL2@(#) IBM SPSS STATISTICS\x02\0\0\0", "sav"],
    ["\xffWPC\x10\0\0\0\x01\x0a\x02\x01", "wpd"],
    ["II\xbc\x01\x20\0\0\0", "jxr"],
    ["#PES0060\x10\0\0\0", "pes"],
    ["LA:rose            \rST:   6335\r\x1a\0\0", "dst"],
    ["%FDF-1.2\n%\xe2\xe3\xcf\xd3\n1 0 obj", "fdf"],
    ["RIFF\x24\0\0\0WAVEfmt ", "wav"],
    ["RIFF\x24\0\0\0WEBPVP8 ", "webp"],
    ["\x1aE\xdf\xa3\x01\0\0\0B\x82\x88matroska", "mkv"],
    ["\x1aE\xdf\xa3\x01\0\0\0B\x82\x84webm", "webm"],
    ["BM\x36\0\0\0\0\0\0\0\x36\0\0\0", "bmp"],
    ['x\x9f>"\x01\0\x01\x06\x90\x08\0', "dat"],
    ["ID3\x03\0\0\0\0\0\0", "mp3"],
    ["#!AMR\n\x3c\0", "amr"],
    ["0\x82\x10\0\x06\x09*\x86H\x86\xf7\x0d\x01\x07\x02", "p7m"],
  ])("names %j", (content, extension) => {
    expect(extensionOf(latin1(content))).toBe(extension);
  });

  it("sends people to the tool that opens the file", () => {
    const toolFor = (data: Uint8Array<ArrayBuffer>) =>
      identifyFile(data).kind?.toolSlug;
    const message = "Local/com.microsoft.__Messages/Inbox/message_00001.xml";
    const mailbox = zip({ [message]: "<emails/>" });
    expect(toolFor(mailbox)).toBe("olm-opener");
    expect(toolFor(asZip64(mailbox))).toBe("olm-opener");
    expect(toolFor(zip({ "FixedDocSeq.fdseq": "<a/>" }))).toBe("xps-to-pdf");
    const record = '<ClinicalDocument xmlns="urn:hl7-org:v3">';
    expect(toolFor(utf8(`<?xml version="1.0"?>\n${record}`))).toBe(
      "medical-record-viewer",
    );
    expect(toolFor(utf8(record))).toBe("medical-record-viewer");
    expect(toolFor(utf8('<?xml version="1.0"?><order/>'))).toBe(
      "xml-formatter-validator",
    );
    // A WordPerfect picture has the same start as a document.
    expect(toolFor(latin1("\xffWPC\x10\0\0\0\x01\x16\x01\0"))).toBe(undefined);
  });

  it("names the outer format of a file that holds a PDF", () => {
    const signed = "0\x82\x10\0\x06\x09*\x86H\x86\xf7\x0d\x01\x07\x02";
    expect(extensionOf(latin1(`${signed}\0\0%PDF-1.7\n`))).toBe("p7m");
    expect(extensionOf(zip({ "a.pdf": "%PDF-1.7\n" }))).toBe("zip");
    expect(extensionOf(latin1("\x01\0junk%PDF-1.7\n"))).toBe("pdf");
  });

  it("does not mistake other data for a known format", () => {
    expect(
      identifyFile(latin1("\x01\x02\x03\x04random\0")).kind,
    ).toBeUndefined();
    expect(extensionOf(latin1("BM is how this note starts"))).toBe("txt");
    expect(extensionOf(latin1("GIF87 was a file format"))).toBe("txt");
    expect(extensionOf(latin1("MZ"))).toBe("txt");
  });

  it("recognises programs and disc images as dangerous", () => {
    const program = new Uint8Array(256);
    program.set([0x4d, 0x5a]);
    program[60] = 128;
    program.set([0x50, 0x45, 0, 0], 128);
    const disc = new Uint8Array(40_000);
    disc.set(latin1("CD001"), 32_769);

    expect(identifyFile(program).kind).toMatchObject({
      label: "a Windows program",
      risk: "program",
    });
    expect(identifyFile(disc).kind?.risk).toBe("program");
    expect(
      identifyFile(latin1("\x4c\0\0\0\x01\x14\x02\0\0\0")).kind,
    ).toMatchObject({ label: "a Windows shortcut", risk: "program" });
  });

  it("explains empty and blank files", () => {
    expect(() => identifyFile(new Uint8Array())).toThrow(UnknownFileError);
    expect(() => identifyFile(new Uint8Array(32))).toThrow(/only zeros/);
  });
});

describe("containers", () => {
  it.each([
    [{ "[Content_Types].xml": "x", "word/document.xml": "x" }, "docx"],
    [{ "[Content_Types].xml": "x", "xl/workbook.xml": "x" }, "xlsx"],
    [{ "[Content_Types].xml": "x", "ppt/presentation.xml": "x" }, "pptx"],
    [{ mimetype: "application/epub+zip", "a.xhtml": "x" }, "epub"],
    [
      { mimetype: "application/vnd.oasis.opendocument.spreadsheet", a: "x" },
      "ods",
    ],
    [{ "preview.jpg": "x", "Index/Document.iwa": "x" }, "pages"],
    [{ "Index/Document.iwa": "x", "Index/Slide-1.iwa": "x" }, "key"],
    [{ "pass.json": "x", "icon.png": "x" }, "pkpass"],
    [{ "photos/one.jpg": "x" }, "zip"],
  ])("names ZIP content %j", (files, extension) => {
    expect(extensionOf(zip(files as Record<string, string>))).toBe(extension);
  });

  it("warns about macros and apps", () => {
    expect(
      identifyFile(zip({ "word/a.xml": "x", "word/vbaProject.bin": "x" })).kind,
    ).toMatchObject({ extensions: ["docm"], risk: "code" });
    expect(identifyFile(zip({ "AndroidManifest.xml": "x" })).kind?.risk).toBe(
      "program",
    );
  });

  it("uses the first name when a ZIP is cut short", () => {
    const data = zip({ "word/document.xml": "x".repeat(200) });

    expect(extensionOf(data.slice(0, 100))).toBe("docx");
  });

  it.each([
    [["WordDocument", "1Table"], "doc"],
    [["Workbook"], "xls"],
    [["PowerPoint Document"], "ppt"],
    [["__properties_version1.0"], "msg"],
    [["Quill"], "pub"],
    // The fifth entry lies in the next directory sector.
    [["a", "b", "c", "WordDocument"], "doc"],
  ])("names older Office files with %j", (names, extension) => {
    expect(extensionOf(compoundFile(names))).toBe(extension);
  });

  it("recognises installers and unknown compound files", () => {
    const installer = compoundFile(["x"], [0x84, 0x10, 0x0c]);

    expect(identifyFile(installer).kind).toMatchObject({
      extensions: ["msi"],
      risk: "program",
    });
    expect(identifyFile(compoundFile(["x"])).kind?.extensions).toEqual([]);
  });
});

describe("text files", () => {
  it.each([
    ["BEGIN:VCALENDAR\r\nVERSION:2.0", "ics"],
    ["BEGIN:VCARD\r\nFN:Ada", "vcf"],
    ["<!DOCTYPE html><html><body>Hi</body></html>", "html"],
    ["<html><head></head></html>", "html"],
    ['<?xml version="1.0"?>\n<svg xmlns="a"></svg>', "svg"],
    ['<?xml version="1.0"?><Invoice/>', "xml"],
    ['{"a": [1, 2]}', "json"],
    ["{not json}", "txt"],
    ["name;city\nAda;London\nAlan;Wilmslow", "csv"],
    ["Dear all,\nsee you, soon.", "txt"],
    ["{\\rtf1\\ansi Hello}", "rtf"],
    [
      "Received: from a\r\nFrom: a@example.com\r\nSubject: Hi\r\n\r\nHello",
      "eml",
    ],
    ["-----BEGIN PGP MESSAGE-----\n\nabc", "asc"],
  ])("names %j", (content, extension) => {
    expect(extensionOf(utf8(content))).toBe(extension);
  });

  it("reads Unicode and older Western text", () => {
    expect(readText(utf8("Grüße 👋"))).toBe("Grüße 👋");
    expect(readText(latin1("\xff\xfeH\0i\0"))).toBe("Hi");
    expect(readText(latin1("caf\xe9 au lait"))).toBe("café au lait");
    expect(readText(latin1("a\0b"))).toBeUndefined();
  });

  it("unpacks attachments that are still Base64 text", () => {
    const pdf = `%PDF-1.7\n${"x".repeat(60)}`;
    const encoded = btoa(pdf).replace(/(.{40})/g, "$1\r\n");
    const result = identifyFile(utf8(encoded));

    expect(result.decoded).toBe(true);
    expect(result.kind?.extensions).toEqual(["pdf"]);
    expect(new TextDecoder().decode(result.data)).toBe(pdf);
    expect(identifyFile(utf8("word".repeat(20))).decoded).toBe(false);
  });

  it("saves scripts as harmless text", () => {
    expect(
      identifyFile(utf8("@echo off\r\ndel everything")).kind,
    ).toMatchObject({ extensions: ["txt"], risk: "code" });
  });
});

describe("names", () => {
  const jpg = identifyFile(latin1("\xff\xd8\xff\xe0\0")).kind!;

  it("adds the right ending and keeps a correct one", () => {
    expect(getCorrectName("ATT00001.bin", jpg)).toBe("ATT00001.jpg");
    expect(getCorrectName("ATT00001", jpg)).toBe("ATT00001.jpg");
    expect(getCorrectName("Holiday.JPEG", jpg)).toBe("Holiday.JPEG");
    expect(getCorrectName("../a\u202egpj.exe", jpg)).toBe("agpj.jpg");
    expect(getCorrectName("", jpg)).toBe("attachment.jpg");
  });

  it("notices a name that promises something else", () => {
    expect(getMisleadingExtension("photo.pdf", jpg)).toBe("pdf");
    expect(getMisleadingExtension("photo.jpeg", jpg)).toBeUndefined();
    expect(getMisleadingExtension("ATT00001.bin", jpg)).toBeUndefined();
    expect(hasMatchingName("photo.pdf", jpg)).toBe(false);
  });
});

it("only links to tools that exist", () => {
  for (const slug of Object.keys(nextTools)) {
    expect(findTool(slug)).toBeDefined();
  }
});
