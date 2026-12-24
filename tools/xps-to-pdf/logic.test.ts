import { deflateRawSync, deflateSync } from "node:zlib";

import { DOMParser } from "@xmldom/xmldom";
import * as lib from "pdf-lib";
import { describe, expect, it, vi } from "vitest";

import { createStoredZip } from "@/lib/file-tools/zip";

import { unscrambleFont, XpsFont } from "./font";
import { readJpegInfo, readPngInfo } from "./images";
import {
  convertXps,
  createToUnicode,
  getOutputName,
  getProblemMessage,
} from "./logic";
import { decodeXml, resolvePart, XpsError, XpsPackage } from "./package";
import { decodeTiff } from "./tiff";
import { parseColor, parseGlyphs, parseMatrix, parsePathData } from "./values";
import { normalizeStops } from "./writer";

const encode = (text: string) => new TextEncoder().encode(text);
const u16 = (...values: number[]) =>
  values.flatMap((value) => [(value >> 8) & 255, value & 255]);
const u32 = (...values: number[]) =>
  values.flatMap((value) => u16(value >>> 16, value & 0xffff));
const le16 = (...values: number[]) =>
  values.flatMap((value) => [value & 255, (value >> 8) & 255]);
const le32 = (...values: number[]) =>
  values.flatMap((value) => le16(value & 0xffff, value >>> 16));

const microsoft = "http://schemas.microsoft.com/xps/2005/06";
const openXps = "http://schemas.openxps.org/oxps/v1.0";
const guid = "01234567-89ab-cdef-0123-456789abcdef";
const fontPart = `Resources/${guid}.odttf`;

/** A font with glyph 1 for "A", glyph 2 for "B" and an unused glyph 3. */
function createFont(): Uint8Array<ArrayBuffer> {
  const outline = [
    ...u16(1, 0, 0, 500, 700, 2, 0),
    ...[1, 1, 1],
    ...u16(0, 500, 0, 0, 0, 700),
    0,
  ];
  const tables: Record<string, number[]> = {
    cmap: [
      ...u16(0, 1, 3, 1),
      ...u32(12),
      ...u16(4, 32, 0, 4, 4, 1, 0),
      ...u16(66, 0xffff, 0, 65, 0xffff, -64 & 0xffff, 1, 0, 0),
    ],
    glyf: [...outline, ...outline, ...outline],
    head: [
      ...u32(0x10000, 0, 0, 0x5f0f3cf5),
      ...u16(0, 1000),
      ...u32(0, 0, 0, 0),
      ...u16(0, 0, 500, 700, 0, 8, 2, 0, 0),
    ],
    hhea: [
      ...u32(0x10000),
      ...u16(800, -200 & 0xffff),
      ...new Array<number>(26).fill(0),
      ...u16(4),
    ],
    hmtx: u16(500, 0, 600, 0, 700, 0, 800, 0),
    loca: u16(
      0,
      0,
      outline.length / 2,
      outline.length,
      (outline.length * 3) / 2,
    ),
    maxp: [...u32(0x10000), ...u16(4), ...new Array<number>(26).fill(0)],
  };
  const tags = Object.keys(tables);
  const header = [...u32(0x10000), ...u16(tags.length, 0, 0, 0)];
  const body: number[] = [];
  const start = 12 + tags.length * 16;
  for (const tag of tags) {
    header.push(
      ...encode(tag),
      ...u32(0, start + body.length, tables[tag].length),
    );
    body.push(...tables[tag]);
    while (body.length % 4) body.push(0);
  }
  return new Uint8Array([...header, ...body]);
}

function scramble(bytes: Uint8Array) {
  return unscrambleFont(bytes, fontPart);
}

function createPng(colorType: 2 | 6) {
  const pixel = colorType === 2 ? [255, 0, 0] : [255, 0, 0, 128];
  const chunk = (type: string, data: ArrayLike<number>) => [
    ...u32(data.length),
    ...encode(type),
    ...Array.from(data),
    ...u32(0),
  ];
  return new Uint8Array([
    ...[0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10],
    ...chunk("IHDR", [...u32(1, 1), 8, colorType, 0, 0, 0]),
    ...chunk("pHYs", [...u32(7559, 7559), 1]),
    ...chunk("IDAT", deflateSync(new Uint8Array([0, ...pixel]))),
    ...chunk("IEND", []),
  ]);
}

