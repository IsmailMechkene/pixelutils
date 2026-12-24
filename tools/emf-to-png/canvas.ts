import {
  isEncoded,
  type Blend,
  type Clip,
  type Color,
  type Drawing,
  type EncodedImage,
  type ImageOperation,
  type Operation,
  type Paint,
  type PathOperation,
  type Picture,
  type Raster,
  type Stroke,
  type TextOperation,
} from "./drawing";
import { getFontHeights, getFontStack } from "./fonts";
import {
  getScale,
  invert,
  multiply,
  rectPath,
  transformPath,
  type Matrix,
  type PathData,
} from "./geometry";

export type Context2D =
  CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface DecodedPicture {
  readonly source: CanvasImageSource;
  readonly width: number;
  readonly height: number;
}

/** What differs between a page, a worker and a test. */
export interface PictureLoader {
  readonly fromRaster: (raster: Raster) => DecodedPicture | undefined;
  readonly fromFile: (
    image: EncodedImage,
  ) => Promise<DecodedPicture | undefined>;
}

export interface RenderOptions {
  readonly width: number;
  readonly height: number;
  /** A CSS colour, or nothing for a transparent picture. */
  readonly background?: string;
  readonly loader: PictureLoader;
  /** Gives the page time to respond. Returns false to stop. */
  readonly pause?: () => Promise<boolean>;
}

export function toCss({ r, g, b, a }: Color): string {
  const channel = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value)));
  return `rgba(${channel(r)}, ${channel(g)}, ${channel(b)}, ${Math.round(a * 1000) / 1000})`;
}

/**
 * Makes the colour that changes nothing transparent: white when darkening,
 * black otherwise. Without this it would show on a transparent background.
 */
export function dropNeutralColor(raster: Raster, blend: Blend): Raster {
  if (blend === "normal") return raster;
  const neutral = blend === "multiply" ? 255 : 0;
  const data = raster.data.slice();
  for (let at = 0; at < data.length; at += 4) {
    if (
      data[at] === neutral &&
      data[at + 1] === neutral &&
      data[at + 2] === neutral
    ) {
      data[at + 3] = 0;
    }
  }
  return { ...raster, data };
}

/** Whole pixels, so that neighbouring areas meet without a gap. */
function snap(from: number, to: number): readonly [number, number] {
  const start = Math.round(from);
  return [start, Math.max(start + 1, Math.round(to))];
}

const rectCommands = "MLLLZ";

/**
 * Moves the sides of upright rectangles to whole pixels. Many programs build
 * colour gradients from narrow stripes, and soft edges would show between
 * them. Returns nothing for any other shape.
 */
export function snapRects(path: PathData, base: Matrix): PathData | undefined {
  const [a, b, c, d, e, f] = base;
  if (path.length === 0 || b !== 0 || c !== 0) return undefined;
  const output: (string | number)[] = [];
  for (let start = 0; start < path.length; start += 13) {
    if (start > 13 * 5000) return undefined;
    // Some programs repeat the first corner before closing the shape.
    if (
      path[start + 12] === "L" &&
      path[start + 13] === path[start + 1] &&
      path[start + 14] === path[start + 2]
    ) {
      path = [...path.slice(0, start + 12), ...path.slice(start + 15)];
    }
    if (
      [0, 3, 6, 9, 12].some(
        (at, index) => path[start + at] !== rectCommands[index],
      )
    ) {
      return undefined;
    }
    const [x1, y1, x2, y2, x3, y3, x4, y4] = [1, 2, 4, 5, 7, 8, 10, 11].map(
      (at) => path[start + at] as number,
    );
    const isUpright =
      (y1 === y2 && x2 === x3 && y3 === y4 && x4 === x1) ||
      (x1 === x2 && y2 === y3 && x3 === x4 && y4 === y1);
    if (!isUpright) return undefined;
    const [left, right] = snap(
      Math.min(x1 * a, x3 * a) + e,
      Math.max(x1 * a, x3 * a) + e,
    );
    const [top, bottom] = snap(
      Math.min(y1 * d, y3 * d) + f,
      Math.max(y1 * d, y3 * d) + f,
    );
    for (const item of rectPath(
      (left - e) / a,
      (top - f) / d,
      (right - e) / a,
      (bottom - f) / d,
    )) {
      output.push(item);
    }
  }
  return output as PathData;
}

