import type { PDFRef } from "pdf-lib";

import { sanitizeFilename } from "@/lib/file-tools/attachments";

import { FontError, isFont, unscrambleFont, XpsFont } from "./font";
import {
  embedImage,
  getImageKind,
  type EmbeddedImage,
  type PdfLib,
} from "./images";
import { getChildren } from "./markup";
import {
  decodeXml,
  findStartPart,
  resolvePart,
  XpsError,
  XpsPackage,
} from "./package";
import { parseNumber } from "./values";
import { getFontKey, XpsWriter, type UsedFont } from "./writer";

export { XpsError } from "./package";

export const maxXpsBytes = 300 * 1024 * 1024;
export const xpsAccept = ".xps,.oxps";
const maxPages = 5000;
/** The largest page that PDF readers are sure to accept, in 1/96 inch. */
const maxPageSide = 19_200;

export interface ConvertOptions {
  readonly lib: PdfLib;
  readonly parseXml: (text: string) => Document;
  /** Turns a JPEG XR picture into a PNG, where the browser can. */
  readonly decodeHdPhoto?: (
    bytes: Uint8Array<ArrayBuffer>,
  ) => Promise<Uint8Array | undefined>;
  readonly onProgress?: (page: number, pageCount: number) => void;
  /** Gives the page time to respond. Returns false to stop. */
  readonly pause?: () => Promise<boolean>;
}

export interface ConvertedXps {
  readonly bytes: Uint8Array;
  readonly pageCount: number;
  readonly warnings: readonly string[];
}

function toHex(text: string) {
  let output = "";
  for (let index = 0; index < text.length; index += 1) {
    output += text.charCodeAt(index).toString(16).padStart(4, "0");
  }
  return output;
}

/** Lets PDF readers search and copy the text. */
export function createToUnicode(entries: ReadonlyMap<number, string>): string {
  const lines = [...entries]
    .filter(([, text]) => text)
    .sort(([first], [second]) => first - second)
    .map(
      ([code, text]) =>
        `<${code.toString(16).padStart(4, "0")}> <${toHex(text.slice(0, 64))}>`,
    );
  const blocks: string[] = [];
  for (let index = 0; index < lines.length; index += 100) {
    const block = lines.slice(index, index + 100);
    blocks.push(`${block.length} beginbfchar\n${block.join("\n")}\nendbfchar`);
  }
  return `/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <ffff>
endcodespacerange
${blocks.join("\n")}
endcmap
CMapName currentdict /CMap defineresource pop
end
end`;
}

/** Reads the parts of the package and turns them into one PDF. */
class Converter {
  private readonly images = new Map<string, EmbeddedImage | undefined>();
  private readonly fonts = new Map<string, UsedFont | undefined>();
  private readonly dictionaries = new Map<string, Element | undefined>();

  constructor(
    private readonly source: XpsPackage,
    private readonly options: ConvertOptions,
  ) {}

  private async readXml(part: string): Promise<Element | undefined> {
    const bytes = await this.source.read(part);
    if (!bytes) return undefined;
    try {
      const document = this.options.parseXml(decodeXml(bytes));
      const root = document.documentElement;
      // Browsers report mistakes as a document instead of an error.
      return !root || document.getElementsByTagName("parsererror").length > 0
        ? undefined
        : root;
    } catch {
      return undefined;
    }
  }

  private async getPageParts(): Promise<{ parts: string[]; missing: number }> {
    const { source } = this;
    const relationships = await this.readXml("_rels/.rels");
    const names = source.getNames();
    const start =
      (relationships?.ownerDocument &&
        findStartPart(relationships.ownerDocument)) ??
      names.find((name) => name.endsWith(".fdseq"));
    const sequence = start ? await this.readXml(start) : undefined;
    const parts: string[] = [];
    let missing = 0;
    for (const reference of sequence ? getChildren(sequence) : []) {
      if (reference.localName !== "DocumentReference" || !start) continue;
      const part = resolvePart(start, reference.getAttribute("Source") ?? "");
      const document = await this.readXml(part);
      if (!document) missing += 1;
      for (const page of document ? getChildren(document) : []) {
        if (page.localName !== "PageContent") continue;
        parts.push(resolvePart(part, page.getAttribute("Source") ?? ""));
      }
    }
    if (parts.length > 0) return { parts, missing };
    // The list of pages is often the last part, so a cut file has none.
    const order = new Intl.Collator("en", { numeric: true });
    return {
      parts: names
        .filter((name) => name.endsWith(".fpage"))
        .sort(order.compare),
      missing,
    };
  }