interface Fixture {
  readonly pages?: readonly string[];
  readonly namespace?: string;
  readonly extra?: Readonly<Record<string, Uint8Array | string>>;
}

function createXps({
  pages = [""],
  namespace = microsoft,
  extra = {},
}: Fixture = {}) {
  const files: Record<string, Uint8Array | string> = {
    "_rels/.rels": `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Type="${namespace}/fixedrepresentation" Target="/Sequence.fdseq" Id="R0"/></Relationships>`,
    "Sequence.fdseq": `<FixedDocumentSequence xmlns="${namespace}"><DocumentReference Source="Documents/1/Doc.fdoc"/></FixedDocumentSequence>`,
    "Documents/1/Doc.fdoc": `<FixedDocument xmlns="${namespace}">${pages
      .map((_, index) => `<PageContent Source="Pages/${index + 1}.fpage"/>`)
      .join("")}</FixedDocument>`,
    [fontPart]: scramble(createFont()),
  };
  pages.forEach((content, index) => {
    files[`Documents/1/Pages/${index + 1}.fpage`] =
      `<FixedPage xmlns="${namespace}" xmlns:x="${namespace}/resourcedictionary-key" Width="96" Height="192" xml:lang="en">${content}</FixedPage>`;
  });
  return new Blob([
    createStoredZip(
      Object.entries({ ...files, ...extra }).map(([name, data]) => ({
        name,
        data: typeof data === "string" ? encode(data) : data,
      })),
    ),
  ]);
}

const parseXml = (text: string) =>
  new DOMParser({
    onError: (level, message) => {
      if (level === "fatalError") throw new Error(message);
    },
  }).parseFromString(text, "text/xml") as unknown as Document;

async function convert(blob: Blob) {
  const converted = await convertXps(blob, { lib, parseXml });
  if (!converted) throw new Error("stopped");
  const document = await lib.PDFDocument.load(converted.bytes);
  /** All readable parts of the file in one text. */
  const text = document.context
    .enumerateIndirectObjects()
    .map(([, item]) => {
      if (!(item instanceof lib.PDFRawStream)) return item.toString();
      const isText = !/Image|Length1/.test(item.dict.toString());
      return `${item.dict.toString()}\n${isText ? new TextDecoder().decode(lib.decodePDFRawStream(item).decode()) : ""}`;
    })
    .join("\n");
  return { ...converted, document, text };
}

const getProblem = async (blob: Blob) => {
  try {
    await convertXps(blob, { lib, parseXml });
  } catch (error) {
    return error instanceof XpsError ? error.problem : error;
  }
  return undefined;
};

const glyphs = (attributes: string) =>
  `<Glyphs FontUri="/${fontPart}" FontRenderingEmSize="10" OriginX="20" OriginY="50" Fill="#FF000000" ${attributes}/>`;