const complexScript =
  /[\u0590-\u08ff\u0900-\u0dff\u0e00-\u0fff\u1780-\u17ff\ufb1d-\ufdff\ufe70-\ufeff]/;

/** Whether letters change shape together, so they must be drawn as one. */
export function isComplexText(text: string): boolean {
  return complexScript.test(text);
}

const fontPixels = 100;

class CanvasPainter {
  private clip?: Clip;
  /** Picture units for each output pixel. */
  private readonly pixel: number;

  constructor(
    private readonly context: Context2D,
    private readonly base: Matrix,
    private readonly cssPixel: number,
    private readonly pictures: ReadonlyMap<Picture, DecodedPicture>,
    private readonly loader: PictureLoader,
  ) {
    this.pixel = 1 / (getScale(base) || 1);
  }

  finish() {
    if (this.clip) this.context.restore();
    this.clip = undefined;
  }

  private setMatrix(matrix: Matrix) {
    this.context.setTransform(...matrix);
  }

  private trace(path: PathData) {
    const { context } = this;
    context.beginPath();
    for (let index = 0; index < path.length; index += 1) {
      const command = path[index];
      const at = (offset: number) => path[index + offset] as number;
      if (command === "M") {
        context.moveTo(at(1), at(2));
        index += 2;
      } else if (command === "L") {
        context.lineTo(at(1), at(2));
        index += 2;
      } else if (command === "C") {
        context.bezierCurveTo(at(1), at(2), at(3), at(4), at(5), at(6));
        index += 6;
      } else context.closePath();
    }
  }

  private setClip(clip: Clip) {
    if (clip === this.clip) return;
    const { context } = this;
    if (this.clip) context.restore();
    context.save();
    this.clip = clip;
    this.setMatrix(this.base);
    for (const item of clip) {
      this.trace(snapRects(item.path, this.base) ?? item.path);
      context.clip(item.evenOdd ? "evenodd" : "nonzero");
    }
  }

  private getStyle(paint: Paint, blend: Blend = "normal") {
    const { context } = this;
    if (paint.type === "solid") return toCss(paint.color);
    if (paint.type === "linear") {
      const { x1, y1, x2, y2 } = paint;
      const gradient = context.createLinearGradient(x1, y1, x2, y2);
      for (const stop of paint.stops) {
        gradient.addColorStop(
          Math.max(0, Math.min(1, stop.offset)),
          toCss(stop.color),
        );
      }
      return gradient;
    }
    const picture =
      blend !== "normal" && !isEncoded(paint.image)
        ? this.loader.fromRaster(dropNeutralColor(paint.image, blend))
        : this.pictures.get(paint.image);
    const pattern = picture && context.createPattern(picture.source, "repeat");
    if (!pattern) return undefined;
    const [a, b, c, d, e, f] = paint.matrix;
    pattern.setTransform({ a, b, c, d, e, f });
    context.imageSmoothingEnabled = paint.smooth;
    return pattern;
  }

  draw(operation: Operation) {
    this.setClip(operation.clip);
    if (operation.type === "path") this.drawPath(operation);
    else if (operation.type === "text") this.drawText(operation);
    else if (operation.type === "image") this.drawImage(operation);
    else {
      const matrix = multiply(operation.matrix, this.base);
      const nested = new CanvasPainter(
        this.context,
        matrix,
        this.cssPixel / (getScale(operation.matrix) || 1),
        this.pictures,
        this.loader,
      );
      for (const item of operation.operations) nested.draw(item);
      nested.finish();
    }
  }