  private async loadFont(key: string, writer: XpsWriter) {
    const [part, index] = key.split("#");
    const bytes = await this.source.read(part);
    if (!bytes) return undefined;
    // Some programs leave the font readable in spite of its name.
    const plain = isFont(bytes) ? bytes : unscrambleFont(bytes, part);
    try {
      const font = new XpsFont(plain, Number(index));
      const used: UsedFont = {
        font,
        ref: writer.createRef(),
        glyphs: new Map(),
        numbers: font.getCffNumbers(),
      };
      return used;
    } catch (error) {
      if (error instanceof FontError || error instanceof RangeError) {
        return undefined;
      }
      throw error;
    }
  }

  private async loadImage(part: string, writer: XpsWriter) {
    let bytes: Uint8Array | undefined = await this.source.read(part);
    if (!bytes) return undefined;
    try {
      if (getImageKind(bytes) === "hdphoto") {
        bytes = await this.options.decodeHdPhoto?.(bytes.slice());
      }
      return bytes && (await embedImage(writer.document, bytes));
    } catch {
      // The writer reports the picture as missing.
      return undefined;
    }
  }

  /** Loads everything a page refers to, so drawing needs no waiting. */
  private async loadResources(root: Element, base: string, writer: XpsWriter) {
    for (const element of [
      root,
      ...Array.from(root.getElementsByTagName("*")),
    ]) {
      const font = element.getAttribute("FontUri");
      if (font) {
        const key = getFontKey(base, font);
        if (!this.fonts.has(key)) {
          this.fonts.set(key, await this.loadFont(key, writer));
        }
        continue;
      }
      const image = element.getAttribute("ImageSource");
      if (image) {
        const source =
          /^\{ColorConvertedBitmap\s+([^\s}]+)/.exec(image)?.[1] ?? image;
        const part = resolvePart(base, source);
        if (!this.images.has(part)) {
          this.images.set(part, await this.loadImage(part, writer));
        }
        continue;
      }
      const dictionary =
        element.localName === "ResourceDictionary" &&
        element.getAttribute("Source");
      if (dictionary) {
        const part = resolvePart(base, dictionary);
        if (this.dictionaries.has(part)) continue;
        this.dictionaries.set(part, undefined);
        const items = await this.readXml(part);
        this.dictionaries.set(part, items);
        if (items) await this.loadResources(items, part, writer);
      }
    }
  }

  private writeFonts(writer: XpsWriter) {
    const { context } = writer.document;
    const { PDFString } = this.options.lib;
    let index = 0;
    for (const used of this.fonts.values()) {
      if (!used || used.glyphs.size === 0) continue;
      const { font, ref, glyphs, numbers } = used;
      const toCode = (glyph: number) => numbers?.[glyph] ?? glyph;
      const units = (value: number) =>
        Math.round((value * 1000 * 100) / font.unitsPerEm) / 100;
      const program = font.createSubset(glyphs.keys());
      const file: PDFRef = context.register(
        context.flateStream(
          program,
          font.isCff ? { Subtype: "OpenType" } : { Length1: program.length },
        ),
      );
      const name = `${String.fromCharCode(
        ...[0, 1, 2, 3, 4, 5].map(
          (at) => 65 + (Math.floor(index / 26 ** at) % 26),
        ),
      )}+XpsFont`;
      index += 1;
      const [left, bottom, right, top] = font.box.map(units);
      const descriptor = context.register(
        context.obj({
          Type: "FontDescriptor",
          FontName: name,
          Flags: 4,
          FontBBox: [left, bottom, right, top],
          ItalicAngle: 0,
          Ascent: units(font.ascent),
          Descent: units(font.descent),
          CapHeight: units(font.ascent),
          StemV: 80,
          [font.isCff ? "FontFile3" : "FontFile2"]: file,
        }),
      );
      const codes = [...glyphs.keys()]
        .map((glyph) => ({ glyph, code: toCode(glyph) }))
        .sort((first, second) => first.code - second.code);
      const descendant = context.register(
        context.obj({
          Type: "Font",
          Subtype: font.isCff ? "CIDFontType0" : "CIDFontType2",
          BaseFont: name,
          CIDSystemInfo: context.obj({
            Registry: PDFString.of("Adobe"),
            Ordering: PDFString.of("Identity"),
            Supplement: 0,
          }),
          FontDescriptor: descriptor,
          DW: 1000,
          W: codes.flatMap(({ glyph, code }) => [
            code,
            [units(font.getAdvance(glyph))],
          ]),
          ...(font.isCff ? {} : { CIDToGIDMap: "Identity" }),
        }),
      );
      const text = createToUnicode(
        new Map([...glyphs].map(([glyph, value]) => [toCode(glyph), value])),
      );
      context.assign(
        ref,
        context.obj({
          Type: "Font",
          Subtype: "Type0",
          BaseFont: name,
          Encoding: "Identity-H",
          DescendantFonts: [descendant],
          ToUnicode: context.register(context.flateStream(text)),
        }),
      );
    }
  }