describe("values", () => {
  it("reads short paths with relative and repeated commands", () => {
    expect(parsePathData("F1 M 1,2 L3,4 5,6 h-2 v1 z m1 1 l2-3")).toEqual({
      evenOdd: false,
      path: [
        ...["M", 1, 2, "L", 3, 4, "L", 5, 6, "L", 3, 6, "L", 3, 7, "Z"],
        ...["M", 2, 3, "L", 4, 0],
      ],
    });
    expect(parsePathData("M0,0 C1,1 2,2 3,3 S5,5 6,6").path.slice(10)).toEqual([
      "C",
      4,
      4,
      5,
      5,
      6,
      6,
    ]);
  });

  it("turns arcs into curves that end at the right point", () => {
    const { path } = parsePathData("M 0,0 A 5,5 0 0 1 10,0");
    expect(Number(path.at(-2))).toBeCloseTo(10);
    expect(Number(path.at(-1))).toBeCloseTo(0);
    // Clockwise on a page whose y axis points down is over the top.
    expect(Number(path[path.indexOf("C") + 6])).toBeCloseTo(-5);
  });

  it("stops at mistakes instead of guessing", () => {
    expect(parsePathData("M 0,0 L 1,1 L 2").path).toHaveLength(6);
    expect(parsePathData("M 0,0 X 1,1").path).toHaveLength(3);
    expect(parsePathData("").path).toEqual([]);
  });

  it("reads all ways to write a colour", () => {
    expect(parseColor("#80FF0000")?.color).toEqual({
      r: 255,
      g: 0,
      b: 0,
      a: 128 / 255,
    });
    expect(parseColor("#00ff00")?.color.a).toBe(1);
    const light = parseColor("sc#0.5, 1, 0.2140411, 0")?.color;
    expect(light?.a).toBe(0.5);
    expect(light?.g).toBeCloseTo(127.5, 0);
    expect(parseColor("ContextColor /p.icc 1.0, 0, 1, 1, 0")).toEqual({
      color: { r: 255, g: 0, b: 0, a: 1 },
      approximate: true,
    });
    expect(parseColor("red")).toBeUndefined();
  });

  it("reads matrices with numbers like 1E-08", () => {
    expect(parseMatrix("1E-08,1,-1,1E-08,0,0")?.[0]).toBe(1e-8);
    expect(parseMatrix("1,0,0")).toBeUndefined();
  });

  it("combines text with glyph numbers, clusters and distances", () => {
    expect(parseGlyphs("{}{a", "")).toHaveLength(2);
    expect(parseGlyphs("ffi\u{1d44e}x", "(3:1)7,90;12,,5,-6;;")).toEqual([
      { text: "ffi", glyph: 7, advance: 90, offsetX: 0, offsetY: 0 },
      {
        text: "\u{1d44e}",
        glyph: 12,
        advance: undefined,
        offsetX: 5,
        offsetY: -6,
      },
      {
        text: "x",
        glyph: undefined,
        advance: undefined,
        offsetX: 0,
        offsetY: 0,
      },
    ]);
    expect(
      parseGlyphs("ab", "(1:2)5;6;7").map(({ text, glyph }) => [text, glyph]),
    ).toEqual([
      ["a", 5],
      ["", 6],
      ["b", 7],
    ]);
  });

  it("makes gradients start at 0 and end at 1", () => {
    const black = { r: 0, g: 0, b: 0, a: 1 };
    const white = { r: 255, g: 255, b: 255, a: 1 };
    const stops = normalizeStops([
      { offset: 1.5, color: white },
      { offset: -0.5, color: black },
    ]);
    expect(stops.map(({ offset }) => offset)).toEqual([0, 1]);
    expect(stops[0].color.r).toBeCloseTo(255 / 4);
    expect(normalizeStops([{ offset: 0.5, color: white }])).toHaveLength(3);
  });
});

describe("fonts", () => {
  it("unscrambles with the name of the part", () => {
    const font = createFont();
    const scrambled = scramble(font);
    expect(scrambled.slice(0, 4)).not.toEqual(font.slice(0, 4));
    expect(unscrambleFont(scrambled, fontPart)).toEqual(font);
  });

  it("finds glyphs and widths, and keeps only what is used", () => {
    const font = new XpsFont(createFont());
    expect([font.getGlyph(65), font.getGlyph(66), font.getGlyph(67)]).toEqual([
      1, 2, 0,
    ]);
    expect(font.getAdvance(2)).toBe(700);
    const subset = new XpsFont(font.createSubset([2]));
    expect(subset.glyphCount).toBe(4);
    expect(subset.getAdvance(2)).toBe(700);
    expect(font.createSubset([1, 2, 3]).length).toBeGreaterThan(
      font.createSubset([2]).length,
    );
  });

  it("refuses damaged fonts", () => {
    expect(() => new XpsFont(createFont().slice(0, 60))).toThrow();
    expect(() => new XpsFont(new Uint8Array(200))).toThrow();
  });

  it("writes text for searching, with characters outside the BMP", () => {
    const text = createToUnicode(
      new Map([
        [3, "\u{1d44e}"],
        [1, "ffi"],
        [2, ""],
      ]),
    );
    expect(text).toContain("2 beginbfchar");
    expect(text).toContain("<0003> <d835dc4e>");
    expect(text).toContain("<0001> <006600660069>");
  });
});

