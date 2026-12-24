import {
  getPathBox,
  transform,
  type Box,
  type Matrix,
  type PathData,
} from "./geometry";

/** Pixels as red, green, blue, alpha. */
export interface Raster {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray<ArrayBuffer>;
}

/** A JPEG, PNG or GIF kept as it is, for the browser to decode. */
export interface EncodedImage {
  readonly mimeType: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

export type Picture = Raster | EncodedImage;

export function isEncoded(picture: Picture): picture is EncodedImage {
  return "mimeType" in picture;
}

export interface Color {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  /** 0 is invisible, 1 is solid. */
  readonly a: number;
}

export interface GradientStop {
  readonly offset: number;
  readonly color: Color;
}

export type Paint =
  | { readonly type: "solid"; readonly color: Color }
  | {
      readonly type: "linear";
      readonly x1: number;
      readonly y1: number;
      readonly x2: number;
      readonly y2: number;
      readonly stops: readonly GradientStop[];
    }
  | {
      /** A tile repeated in both directions. The matrix places its pixels. */
      readonly type: "pattern";
      readonly image: Picture;
      readonly matrix: Matrix;
      readonly smooth: boolean;
    };

export interface Stroke {
  readonly paint: Paint;
  /** In picture units. 0 means as thin as visible. */
  readonly width: number;
  /** Lengths of dashes and gaps, in the unit of the width. */
  readonly dash: readonly number[];
  readonly dashOffset?: number;
  readonly cap: "butt" | "round" | "square";
  readonly join: "miter" | "round" | "bevel";
  readonly miterLimit: number;
  /** Set when the pen is wider in one direction than in the other. */
  readonly matrix?: Matrix;
}

export interface ClipPath {
  readonly path: PathData;
  readonly evenOdd: boolean;
}

/** What is visible lies inside every path of the list. */
export type Clip = readonly ClipPath[];

export type Blend = "normal" | "multiply" | "lighten" | "difference";

export interface TextFont {
  readonly family: string;
  /** Em height in text units. */
  readonly size: number;
  readonly weight: number;
  readonly italic: boolean;
  readonly underline: boolean;
  readonly strikeout: boolean;
}

export interface PathOperation {
  readonly type: "path";
  readonly path: PathData;
  readonly fill?: Paint;
  readonly evenOdd: boolean;
  readonly stroke?: Stroke;
  readonly clip: Clip;
  readonly blend: Blend;
}

export interface TextOperation {
  readonly type: "text";
  /** One entry for each character cell. */
  readonly cells: readonly string[];
  /** Where each cell starts on the baseline. Missing when the font decides. */
  readonly positions?: readonly number[];
  /** Total advance, when the file gives it. */
  readonly width?: number;
  readonly align: "left" | "center" | "right";
  /** Paper colour behind text whose width only the font knows. */
  readonly background?: Color;
  readonly font: TextFont;
  readonly color: Color;
  /** From text units, with the baseline on y = 0, to picture units. */
  readonly matrix: Matrix;
  readonly clip: Clip;
}

export interface ImageOperation {
  readonly type: "image";
  readonly image: Picture;
  /** The part of the image to draw, in its own pixels. */
  readonly source?: Box;
  /** Maps the unit square to the place in the picture. */
  readonly matrix: Matrix;
  readonly opacity: number;
  readonly clip: Clip;
  readonly blend: Blend;
}

export interface GroupOperation {
  readonly type: "group";
  readonly operations: readonly Operation[];
  readonly matrix: Matrix;
  readonly clip: Clip;
}

export type Operation =
  PathOperation | TextOperation | ImageOperation | GroupOperation;

export interface Drawing {
  /** The visible part, in picture units. */
  readonly view: Box;
  /** Size on screen at 100 percent, in CSS pixels. */
  readonly width: number;
  readonly height: number;
  readonly operations: readonly Operation[];
  /** What could not be drawn, in words for the reader. */
  readonly missing: readonly string[];
}

export type MetafileProblem =
  "not-metafile" | "damaged" | "empty" | "too-complex" | "too-large";

export class MetafileError extends Error {
  constructor(readonly problem: MetafileProblem) {
    super(`Metafile problem: ${problem}`);
    this.name = "MetafileError";
  }
}

const maxOperations = 400_000;
const maxPathItems = 12_000_000;
const maxPixels = 120_000_000;

/** What nested pictures share, so nesting cannot get round the limits. */
export interface Budget {
  operations: number;
  pathItems: number;
  pixels: number;
}

export function createBudget(): Budget {
  return {
    operations: maxOperations,
    pathItems: maxPathItems,
    pixels: maxPixels,
  };
}

/** Counts the pixels of an image before memory is set aside for it. */
export function spendPixels(budget: Budget, pixels: number) {
  budget.pixels -= pixels;
  if (budget.pixels < 0) throw new MetafileError("too-complex");
}

function isSameMatrix(first: Matrix, second: Matrix) {
  return first.every((value, index) => Math.abs(value - second[index]) < 0.01);
}

/** Colour from the paint image, visible where the mask is black. */
function combineMask(
  mask: Raster,
  maskSource: Box,
  paint: Raster,
  paintSource: Box,
): Raster {
  const width = Math.max(1, Math.round(Math.abs(paintSource.width)));
  const height = Math.max(1, Math.round(Math.abs(paintSource.height)));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const paintY = Math.floor(paintSource.y + y);
    const maskY = Math.floor(
      maskSource.y + ((y + 0.5) / height) * maskSource.height,
    );
    for (let x = 0; x < width; x += 1) {
      const paintX = Math.floor(paintSource.x + x);
      const maskX = Math.floor(
        maskSource.x + ((x + 0.5) / width) * maskSource.width,
      );
      if (
        paintX < 0 ||
        paintY < 0 ||
        maskX < 0 ||
        maskY < 0 ||
        paintX >= paint.width ||
        paintY >= paint.height ||
        maskX >= mask.width ||
        maskY >= mask.height
      ) {
        continue;
      }
      const from = (paintY * paint.width + paintX) * 4;
      const to = (y * width + x) * 4;
      const at = (maskY * mask.width + maskX) * 4;
      data[to] = paint.data[from];
      data[to + 1] = paint.data[from + 1];
      data[to + 2] = paint.data[from + 2];
      data[to + 3] =
        255 - Math.max(mask.data[at], mask.data[at + 1], mask.data[at + 2]);
    }
  }
  return { width, height, data };
}

