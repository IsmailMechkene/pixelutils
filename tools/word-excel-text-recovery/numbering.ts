import type { Block, ParagraphProperties } from "./story";
import { getXmlAttribute, scanXml } from "./xml";

interface Style {
  readonly basedOn?: string;
  readonly heading?: number;
  readonly numberingId?: string;
  readonly level?: number;
}

export type Styles = ReadonlyMap<string, Style>;

/** Reads which styles are headings or lists. */
export function readStyles(xml: string): Styles {
  const styles = new Map<string, Style>();
  let id: string | undefined;
  let style: { -readonly [Key in keyof Style]: Style[Key] } = {};
  for (const token of scanXml(xml)) {
    if (token.kind === "close" && token.name === "style" && id !== undefined) {
      styles.set(id, style);
      id = undefined;
    }
    if (token.kind !== "open") continue;
    const value = (name = "val") => getXmlAttribute(token.attributes, name);
    if (token.name === "style") {
      id = value("styleId");
      style = {};
    } else if (token.name === "name") {
      // Word saves this name in English in every language.
      const name = value()?.toLowerCase() ?? "";
      const level = /^heading ([1-9])$/.exec(name);
      if (level) style.heading = Number(level[1]);
      if (name === "title") style.heading = 1;
    } else if (token.name === "basedOn") {
      style.basedOn = value();
    } else if (token.name === "outlineLvl") {
      const level = Number(value());
      if (level >= 0 && level < 9) style.heading ??= level + 1;
    } else if (token.name === "numId") {
      style.numberingId = value();
    } else if (token.name === "ilvl") {
      style.level = Number(value()) || 0;
    }
  }
  return styles;
}

interface NumberingLevel {
  start: number;
  format: string;
  text: string;
  style?: string;
}

interface NumberingList {
  readonly abstractId: string;
  readonly starts: Map<number, number>;
}

export interface Numbering {
  readonly levels: ReadonlyMap<string, ReadonlyMap<number, NumberingLevel>>;
  readonly lists: ReadonlyMap<string, NumberingList>;
}

export function readNumbering(xml: string): Numbering {
  const levels = new Map<string, Map<number, NumberingLevel>>();
  const lists = new Map<string, NumberingList>();
  let current: Map<number, NumberingLevel> | undefined;
  let level: NumberingLevel | undefined;
  let list: { id: string; starts: Map<number, number> } | undefined;
  let overrideLevel = 0;
  for (const token of scanXml(xml)) {
    if (token.kind !== "open") continue;
    const value = (name = "val") => getXmlAttribute(token.attributes, name);
    switch (token.name) {
      case "abstractNum":
        current = new Map();
        list = undefined;
        level = undefined;
        levels.set(value("abstractNumId") ?? "", current);
        break;
      case "num":
        current = undefined;
        level = undefined;
        list = { id: value("numId") ?? "", starts: new Map() };
        break;
      case "abstractNumId":
        if (list)
          lists.set(list.id, {
            abstractId: value() ?? "",
            starts: list.starts,
          });
        break;
      case "lvlOverride":
        overrideLevel = Number(value("ilvl")) || 0;
        break;
      case "startOverride":
        list?.starts.set(overrideLevel, Number(value()) || 0);
        break;
      case "lvl":
        level = { start: 1, format: "decimal", text: "" };
        current?.set(Number(value("ilvl")) || 0, level);
        break;
      case "start":
        if (level) level.start = Number(value()) || 0;
        break;
      case "numFmt":
        if (level) level.format = value() ?? "decimal";
        break;
      case "lvlText":
        if (level) level.text = value() ?? "";
        break;
      case "pStyle":
        if (level) level.style = value();
        break;
    }
  }
  return { levels, lists };
}

const romanDigits: readonly (readonly [number, string])[] = [
  [1000, "m"],
  [900, "cm"],
  [500, "d"],
  [400, "cd"],
  [100, "c"],
  [90, "xc"],
  [50, "l"],
  [40, "xl"],
  [10, "x"],
  [9, "ix"],
  [5, "v"],
  [4, "iv"],
  [1, "i"],
];