describe("pictures", () => {
  it("reads size and resolution", () => {
    const png = readPngInfo(createPng(2));
    expect(png).toMatchObject({ width: 1, height: 1, colorType: 2 });
    expect(png?.dpiX).toBeCloseTo(192, 0);
    const jpeg = new Uint8Array([
      ...[0xff, 0xd8, 0xff, 0xe0, 0, 16],
      ...encode("JFIF\0"),
      ...[1, 1, 1, 0, 150, 0, 150, 0, 0],
      ...[0xff, 0xc0, 0, 17, 8, 0, 20, 0, 30, 3],
      ...new Array<number>(9).fill(0),
    ]);
    expect(readJpegInfo(jpeg)).toMatchObject({
      width: 30,
      height: 20,
      channels: 3,
      dpiX: 150,
    });
    expect(readJpegInfo(jpeg.subarray(0, 22))).toBeUndefined();
  });

  const createTiff = (
    compression: number,
    data: readonly number[],
    tags: readonly (readonly [number, number])[] = [],
  ) => {
    const all = [
      ...([
        [256, 4],
        [257, 2],
        [258, 8],
        [259, compression],
        [262, 1],
        [273, 0],
        [277, 1],
        [278, 2],
        [279, data.length],
      ] as const),
      ...tags,
    ];
    const offset = 8 + 2 + all.length * 12 + 4;
    return new Uint8Array([
      ...[0x49, 0x49, 42, 0],
      ...le32(8),
      ...le16(all.length),
      ...all.flatMap(([tag, value]) => [
        ...le16(tag, 4),
        ...le32(1, tag === 273 ? offset : value),
      ]),
      ...le32(0),
      ...data,
    ]);
  };

  it("unpacks TIFF pictures", async () => {
    const gray = [1, 2, 3, 4, 5, 5, 5, 5];
    const packed = [3, 1, 2, 3, 4, 253, 5];
    for (const [compression, data] of [
      [1, gray],
      [32773, packed],
      [8, [...deflateSync(new Uint8Array(gray))]],
    ] as const) {
      const tiff = await decodeTiff(createTiff(compression, data), 100);
      if (tiff?.type !== "pixels") throw new Error("not decoded");
      expect([...tiff.data].filter((_, index) => index % 3 === 0)).toEqual(
        gray,
      );
    }
  });

  it("keeps fax compression and refuses what it cannot read", async () => {
    expect(await decodeTiff(createTiff(4, [1, 2, 3]), 100)).toMatchObject({
      type: "fax",
      k: -1,
    });
    expect(await decodeTiff(createTiff(7, [1, 2, 3]), 100)).toBeUndefined();
    expect(await decodeTiff(createTiff(1, [1]), 4)).toBeUndefined();
    expect(
      await decodeTiff(createTiff(1, [1]).subarray(0, 40), 100),
    ).toBeUndefined();
  });
});

describe("package", () => {
  it("resolves addresses", () => {
    expect(resolvePart("a/b/c.fpage", "../f/x.ttf#2")).toBe("a/f/x.ttf");
    expect(resolvePart("a/b/c.fpage", "/x.png")).toBe("x.png");
    expect(resolvePart("a.xml", "../../../x")).toBe("x");
  });

  it("reads UTF-16 and refuses document types", () => {
    const text = "<a>\u00e4</a>";
    const bytes = new Uint8Array([
      0xff,
      0xfe,
      ...le16(...[...text].map((sign) => sign.charCodeAt(0))),
    ]);
    expect(decodeXml(bytes)).toBe(text);
    expect(() => decodeXml(encode("<!DOCTYPE a><a/>"))).toThrow(XpsError);
  });
});