  private drawPath(operation: PathOperation) {
    const { context } = this;
    const { path, fill, stroke, evenOdd, blend } = operation;
    context.globalCompositeOperation =
      blend === "normal" ? "source-over" : blend;
    this.setMatrix(this.base);
    this.trace((!stroke && snapRects(path, this.base)) || path);
    const style = fill && this.getStyle(fill, blend);
    if (style) {
      context.fillStyle = style;
      context.fill(evenOdd ? "evenodd" : "nonzero");
    }
    if (stroke) this.drawStroke(path, stroke);
    context.globalCompositeOperation = "source-over";
    context.imageSmoothingEnabled = true;
  }

  /** Strokes the path that was traced last. */
  private drawStroke(path: PathData, stroke: Stroke) {
    const { context } = this;
    const style = this.getStyle(stroke.paint);
    if (!style) return;
    let { width } = stroke;
    const { matrix } = stroke;
    const back = matrix && invert(matrix);
    if (matrix && back && stroke.paint.type === "solid") {
      if (width * getScale(matrix) >= this.pixel) {
        this.setMatrix(multiply(matrix, this.base));
        this.trace(transformPath(path, back));
      } else width = 0;
    } else if (matrix) width *= getScale(matrix);
    if (width === 0) width = Math.max(this.cssPixel, this.pixel);
    else if (!matrix) width = Math.max(width, this.pixel);
    context.strokeStyle = style;
    context.lineWidth = width;
    context.lineCap = stroke.cap;
    context.lineJoin = stroke.join;
    context.miterLimit = stroke.miterLimit;
    context.setLineDash([...stroke.dash]);
    context.lineDashOffset = stroke.dashOffset ?? 0;
    context.stroke();
  }

  private drawText(operation: TextOperation) {
    const { context } = this;
    const { font, cells, positions } = operation;
    if (font.size <= 0) return;
    const scale = font.size / fontPixels;
    const matrix = multiply(
      multiply([scale, 0, 0, scale, 0, 0], operation.matrix),
      this.base,
    );
    context.font = `${font.italic ? "italic " : ""}${Math.max(1, Math.min(1000, font.weight))} ${fontPixels}px ${getFontStack(font.family)}`;
    context.fillStyle = toCss(operation.color);
    context.textBaseline = "alphabetic";
    context.textAlign = operation.align;
    const text = cells.join("");
    this.setMatrix(matrix);
    let start = 0;
    let width = 0;
    if (positions) {
      const total = (operation.width ?? 0) / scale;
      const first = positions[0] / scale;
      start = first;
      width = total;
      const natural = context.measureText(text).width || 1;
      if (isComplexText(text)) {
        const stretch = total ? Math.max(0.5, Math.min(2, total / natural)) : 1;
        this.setMatrix(multiply([stretch, 0, 0, 1, first, 0], matrix));
        context.fillText(text, 0, 0);
        this.setMatrix(matrix);
      } else {
        // A font that is wider than the missing original is made narrower.
        const squeeze =
          total > 0 && natural > total * 1.05
            ? Math.max(0.6, total / natural)
            : 1;
        cells.forEach((cell, index) => {
          if (!cell.trim()) return;
          const x = positions[index] / scale;
          if (squeeze < 1) {
            this.setMatrix(multiply([squeeze, 0, 0, 1, x, 0], matrix));
            context.fillText(cell, 0, 0);
          } else context.fillText(cell, x, 0);
        });
        this.setMatrix(matrix);
      }
    } else {
      width = context.measureText(text).width;
      start =
        operation.align === "left"
          ? 0
          : operation.align === "right"
            ? -width
            : -width / 2;
      if (operation.background) {
        const { ascent, descent } = getFontHeights(font.family);
        context.fillStyle = toCss(operation.background);
        context.fillRect(
          start,
          -ascent * fontPixels,
          width,
          (ascent + descent) * fontPixels,
        );
        context.fillStyle = toCss(operation.color);
      }
      context.fillText(text, 0, 0);
    }
    const thickness = fontPixels * 0.07;
    if (font.underline) {
      context.fillRect(start, fontPixels * 0.1, width, thickness);
    }
    if (font.strikeout) {
      const middle = getFontHeights(font.family).ascent * fontPixels * 0.29;
      context.fillRect(start, -middle, width, thickness);
    }
  }

