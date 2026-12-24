import type { Color } from "../emf-to-png/drawing";
import {
  arcCurves,
  type Matrix,
  type PathCommand,
  type PathData,
  type Point,
} from "../emf-to-png/geometry";

export type { Color, Matrix, PathData, Point };

const numberPattern = /[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi;

export function parseNumbers(text: string | null | undefined): number[] {
  return (text?.match(numberPattern) ?? []).map(Number);
}

export function parseNumber(text: string | null | undefined, fallback: number) {
  const value = text ? Number.parseFloat(text) : Number.NaN;
  return Number.isFinite(value) ? value : fallback;
}

export function parsePoint(text: string | null | undefined): Point | undefined {
  const [x, y] = parseNumbers(text);
  return y === undefined ? undefined : { x, y };
}

export function parseMatrix(
  text: string | null | undefined,
): Matrix | undefined {
  const values = parseNumbers(text);
  return values.length >= 6 && values.every(Number.isFinite)
    ? (values.slice(0, 6) as unknown as Matrix)
    : undefined;
}

/** Linear light to the values that screens use, from 0 to 255. */
export function fromLinear(value: number): number {
  const light = Math.max(0, Math.min(1, value));
  return (
    255 *
    (light <= 0.0031308 ? 12.92 * light : 1.055 * light ** (1 / 2.4) - 0.055)
  );
}

export function toLinear(value: number): number {
  const share = value / 255;
  return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
}

export interface ParsedColor {
  readonly color: Color;
  /** The file names a colour profile, which is not used. */
  readonly approximate: boolean;
}

export function parseColor(text: string): ParsedColor | undefined {
  const value = text.trim();
  if (value.startsWith("#")) {
    const hex = value.slice(1);
    if (!/^([0-9a-f]{6}|[0-9a-f]{8})$/i.test(hex)) return undefined;
    const [b, g, r, a = 255] = (hex.match(/../g) ?? [])
      .map((pair) => Number.parseInt(pair, 16))
      .reverse();
    return { color: { r, g, b, a: a / 255 }, approximate: false };
  }
  if (/^sc#/i.test(value)) {
    const values = parseNumbers(value.slice(3));
    if (values.length < 3) return undefined;
    const [r, g, b] = values.slice(-3).map(fromLinear);
    const a = values.length > 3 ? Math.max(0, Math.min(1, values[0])) : 1;
    return { color: { r, g, b, a }, approximate: false };
  }
  const profile = /^ContextColor\s+\S+\s+(.*)$/i.exec(value);
  if (!profile) return undefined;
  const [a = 1, ...inks] = parseNumbers(profile[1]);
  const share = (index: number) => Math.max(0, Math.min(1, inks[index] ?? 0));
  let rgb: number[];
  if (inks.length === 3) rgb = inks.map((_, index) => share(index) * 255);
  else if (inks.length === 4) {
    rgb = [0, 1, 2].map((index) => 255 * (1 - share(index)) * (1 - share(3)));
  } else {
    // A single ink. More inks have no common meaning without the profile.
    const gray = 255 * (1 - share(0));
    rgb = [gray, gray, gray];
  }
  const [r, g, b] = rgb;
  return {
    color: { r, g, b, a: Math.max(0, Math.min(1, a)) },
    approximate: true,
  };
}

/** An SVG style arc as curves. The current point is not repeated. */
function createArc(
  from: Point,
  radiusX: number,
  radiusY: number,
  rotation: number,
  isLarge: boolean,
  isClockwise: boolean,
  to: Point,
): PathData {
  let rx = Math.abs(radiusX);
  let ry = Math.abs(radiusY);
  if (from.x === to.x && from.y === to.y) return [];
  if (!rx || !ry) return ["L", to.x, to.y];
  const angle = (rotation * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const halfX = (from.x - to.x) / 2;
  const halfY = (from.y - to.y) / 2;
  const x = cos * halfX + sin * halfY;
  const y = cos * halfY - sin * halfX;
  // An ellipse that is too small to reach both points grows.
  const reach = Math.sqrt((x / rx) ** 2 + (y / ry) ** 2);
  if (reach > 1) {
    rx *= reach;
    ry *= reach;
  }
  const square = (x / rx) ** 2 + (y / ry) ** 2;
  const factor =
    Math.sqrt(Math.max(0, 1 / square - 1)) * (isLarge === isClockwise ? -1 : 1);
  const centerX = (factor * rx * y) / ry;
  const centerY = (-factor * ry * x) / rx;
  const start = Math.atan2((y - centerY) / ry, (x - centerX) / rx);
  const end = Math.atan2((-y - centerY) / ry, (-x - centerX) / rx);
  let sweep = end - start;
  if (isClockwise && sweep < 0) sweep += 2 * Math.PI;
  if (!isClockwise && sweep > 0) sweep -= 2 * Math.PI;
  const curves = arcCurves(centerX, centerY, rx, ry, start, sweep);
  const middleX = (from.x + to.x) / 2;
  const middleY = (from.y + to.y) / 2;
  const output: (PathCommand | number)[] = [];
  for (let index = 0; index < curves.length; index += 1) {
    const item = curves[index];
    if (typeof item === "string") {
      output.push(item);
      continue;
    }
    const next = curves[(index += 1)] as number;
    output.push(
      cos * item - sin * next + middleX,
      sin * item + cos * next + middleY,
    );
  }
  return output;
}

/** Collects absolute lines and curves from any kind of path description. */
export class PathWriter {
  readonly path: (PathCommand | number)[] = [];
  current: Point = { x: 0, y: 0 };
  private start: Point = { x: 0, y: 0 };
  private isOpen = false;

  move(to: Point) {
    this.path.push("M", to.x, to.y);
    this.current = to;
    this.start = to;
    this.isOpen = true;
  }

  private ensureStart() {
    // After a closed shape, drawing goes on from where that shape started.
    if (!this.isOpen) this.move(this.current);
  }

  line(to: Point) {
    this.ensureStart();
    this.path.push("L", to.x, to.y);
    this.current = to;
  }

  curve(first: Point, second: Point, to: Point) {
    this.ensureStart();
    this.path.push("C", first.x, first.y, second.x, second.y, to.x, to.y);
    this.current = to;
  }

  quadratic(control: Point, to: Point) {
    const { current } = this;
    this.curve(
      {
        x: current.x + (2 / 3) * (control.x - current.x),
        y: current.y + (2 / 3) * (control.y - current.y),
      },
      {
        x: to.x + (2 / 3) * (control.x - to.x),
        y: to.y + (2 / 3) * (control.y - to.y),
      },
      to,
    );
  }

  arc(
    radiusX: number,
    radiusY: number,
    rotation: number,
    isLarge: boolean,
    isClockwise: boolean,
    to: Point,
  ) {
    this.ensureStart();
    for (const item of createArc(
      this.current,
      radiusX,
      radiusY,
      rotation,
      isLarge,
      isClockwise,
      to,
    )) {
      this.path.push(item);
    }
    this.current = to;
  }

  close() {
    if (this.isOpen) this.path.push("Z");
    this.current = this.start;
    this.isOpen = false;
  }
}

export interface Shape {
  readonly path: PathData;
  readonly evenOdd: boolean;
}

const argumentCounts: Readonly<Record<string, number>> = {
  M: 2,
  L: 2,
  H: 1,
  V: 1,
  C: 6,
  Q: 4,
  S: 4,
  A: 7,
};

/** Reads the short form of a path, as in "F1 M 0,0 L 10,10 z". */
export function parsePathData(text: string): Shape {
  const writer = new PathWriter();
  const tokens =
    text.match(/[a-z]|[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? [];
  let evenOdd = true;
  let index = 0;
  let command = "";
  let handle: Point | undefined;
  while (index < tokens.length) {
    if (/[a-z]/i.test(tokens[index][0])) {
      command = tokens[index];
      index += 1;
      if (command === "z" || command === "Z") {
        writer.close();
        handle = undefined;
        continue;
      }
    } else if (command === "M") command = "L";
    else if (command === "m") command = "l";
    const name = command.toUpperCase();
    if (name === "F") {
      evenOdd = tokens[index] !== "1";
      index += 1;
      command = "";
      continue;
    }
    const count = argumentCounts[name];
    const values = tokens.slice(index, index + (count ?? 0)).map(Number);
    // What follows a mistake cannot be trusted, so the path ends there.
    if (!count || values.length < count || values.some(Number.isNaN)) break;
    index += count;
    const { current } = writer;
    const origin = command === name ? { x: 0, y: 0 } : current;
    const point = (at: number): Point => ({
      x: origin.x + values[at],
      y: origin.y + values[at + 1],
    });
    let nextHandle: Point | undefined;
    if (name === "M") writer.move(point(0));
    else if (name === "L") writer.line(point(0));
    else if (name === "H") {
      writer.line({ x: origin.x + values[0], y: current.y });
    } else if (name === "V") {
      writer.line({ x: current.x, y: origin.y + values[0] });
    } else if (name === "C") {
      nextHandle = point(2);
      writer.curve(point(0), nextHandle, point(4));
    } else if (name === "S") {
      const first = handle
        ? { x: 2 * current.x - handle.x, y: 2 * current.y - handle.y }
        : current;
      nextHandle = point(0);
      writer.curve(first, nextHandle, point(2));
    } else if (name === "Q") writer.quadratic(point(0), point(2));
    else {
      writer.arc(
        values[0],
        values[1],
        values[2],
        values[3] !== 0,
        values[4] !== 0,
        point(5),
      );
    }
    handle = nextHandle;
  }
  return { path: writer.path, evenOdd };
}

export interface GlyphItem {
  /** The characters that this glyph stands for. Empty inside a cluster. */
  readonly text: string;
  /** Missing when the font has to look the character up. */
  readonly glyph?: number;
  /** In hundredths of the font size. Missing when the font decides. */
  readonly advance?: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

/** Combines the text of a run with its list of glyph numbers and distances. */
export function parseGlyphs(unicode: string, indices: string): GlyphItem[] {
  // Text that starts with a brace is marked, because braces are commands.
  const text = unicode.startsWith("{}") ? unicode.slice(2) : unicode;
  const output: GlyphItem[] = [];
  let position = 0;
  /** Takes one character, which may need two code units. */
  const takeCharacter = () => {
    const code = text.codePointAt(position);
    if (code === undefined) return "";
    const character = String.fromCodePoint(code);
    position += character.length;
    return character;
  };
  const entries = indices.trim() ? indices.split(";") : [];
  if (entries.at(-1)?.trim() === "") entries.pop();
  let glyphsLeft = 0;
  for (const entry of entries) {
    const match = /^\s*(?:\(\s*(\d+)\s*(?::\s*(\d+)\s*)?\))?\s*(\d+)?/.exec(
      entry,
    );
    let characters: string;
    if (match?.[1]) {
      const units = Number(match[1]);
      characters = text.slice(position, position + units);
      position += units;
      glyphsLeft = Number(match[2] ?? 1) - 1;
    } else if (glyphsLeft > 0) {
      characters = "";
      glyphsLeft -= 1;
    } else characters = takeCharacter();
    const [advance, offsetX, offsetY] = entry
      .split(",")
      .slice(1)
      .map((value) => (value.trim() ? Number(value) : Number.NaN));
    output.push({
      text: characters,
      glyph: match?.[3] === undefined ? undefined : Number(match[3]),
      advance: Number.isFinite(advance) ? advance : undefined,
      offsetX: Number.isFinite(offsetX) ? offsetX : 0,
      offsetY: Number.isFinite(offsetY) ? offsetY : 0,
    });
  }
  while (position < text.length) {
    output.push({ text: takeCharacter(), offsetX: 0, offsetY: 0 });
  }
  return output;
}