describe("convertXps", () => {
  it("writes pages in the right size with real text", async () => {
    const { document, text, pageCount, warnings } = await convert(
      createXps({ pages: [glyphs('UnicodeString="AB"'), ""] }),
    );
    expect(pageCount).toBe(2);
    expect(document.getPage(0).getSize()).toEqual({ width: 72, height: 144 });
    expect(text).toContain("0.75 0 0 -0.75 0 144 cm");
    expect(text).toContain("1 0 0 -1 20 50 Tm [<00010002>] TJ");
    expect(text).toContain("<0002> <0042>");
    expect(warnings).toEqual([]);
  });

  it("moves glyphs to the distances in the file", async () => {
    const { text } = await convert(
      createXps({ pages: [glyphs('UnicodeString="AB" Indices="1,100;2"')] }),
    );
    // The font has 600 units for the first glyph, the file wants 1000.
    expect(text).toContain("[<0001> -400 <0002>] TJ");
  });

  it("opens documents in the newer namespace", async () => {
    const { text } = await convert(
      createXps({ namespace: openXps, pages: [glyphs('UnicodeString="A"')] }),
    );
    expect(text).toContain("<0001>");
  });

  it("draws shapes, clips, dashes and shared brushes", async () => {
    const { text } = await convert(
      createXps({
        pages: [
          `<FixedPage.Resources><ResourceDictionary><SolidColorBrush x:Key="b" Color="#FF0000FF"/></ResourceDictionary></FixedPage.Resources>
           <Canvas RenderTransform="1,0,0,1,5,5" Clip="M0,0 H50 V50 H0 Z">
             <Path Data="M 0,0 L 10,0 10,10 Z" Fill="{StaticResource b}" Stroke="#FF000000" StrokeThickness="2" StrokeDashArray="1 2"/>
           </Canvas>`,
        ],
      }),
    );
    expect(text).toContain("1 0 0 1 5 5 cm");
    expect(text).toContain("0 0 m 50 0 l 50 50 l 0 50 l h W* n");
    expect(text).toContain("0 0 1 rg");
    expect(text).toContain("0 0 m 10 0 l 10 10 l h f*");
    expect(text).toContain("[2 4] 0 d");
  });

  it("writes gradients, transparency and tiles", async () => {
    const stops = (kind: string) =>
      `<${kind}.GradientStops><GradientStop Offset="0" Color="#FFFF0000"/><GradientStop Offset="1" Color="#000000FF"/></${kind}.GradientStops>`;
    const { text } = await convert(
      createXps({
        pages: [
          `<Path Data="M0,0 H40 V40 H0 Z"><Path.Fill><LinearGradientBrush MappingMode="Absolute" StartPoint="0,0" EndPoint="40,0">${stops("LinearGradientBrush")}</LinearGradientBrush></Path.Fill></Path>
           <Path Data="M0,0 H40 V40 H0 Z"><Path.Fill><RadialGradientBrush MappingMode="Absolute" Center="20,20" GradientOrigin="20,20" RadiusX="20" RadiusY="10">${stops("RadialGradientBrush")}</RadialGradientBrush></Path.Fill></Path>
           <Canvas Opacity="0.5"><Path Data="M0,0 H40 V40 H0 Z" Fill="#FF00FF00"/></Canvas>
           <Path Data="M0,0 H40 V40 H0 Z"><Path.Fill><VisualBrush TileMode="Tile" Viewbox="0,0,10,10" Viewport="0,0,5,5" ViewboxUnits="Absolute" ViewportUnits="Absolute"><VisualBrush.Visual><Path Data="M0,0 H4 V4 H0 Z" Fill="#FF112233"/></VisualBrush.Visual></VisualBrush></Path.Fill></Path>`,
        ],
      }),
    );
    expect(text).toMatch(/\/ShadingType 2\b/);
    expect(text).toMatch(/\/ShadingType 3\b/);
    expect(text).toContain("/Luminosity");
    expect(text).toContain("/ca 0.5");
    expect(text).toMatch(/\/PatternType 1\b/);
    expect(text).toMatch(/\/XStep 5\b/);
  });

  it("places pictures by their resolution", async () => {
    const page = `<Path Data="M0,0 H8 V8 H0 Z"><Path.Fill><ImageBrush ImageSource="/a.png" Viewbox="0,0,0.5,0.5" Viewport="0,0,8,8" ViewboxUnits="Absolute" ViewportUnits="Absolute" TileMode="None"/></Path.Fill></Path>`;
    for (const colorType of [2, 6] as const) {
      const { text, warnings } = await convert(
        createXps({ pages: [page], extra: { "a.png": createPng(colorType) } }),
      );
      expect(warnings).toEqual([]);
      expect(text).toMatch(/8(\.00\d+)? 0 0 -8(\.00\d+)? 0 8/);
      expect(text).toContain("/Subtype /Image");
      expect(text.includes("/SMask")).toBe(colorType === 6);
    }
  });

  it("joins parts that a printer wrote in pieces", async () => {
    const page = `<FixedPage xmlns="${microsoft}" Width="96" Height="96">${glyphs('UnicodeString="B"')}</FixedPage>`;
    const { text } = await convert(
      createXps({
        pages: ["", ""],
        extra: {
          "Documents/1/Pages/2.fpage/[1].last.piece": page.slice(50),
          "Documents/1/Pages/2.fpage/[0].piece": page.slice(0, 50),
        },
      }),
    );
    expect(text).toContain("[<0002>] TJ");
  });

  it("adds web links and leaves other addresses out", async () => {
    const link = (target: string) =>
      `<Path Data="M0,0 H40 V40 H0 Z" Fill="#00000000" FixedPage.NavigateUri="${target}"/>`;
    const { text } = await convert(
      createXps({
        pages: [
          link("https://example.com/a(b)") +
            link("javascript:alert(1)") +
            link("file:///c:/x.exe"),
        ],
      }),
    );
    expect(text.match(/\/Subtype \/Link/g)).toHaveLength(1);
    expect(text).toContain("https://example.com/a\\(b\\)");
  });

  it("says what is missing", async () => {
    const { warnings } = await convert(
      createXps({
        pages: [
          `${glyphs('UnicodeString="A"').replace(guid, "gone")}<Path Data="M0,0 H8 V8 Z"><Path.Fill><ImageBrush ImageSource="/gone.png" Viewbox="0,0,1,1" Viewport="0,0,8,8"/></Path.Fill></Path>`,
        ],
        extra: {
          "Documents/1/Doc.fdoc": `<FixedDocument xmlns="${microsoft}"><PageContent Source="Pages/1.fpage"/><PageContent Source="Pages/9.fpage"/></FixedDocument>`,
        },
      }),
    );
    expect(warnings).toHaveLength(3);
    expect(warnings[0]).toContain("1 page is missing");
  });

  it("keeps the pages before the point where a file was cut off", async () => {
    const whole = createXps({
      pages: [glyphs('UnicodeString="A"'), glyphs('UnicodeString="B"')],
    });
    const { pageCount, warnings } = await convert(
      whole.slice(0, whole.size - 400),
    );
    expect(pageCount).toBeGreaterThan(0);
    expect(warnings[0]).toContain("cut off");
  });

  it("reads parts without a stated size when the browser refuses", async () => {
    // Chrome does not unpack data that has other bytes behind it.
    vi.stubGlobal(
      "DecompressionStream",
      class extends TransformStream<Uint8Array, Uint8Array> {
        constructor() {
          super({
            transform() {
              throw new TypeError("Junk found after end of compressed data.");
            },
          });
        }
      },
    );
    try {
      const packed = deflateRawSync(encode("<a>one</a>"));
      const name = encode("1.fpage");
      const header = [
        ...[0x50, 0x4b, 3, 4],
        ...le16(20, 8, 8, 0, 0),
        ...le32(0, 0, 0),
        ...le16(name.length, 0),
      ];
      const sizesBehind = [0x50, 0x4b, 7, 8, ...le32(1, packed.length, 10)];
      const file = await XpsPackage.open(
        new Blob([
          new Uint8Array([...header, ...name, ...packed, ...sizesBehind]),
        ]),
      );
      expect(file.damaged).toBe(true);
      const part = await file.read("1.fpage");
      expect(new TextDecoder().decode(part)).toBe("<a>one</a>");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("stops at brushes that contain each other", async () => {
    const page = `<FixedPage.Resources><ResourceDictionary><VisualBrush x:Key="v" TileMode="Tile" Viewbox="0,0,9,9" Viewport="0,0,9,9"><VisualBrush.Visual><Canvas><Path Data="M0,0 H40 V40 Z" Fill="{StaticResource v}"/></Canvas></VisualBrush.Visual></VisualBrush></ResourceDictionary></FixedPage.Resources><Path Data="M0,0 H40 V40 Z" Fill="{StaticResource v}"/>`;
    expect(await getProblem(createXps({ pages: [page] }))).toBe("too-complex");
  });

  it("explains files that are something else", async () => {
    const zip = (name: string) =>
      new Blob([createStoredZip([{ name, data: encode("<a/>") }])]);
    expect(await getProblem(new Blob(["%PDF-1.7"]))).toBe("not-xps");
    expect(await getProblem(new Blob([]))).toBe("not-xps");
    expect(await getProblem(zip("word/document.xml"))).toBe("not-xps");
    expect(await getProblem(zip("a.fdoc"))).toBe("empty");
    expect(
      await getProblem(
        new Blob([new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2])]),
      ),
    ).toBe("protected");
    expect(getProblemMessage(new XpsError("not-xps", "a PDF already"))).toBe(
      "This is not an XPS document. It looks like a PDF already.",
    );
  });

  it("stops when the work is no longer wanted", async () => {
    expect(
      await convertXps(createXps(), {
        lib,
        parseXml,
        pause: async () => false,
      }),
    ).toBeUndefined();
  });

  it("names the result", () => {
    expect(getOutputName("Letter.OXPS")).toBe("Letter.pdf");
    expect(getOutputName(".xps")).toMatch(/\.pdf$/);
  });
});
