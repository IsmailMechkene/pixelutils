/** Height above and below the baseline, as a share of the em height. */
interface FontHeights {
  readonly ascent: number;
  readonly descent: number;
  /** Average width of a character. */
  readonly average: number;
}

const defaultHeights: FontHeights = {
  ascent: 0.905,
  descent: 0.212,
  average: 0.441,
};

const heightsByFamily: Readonly<Record<string, FontHeights>> = {
  "times new roman": { ascent: 0.891, descent: 0.216, average: 0.401 },
  "courier new": { ascent: 0.833, descent: 0.3, average: 0.6 },
  calibri: { ascent: 0.952, descent: 0.269, average: 0.49 },
  cambria: { ascent: 0.95, descent: 0.222, average: 0.5 },
  candara: { ascent: 0.952, descent: 0.269, average: 0.44 },
  constantia: { ascent: 0.952, descent: 0.269, average: 0.44 },
  corbel: { ascent: 0.952, descent: 0.269, average: 0.44 },
  consolas: { ascent: 0.884, descent: 0.287, average: 0.55 },
  verdana: { ascent: 1.005, descent: 0.21, average: 0.507 },
  tahoma: { ascent: 1, descent: 0.207, average: 0.444 },
  "segoe ui": { ascent: 1.079, descent: 0.251, average: 0.5 },
  georgia: { ascent: 0.917, descent: 0.219, average: 0.44 },
  "trebuchet ms": { ascent: 0.939, descent: 0.222, average: 0.44 },
  "comic sans ms": { ascent: 1.102, descent: 0.291, average: 0.44 },
  garamond: { ascent: 0.862, descent: 0.263, average: 0.38 },
  symbol: { ascent: 1.005, descent: 0.22, average: 0.6 },
  wingdings: { ascent: 0.898, descent: 0.211, average: 0.89 },
  "ms gothic": { ascent: 0.859, descent: 0.141, average: 0.5 },
  "ms mincho": { ascent: 0.859, descent: 0.141, average: 0.5 },
  simsun: { ascent: 0.859, descent: 0.141, average: 0.5 },
};

export function getFontHeights(family: string): FontHeights {
  return heightsByFamily[family.toLowerCase()] ?? defaultHeights;
}

/** Bitmap fonts of old Windows versions and the fonts that replaced them. */
const replacements: Readonly<Record<string, string>> = {
  "ms sans serif": "Arial",
  "ms shell dlg": "Tahoma",
  "ms shell dlg 2": "Tahoma",
  system: "Arial",
  helv: "Arial",
  helvetica: "Arial",
  swiss: "Arial",
  "tms rmn": "Times New Roman",
  times: "Times New Roman",
  "ms serif": "Times New Roman",
  roman: "Times New Roman",
  courier: "Courier New",
  fixedsys: "Courier New",
  terminal: "Courier New",
};

export function normalizeFamily(name: string): string {
  // A leading @ asks for the version for vertical writing.
  const family = name
    .replace(/^@/, "")
    .replace(/["\\;{}<>]/g, "")
    .trim();
  return replacements[family.toLowerCase()] ?? (family || "Arial");
}

/** The family for CSS, followed by fonts that look alike. */
export function getFontStack(family: string): string {
  const lower = family.toLowerCase();
  const generic = /courier|consolas|mono|console|gothic|mincho|fixed/.test(
    lower,
  )
    ? '"Courier New", "Liberation Mono", monospace'
    : /times|roman|serif|cambria|georgia|garamond|book|palatino|century|symbol|song|simsun/.test(
          lower,
        ) && !/sans/.test(lower)
      ? '"Times New Roman", "Liberation Serif", Tinos, serif'
      : 'Arial, Helvetica, "Liberation Sans", Arimo, sans-serif';
  return `"${family}", ${generic}`;
}

// Positions 32 to 126 and 161 to 254 of the Symbol font.
const symbolLow =
  " !∀#∃%&∋()∗+,−./0123456789:;<=>?≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_\u203eαβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼";
const symbolHigh =
  "ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…⏐⎯↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊〈®©™∑⎛⎜⎝⎡⎢⎣⎧⎨⎩⎪\u20ac〉∫⌠⎮⌡⎞⎟⎠⎤⎥⎦⎫⎬⎭";

const wingdings: Readonly<Record<number, string>> = {
  0x21: "✏",
  0x22: "✂",
  0x28: "☎",
  0x2a: "✉",
  0x46: "☞",
  0x4a: "☺",
  0x4c: "☹",
  0x6c: "●",
  0x6d: "❍",
  0x6e: "■",
  0x6f: "□",
  0x71: "❑",
  0x72: "❒",
  0x73: "⬧",
  0x74: "⧫",
  0x75: "◆",
  0x76: "❖",
  0x77: "⬥",
  0x9f: "•",
  0xa1: "○",
  0xa7: "▪",
  0xa8: "◻",
  0xab: "★",
  0xd8: "➢",
  0xdf: "←",
  0xe0: "→",
  0xe1: "↑",
  0xe2: "↓",
  0xe8: "➔",
  0xf0: "⇨",
  0xfb: "✗",
  0xfc: "✓",
  0xfd: "☒",
  0xfe: "☑",
};

export function isSymbolFamily(family: string): boolean {
  return /^(symbol|wingdings)$/i.test(family);
}

/** Browsers do not apply symbol fonts to letters, so use real characters. */
export function decodeSymbol(character: string, family: string): string {
  const code = character.charCodeAt(0) & 0xff;
  if (character.charCodeAt(0) > 0xff && character.charCodeAt(0) < 0xf000) {
    return character;
  }
  if (/^wingdings$/i.test(family)) return wingdings[code] ?? "▪";
  if (code >= 32 && code <= 126) {
    return symbolLow[code - 32] ?? character;
  }
  return symbolHigh[code - 161] ?? character;
}

const codepages: Readonly<Record<number, number>> = {
  128: 932,
  129: 949,
  134: 936,
  136: 950,
  161: 1253,
  162: 1254,
  163: 1258,
  177: 1255,
  178: 1256,
  186: 1257,
  204: 1251,
  222: 874,
  238: 1250,
};

/** The Windows code page for a font's character set number. */
export function getCodepage(charset: number): number {
  return codepages[charset] ?? 1252;
}

/**
 * Some programs store glyph numbers instead of characters. The classic
 * Microsoft fonts number their glyphs in the order of ASCII, from 3 up.
 */
export function decodeGlyphNumbers(
  glyphs: readonly number[],
  family: string,
): string | undefined {
  if (
    !/^(arial|times new roman|courier new|verdana|tahoma|georgia)$/i.test(
      family,
    ) ||
    glyphs.some((glyph) => glyph < 3 || glyph > 97)
  ) {
    return undefined;
  }
  return String.fromCharCode(...glyphs.map((glyph) => glyph + 29));
}