function getFullSource(image: Raster): Box {
  return { x: 0, y: 0, width: image.width, height: image.height };
}

/** Collects the drawing commands of one metafile. */
export class DrawingBuilder {
  readonly operations: Operation[] = [];
  readonly missing: Set<string>;
  private lineEnd?: { x: number; y: number; operation: PathOperation };

  constructor(
    readonly budget: Budget = createBudget(),
    missing = new Set<string>(),
  ) {
    this.missing = missing;
  }

  add(operation: Operation) {
    this.budget.operations -= 1;
    if (operation.type === "path") {
      if (operation.path.length === 0) return;
      if (!operation.fill && !operation.stroke) return;
      this.budget.pathItems -= operation.path.length;
    }
    if (this.budget.operations < 0 || this.budget.pathItems < 0) {
      throw new MetafileError("too-complex");
    }
    this.lineEnd = undefined;
    if (operation.type === "image" && this.mergeMask(operation)) return;
    this.operations.push(operation);
  }

  /** Joins single lines drawn one after the other, so that dashes go on. */
  addLine(
    from: { x: number; y: number },
    to: { x: number; y: number },
    operation: Omit<PathOperation, "path" | "type">,
  ) {
    const last = this.lineEnd;
    if (
      last &&
      last.x === from.x &&
      last.y === from.y &&
      last.operation.stroke === operation.stroke &&
      last.operation.clip === operation.clip &&
      last.operation.blend === operation.blend
    ) {
      this.budget.pathItems -= 3;
      if (this.budget.pathItems < 0) throw new MetafileError("too-complex");
      (last.operation.path as (string | number)[]).push("L", to.x, to.y);
    } else {
      this.add({
        ...operation,
        type: "path",
        path: ["M", from.x, from.y, "L", to.x, to.y],
      });
    }
    const latest = this.operations.at(-1);
    if (latest?.type === "path" && operation.stroke) {
      this.lineEnd = { x: to.x, y: to.y, operation: latest };
    }
  }