  private drawImage(operation: ImageOperation) {
    const { context } = this;
    const { image, blend } = operation;
    const picture =
      blend !== "normal" && !isEncoded(image)
        ? this.loader.fromRaster(dropNeutralColor(image, blend))
        : this.pictures.get(image);
    if (!picture) return;
    let source = operation.source ?? {
      x: 0,
      y: 0,
      width: picture.width,
      height: picture.height,
    };
    let matrix = multiply(operation.matrix, this.base);
    if (source.width < 0) {
      source = {
        ...source,
        x: source.x + source.width,
        width: -source.width,
      };
      matrix = multiply([-1, 0, 0, 1, 1, 0], matrix);
    }
    if (source.height < 0) {
      source = {
        ...source,
        y: source.y + source.height,
        height: -source.height,
      };
      matrix = multiply([1, 0, 0, -1, 0, 1], matrix);
    }
    if (!source.width || !source.height) return;
    if (matrix[1] === 0 && matrix[2] === 0) {
      const [a, , , d, e, f] = matrix;
      const [left, right] = snap(Math.min(e, e + a), Math.max(e, e + a));
      const [top, bottom] = snap(Math.min(f, f + d), Math.max(f, f + d));
      matrix = [
        a < 0 ? left - right : right - left,
        0,
        0,
        d < 0 ? top - bottom : bottom - top,
        a < 0 ? right : left,
        d < 0 ? bottom : top,
      ];
    }
    this.setMatrix(matrix);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.globalAlpha = operation.opacity;
    context.globalCompositeOperation =
      blend === "normal" ? "source-over" : blend;
    context.drawImage(
      picture.source,
      source.x,
      source.y,
      source.width,
      source.height,
      0,
      0,
      1,
      1,
    );
    context.globalCompositeOperation = "source-over";
    context.globalAlpha = 1;
  }
}

/** All images of a drawing, those in patterns and in nested pictures too. */
export function collectPictures(
  operations: readonly Operation[],
  found = new Set<Picture>(),
): Set<Picture> {
  for (const operation of operations) {
    if (operation.type === "image") found.add(operation.image);
    else if (operation.type === "group") {
      collectPictures(operation.operations, found);
    } else if (operation.type === "path") {
      for (const paint of [operation.fill, operation.stroke?.paint]) {
        if (paint?.type === "pattern") found.add(paint.image);
      }
    }
  }
  return found;
}

export async function loadPictures(
  drawing: Drawing,
  loader: PictureLoader,
): Promise<{
  pictures: Map<Picture, DecodedPicture>;
  hasBrokenPicture: boolean;
}> {
  const pictures = new Map<Picture, DecodedPicture>();
  let hasBrokenPicture = false;
  for (const picture of collectPictures(drawing.operations)) {
    const decoded = isEncoded(picture)
      ? await loader.fromFile(picture)
      : loader.fromRaster(picture);
    if (decoded) pictures.set(picture, decoded);
    else hasBrokenPicture = true;
  }
  return { pictures, hasBrokenPicture };
}

/** Draws a picture. Returns false when it was stopped halfway. */
export async function renderDrawing(
  context: Context2D,
  drawing: Drawing,
  { width, height, background, loader, pause }: RenderOptions,
): Promise<{ finished: boolean; hasBrokenPicture: boolean }> {
  const { view } = drawing;
  const { pictures, hasBrokenPicture } = await loadPictures(drawing, loader);
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(0, 0, width, height);
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);
  }
  const scaleX = width / view.width;
  const scaleY = height / view.height;
  const base: Matrix = [
    scaleX,
    0,
    0,
    scaleY,
    -view.x * scaleX,
    -view.y * scaleY,
  ];
  const painter = new CanvasPainter(
    context,
    base,
    view.width / drawing.width,
    pictures,
    loader,
  );
  let count = 0;
  for (const operation of drawing.operations) {
    painter.draw(operation);
    count += 1;
    if (pause && count % 500 === 0 && !(await pause())) {
      return { finished: false, hasBrokenPicture };
    }
  }
  painter.finish();
  return { finished: true, hasBrokenPicture };
}