  async convert(): Promise<ConvertedXps | undefined> {
    const { lib, onProgress, pause } = this.options;
    const { parts, missing } = await this.getPageParts();
    if (parts.length === 0) {
      const names = this.source.getNames();
      if (this.source.isEncrypted()) throw new XpsError("encrypted");
      if (this.source.damaged) throw new XpsError("damaged");
      const foundType = names.some((name) => name.startsWith("word/"))
        ? "a Word document"
        : names.some((name) => name.startsWith("xl/"))
          ? "an Excel workbook"
          : names.some((name) => name.startsWith("ppt/"))
            ? "a PowerPoint presentation"
            : "a ZIP file without XPS pages";
      const isXps = names.some((name) => /\.f(dseq|doc)$/.test(name));
      throw new XpsError(isXps ? "empty" : "not-xps", foundType);
    }
    if (parts.length > maxPages) throw new XpsError("too-complex");

    const document = await lib.PDFDocument.create();
    const writer = new XpsWriter(lib, document, this);
    let failed = 0;
    let pageCount = 0;
    for (const [index, part] of parts.entries()) {
      onProgress?.(index + 1, parts.length);
      if (pause && !(await pause())) return undefined;
      const root = await this.readXml(part);
      if (root?.localName !== "FixedPage") {
        failed += 1;
        continue;
      }
      await this.loadResources(root, part, writer);
      const getSide = (name: string, fallback: number) => {
        const side = parseNumber(root.getAttribute(name), 0);
        return side >= 1 ? Math.min(side, maxPageSide) : fallback;
      };
      writer.drawPage(
        root,
        part,
        getSide("Width", 816),
        getSide("Height", 1056),
      );
      pageCount += 1;
    }
    if (pageCount === 0) {
      throw new XpsError(this.source.isEncrypted() ? "encrypted" : "damaged");
    }
    this.writeFonts(writer);
    const warnings = [...writer.warnings];
    if (failed > 0) {
      warnings.unshift(
        `${failed === 1 ? "1 page is" : `${failed} pages are`} missing, because the file is damaged there.`,
      );
    } else if (this.source.damaged || missing > 0) {
      warnings.unshift(
        "The file is damaged or was cut off. Pages at the end may be missing.",
      );
    }
    document.setProducer("PixelUtils");
    document.setCreator("PixelUtils");
    const bytes = await document.save();
    return { bytes, pageCount, warnings };
  }

  getFont(key: string) {
    return this.fonts.get(key);
  }

  getImage(part: string) {
    return this.images.get(part);
  }

  getDictionary(part: string) {
    return this.dictionaries.get(part);
  }
}

/** Returns nothing when the work was stopped. */
export async function convertXps(
  file: Blob,
  options: ConvertOptions,
): Promise<ConvertedXps | undefined> {
  return new Converter(await XpsPackage.open(file), options).convert();
}

export function getOutputName(name: string): string {
  const stem = sanitizeFilename(name).replace(/\.(o?xps|zip)$/i, "");
  return `${stem || "document"}.pdf`;
}

export function getProblemMessage(error: unknown): string {
  const { problem, foundType } =
    error instanceof XpsError
      ? error
      : { problem: undefined, foundType: undefined };
  switch (problem) {
    case "not-xps":
      return `This is not an XPS document.${foundType ? ` It looks like ${foundType}.` : " Check that you picked the right file."}`;
    case "protected":
      return "This document is protected with rights management, or it is an older Office file. A protected document only opens in the XPS Viewer with an account that has permission.";
    case "encrypted":
      return "This file is protected with a password, so it cannot be opened here.";
    case "damaged":
      return "The file is damaged and no page in it can be read. Copy or download it again and retry.";
    case "empty":
      return "The document has no pages.";
    case "too-complex":
      return "This document is too complex for the browser. Print it to PDF from the XPS Viewer on Windows.";
    case "too-large":
      return "The document unpacks to more than the browser can hold. Print it to PDF from the XPS Viewer on Windows.";
    default:
      return "This document could not be converted. Copy or download it again and retry.";
  }
}