function formatNumber(value: number, format: string) {
  if (/roman$/i.test(format) && value > 0 && value < 4000) {
    let rest = value;
    let roman = "";
    for (const [amount, digits] of romanDigits) {
      while (rest >= amount) {
        roman += digits;
        rest -= amount;
      }
    }
    return format === "upperRoman" ? roman.toUpperCase() : roman;
  }
  if (/letter$/i.test(format) && value > 0 && value < 1000) {
    // After "z" Word goes on with "aa", "bb" and so on.
    const letter = String.fromCharCode(97 + ((value - 1) % 26)).repeat(
      Math.ceil(value / 26),
    );
    return format === "upperLetter" ? letter.toUpperCase() : letter;
  }
  return format === "decimalZero"
    ? String(value).padStart(2, "0")
    : String(value);
}

type ParagraphBlock = Extract<Block, { kind: "paragraph" }>;

/** Works out headings and list numbers, going through paragraphs in order. */
export function createDescriber(
  styles: Styles | undefined,
  numbering: Numbering | undefined,
) {
  const counters = new Map<string, number[]>();
  const usedLists = new Set<string>();

  const lookUp = <Key extends "heading" | "numberingId" | "level">(
    id: string | undefined,
    key: Key,
  ): Style[Key] => {
    for (let depth = 0; id !== undefined && depth < 20; depth += 1) {
      const style = styles?.get(id);
      if (style?.[key] !== undefined) return style[key];
      id = style?.basedOn;
    }
    return undefined;
  };

  const getMarker = (numberingId: string, level: number) => {
    const list = numbering?.lists.get(numberingId);
    const levels = list && numbering?.levels.get(list.abstractId);
    const definition = levels?.get(level);
    // Without its definition a list is still recognisable as a list.
    if (!list || !levels || !definition || definition.format === "bullet") {
      return "•";
    }
    if (definition.format === "none") return "";
    let numbers = counters.get(list.abstractId);
    if (!numbers) counters.set(list.abstractId, (numbers = []));
    if (!usedLists.has(numberingId)) {
      usedLists.add(numberingId);
      list.starts.forEach((start, at) => {
        numbers[at] = start - 1;
      });
    }
    const counter = (at: number) =>
      numbers[at] ?? (levels.get(at)?.start ?? 1) - 1;
    numbers[level] = counter(level) + 1;
    numbers.length = level + 1;
    return definition.text.replace(/%([1-9])/g, (_, digit: string) => {
      const at = Number(digit) - 1;
      const value =
        at === level ? numbers[level] : (numbers[at] ?? counter(at) + 1);
      return formatNumber(value, levels.get(at)?.format ?? "decimal");
    });
  };

  return (
    properties: ParagraphProperties,
  ): Pick<ParagraphBlock, "heading" | "marker" | "level"> => {
    const { style } = properties;
    const guessedHeading =
      /^(?:heading|titre|berschrift|ttulo|titolo|kop)\s?([1-9])$/i.exec(
        style ?? "",
      );
    const heading =
      lookUp(style, "heading") ??
      (guessedHeading
        ? Number(guessedHeading[1])
        : properties.outlineLevel !== undefined && properties.outlineLevel < 9
          ? properties.outlineLevel + 1
          : undefined);

    const numberingId = properties.numberingId ?? lookUp(style, "numberingId");
    if (!numberingId || numberingId === "0") return heading ? { heading } : {};
    let level = properties.level ?? lookUp(style, "level");
    if (level === undefined && style) {
      const list = numbering?.lists.get(numberingId);
      numbering?.levels.get(list?.abstractId ?? "")?.forEach((item, at) => {
        if (item.style === style) level = at;
      });
    }
    level = Math.min(8, level ?? 0);
    const marker = getMarker(numberingId, level);
    return heading
      ? { heading, ...(marker === "•" ? {} : { marker }) }
      : { marker, level };
  };
}