  /**
   * Old programs draw a picture with holes in two steps: a black shape on
   * white, then the colours on top. Together they are one transparent image.
   */
  private mergeMask(paint: ImageOperation) {
    if (paint.blend !== "lighten" && paint.blend !== "difference") return false;
    const mask = this.operations.at(-1);
    if (
      mask?.type !== "image" ||
      mask.blend !== "multiply" ||
      mask.clip !== paint.clip ||
      isEncoded(mask.image) ||
      isEncoded(paint.image) ||
      !isSameMatrix(mask.matrix, paint.matrix)
    ) {
      return false;
    }
    const before = this.operations.at(-2);
    const maskSource = mask.source ?? getFullSource(mask.image);
    const source = paint.source ?? getFullSource(paint.image);
    spendPixels(
      this.budget,
      Math.abs(Math.round(source.width) * Math.round(source.height)) || 0,
    );
    const image = combineMask(mask.image, maskSource, paint.image, source);
    this.operations.pop();
    // The same picture inverted before and after the mask cancels itself out.
    if (
      paint.blend === "difference" &&
      before?.type === "image" &&
      before.blend === "difference" &&
      isSameMatrix(before.matrix, paint.matrix)
    ) {
      this.operations.pop();
    }
    this.operations.push({
      ...paint,
      image,
      source: undefined,
      blend: "normal",
    });
    return true;
  }
}

/** The area that the operations cover, without line widths. */
export function getOperationsBox(operations: readonly Operation[]) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  const include = (x: number, y: number) => {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  };
  const includeCorners = (matrix: Matrix, box: Box) => {
    for (const x of [box.x, box.x + box.width]) {
      for (const y of [box.y, box.y + box.height]) {
        const point = transform(matrix, x, y);
        include(point.x, point.y);
      }
    }
  };
  for (const operation of operations) {
    if (operation.type === "path") {
      const box = getPathBox(operation.path);
      if (!box) continue;
      include(box.x, box.y);
      include(box.x + box.width, box.y + box.height);
    } else if (operation.type === "text") {
      const size = operation.font.size;
      const width =
        operation.width ?? operation.cells.join("").length * size * 0.6;
      const x =
        operation.align === "left"
          ? 0
          : operation.align === "right"
            ? -width
            : -width / 2;
      includeCorners(operation.matrix, {
        x,
        y: -size,
        width,
        height: size * 1.25,
      });
    } else if (operation.type === "image") {
      includeCorners(operation.matrix, { x: 0, y: 0, width: 1, height: 1 });
    } else {
      const box = getOperationsBox(operation.operations);
      if (box) includeCorners(operation.matrix, box);
    }
  }
  return left <= right && top <= bottom
    ? { x: left, y: top, width: right - left, height: bottom - top }
    : undefined;
}

export type Spread = "pad" | "repeat" | "reflect";

/**
 * Writes repeated colours of a gradient out as more stops, because neither
 * canvas nor PDF can repeat them. Returns the new range as well.
 */
export function spreadStops(
  stops: readonly GradientStop[],
  spread: Spread,
  from: number,
  to: number,
): { stops: GradientStop[]; from: number; to: number } {
  if (spread === "pad" || stops.length < 2 || (from >= 0 && to <= 1)) {
    return { stops: [...stops], from: 0, to: 1 };
  }
  const middle = Math.floor((from + to) / 2);
  const first = Math.max(Math.floor(from), middle - 100);
  const last = Math.min(Math.ceil(to), middle + 100, first + 200);
  const output: GradientStop[] = [];
  for (let round = first; round < last; round += 1) {
    const reversed = spread === "reflect" && Math.abs(round % 2) === 1;
    const items = reversed ? [...stops].reverse() : stops;
    for (const stop of items) {
      const offset = reversed ? 1 - stop.offset : stop.offset;
      output.push({
        offset: (round + offset - first) / (last - first),
        color: stop.color,
      });
    }
  }
  return { stops: output, from: first, to: last };
}
