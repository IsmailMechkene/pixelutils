import { createHatch, recolorMono } from "./dib";
import {
  isEncoded,
  type Blend,
  type Clip,
  type Color,
  type DrawingBuilder,
  type Paint,
  type Picture,
  type Stroke,
} from "./drawing";
import {
  decodeSymbol,
  getFontHeights,
  isSymbolFamily,
  normalizeFamily,
} from "./fonts";
import {
  arcCurves,
  getScale,
  identity,
  isUniform,
  multiply,
  rectPath,
  transform,
  transformPath,
  type Box,
  type Matrix,
  type PathData,
  type Point,
} from "./geometry";

export interface Pen {
  readonly style: number;
  readonly width: number;
  readonly color: Color;
  readonly dash?: readonly number[];
  /** Made for the screen: always one pixel, whatever the zoom. */
  readonly cosmetic: boolean;
  /** Dashes of simple pens exist only for lines of one pixel. */
  readonly solidWhenWide?: boolean;
}

export type Brush =
  | { readonly type: "none" }
  | { readonly type: "solid"; readonly color: Color }
  | { readonly type: "hatch"; readonly color: Color; readonly style: number }
  | {
      readonly type: "pattern";
      readonly image: Picture;
      /** Two-colour patterns take the text and background colours. */
      readonly mono: boolean;
    };

export interface Font {
  readonly height: number;
  readonly width: number;
  /** In tenths of a degree, counter-clockwise. */
  readonly escapement: number;
  readonly weight: number;
  readonly italic: boolean;
  readonly underline: boolean;
  readonly strikeout: boolean;
  readonly charset: number;
  readonly family: string;
}

export const black: Color = { r: 0, g: 0, b: 0, a: 1 };
export const white: Color = { r: 255, g: 255, b: 255, a: 1 };

export const defaultFont: Font = {
  height: -13,
  width: 0,
  escapement: 0,
  weight: 400,
  italic: false,
  underline: false,
  strikeout: false,
  charset: 0,
  family: "Arial",
};

export function readColor(value: number): Color {
  return {
    r: value & 255,
    g: (value >> 8) & 255,
    b: (value >> 16) & 255,
    a: 1,
  };
}

interface State {
  mapMode: number;
  windowOrigin: Point;
  windowSize: Point;
  viewportOrigin: Point;
  viewportSize: Point;
  world: Matrix;
  pen: Pen;
  brush: Brush;
  font: Font;
  textColor: Color;
  backColor: Color;
  opaque: boolean;
  textAlign: number;
  charExtra: number;
  evenOdd: boolean;
  rop2: number;
  position: Point;
  clip: Clip;
  miterLimit: number;
  clockwise: boolean;
  brushOrigin: Point;
}

export interface DeviceInfo {
  /** Pixels for each millimetre of the device the picture was made for. */
  readonly dotsPerMm: Point;
  /** Picture units for each CSS pixel. Patterns keep their size on screen. */
  readonly cssPixel: number;
  readonly viewportSize: Point;
}

/** Millimetres for each unit in the mapping modes with a fixed scale. */
const unitLengths: Readonly<Record<number, number>> = {
  2: 0.1,
  3: 0.01,
  4: 0.254,
  5: 0.0254,
  6: 25.4 / 1440,
};

const dashPatterns: Readonly<Record<number, readonly number[]>> = {
  1: [3, 1],
  2: [1, 1],
  3: [3, 1, 1, 1],
  4: [3, 1, 1, 1, 1, 1],
};

/** The same for lines of one pixel, in pixels. */
const thinDashPatterns: Readonly<Record<number, readonly number[]>> = {
  1: [18, 6],
  2: [3, 3],
  3: [9, 6, 3, 6],
  4: [9, 3, 3, 3, 3, 3],
};

const everything = 1e7;

/** How a drawing mode combines the pen with what is already there. */
const blendByRop2: Readonly<Record<number, Blend>> = {
  7: "difference",
  9: "multiply",
  15: "lighten",
};

/** Plays drawing commands the way a Windows device context does. */
export class DeviceContext {
  state: State;
  private readonly saved: State[] = [];
  /** Collects shapes between BeginPath and EndPath, in picture units. */
  path?: (string | number)[];
  private pathOpen = false;
  private figureStart?: Point;
  private matrixCache?: Matrix;

  constructor(
    readonly builder: DrawingBuilder,
    readonly device: DeviceInfo,
    private readonly ignoresFixedModes = false,
  ) {
    this.state = {
      mapMode: 1,
      windowOrigin: { x: 0, y: 0 },
      windowSize: { x: 1, y: 1 },
      viewportOrigin: { x: 0, y: 0 },
      viewportSize: { x: 1, y: 1 },
      world: identity,
      pen: { style: 0, width: 0, color: black, cosmetic: true },
      brush: { type: "solid", color: white },
      font: defaultFont,
      textColor: black,
      backColor: white,
      opaque: true,
      textAlign: 0,
      charExtra: 0,
      evenOdd: true,
      rop2: 13,
      position: { x: 0, y: 0 },
      clip: [],
      miterLimit: 10,
      clockwise: false,
      brushOrigin: { x: 0, y: 0 },
    };
  }

  update(change: Partial<State>) {
    this.state = { ...this.state, ...change };
    this.matrixCache = undefined;
  }

  save() {
    if (this.saved.length < 1000) this.saved.push(this.state);
  }

  /** Negative numbers count back from the latest state. */
  restore(level: number) {
    const index = level < 0 ? this.saved.length + level : level - 1;
    const state = this.saved[index];
    if (!state) return;
    this.saved.length = index;
    this.state = state;
    this.matrixCache = undefined;
  }

  setMapMode(mapMode: number) {
    if (this.ignoresFixedModes && mapMode < 7) return;
    if (mapMode === 7 && this.state.mapMode !== 7) {
      const { dotsPerMm, viewportSize } = this.device;
      this.update({
        windowSize: {
          x: (viewportSize.x / dotsPerMm.x) * 10,
          y: (viewportSize.y / dotsPerMm.y) * 10,
        },
        viewportSize: { x: viewportSize.x, y: -viewportSize.y },
      });
    }
    this.update({ mapMode });
  }

  get matrix(): Matrix {
    this.matrixCache ??= multiply(this.state.world, this.getPageMatrix());
    return this.matrixCache;
  }

  private getPageMatrix(): Matrix {
    const { mapMode, windowOrigin, windowSize, viewportOrigin, viewportSize } =
      this.state;
    let scaleX = 1;
    let scaleY = 1;
    const length = unitLengths[mapMode];
    if (length) {
      scaleX = length * this.device.dotsPerMm.x;
      scaleY = -length * this.device.dotsPerMm.y;
    } else if (mapMode >= 7) {
      scaleX = viewportSize.x / (windowSize.x || 1);
      scaleY = viewportSize.y / (windowSize.y || 1);
      if (mapMode === 7) {
        const smaller = Math.min(Math.abs(scaleX), Math.abs(scaleY));
        scaleX = Math.sign(scaleX) * smaller;
        scaleY = Math.sign(scaleY) * smaller;
      }
    }
    return [
      scaleX,
      0,
      0,
      scaleY,
      viewportOrigin.x - windowOrigin.x * scaleX,
      viewportOrigin.y - windowOrigin.y * scaleY,
    ];
  }

  toPicture(x: number, y: number): Point {
    return transform(this.matrix, x, y);
  }

  // Painting

  private getBlend(): Blend | undefined {
    const { rop2 } = this.state;
    if (rop2 === 11) return undefined;
    return rop2 === 6 ? "difference" : (blendByRop2[rop2] ?? "normal");
  }

  private getInk(color: Color): Color {
    const { rop2 } = this.state;
    if (rop2 === 1) return black;
    if (rop2 === 16 || rop2 === 6) return white;
    if (rop2 === 4 || rop2 === 10) {
      return { r: 255 - color.r, g: 255 - color.g, b: 255 - color.b, a: 1 };
    }
    return color;
  }

  getFill(brush = this.state.brush): Paint | undefined {
    if (brush.type === "none") return undefined;
    if (brush.type === "solid") {
      return { type: "solid", color: this.getInk(brush.color) };
    }
    const { textColor, backColor, opaque, brushOrigin } = this.state;
    const scale = this.device.cssPixel;
    const matrix: Matrix = [scale, 0, 0, scale, brushOrigin.x, brushOrigin.y];
    const toRgb = ({ r, g, b }: Color) => [r, g, b] as const;
    if (brush.type === "hatch") {
      return {
        type: "pattern",
        image: recolorMono(
          createHatch(brush.style),
          toRgb(brush.color),
          toRgb(backColor),
          opaque ? 255 : 0,
        ),
        matrix,
        smooth: false,
      };
    }
    const image =
      brush.mono && !isEncoded(brush.image)
        ? recolorMono(brush.image, toRgb(textColor), toRgb(backColor))
        : brush.image;
    return { type: "pattern", image, matrix, smooth: false };
  }

  getStroke(): Stroke | undefined {
    const { pen, miterLimit } = this.state;
    const style = pen.style & 15;
    if (style === 5) return undefined;
    const matrix = this.matrix;
    const isThin = pen.width * getScale(matrix) <= this.device.cssPixel * 1.5;
    const dash =
      pen.dash ??
      (pen.solidWhenWide && !pen.cosmetic && !isThin
        ? []
        : (dashPatterns[style] ?? []));
    const paint: Paint = { type: "solid", color: this.getInk(pen.color) };
    if (pen.cosmetic || (pen.solidWhenWide && isThin && dash.length > 0)) {
      // One pixel wide, with dashes counted in pixels.
      const unit = this.device.cssPixel;
      return {
        paint,
        width: 0,
        dash: (pen.dash ?? thinDashPatterns[style] ?? []).map(
          (value) => value * unit,
        ),
        cap: "butt",
        join: "miter",
        miterLimit: 10,
      };
    }
    const uniform = isUniform(matrix);
    const scale = uniform ? getScale(matrix) : 1;
    return {
      paint,
      width: pen.width * scale,
      dash: dash.map((value) => value * scale * (pen.dash ? 1 : pen.width)),
      cap:
        (["round", "square", "butt"] as const)[(pen.style >> 8) & 3] ?? "butt",
      join:
        (["round", "bevel", "miter"] as const)[(pen.style >> 12) & 3] ??
        "round",
      miterLimit,
      matrix: uniform
        ? undefined
        : [matrix[0], matrix[1], matrix[2], matrix[3], 0, 0],
    };
  }

  /** Draws a shape given in logical units, or adds it to the open path. */
  shape(path: PathData, { fill, stroke }: { fill: boolean; stroke: boolean }) {
    this.drawPicturePath(transformPath(path, this.matrix), { fill, stroke });
  }

  private drawPicturePath(
    path: PathData,
    { fill, stroke }: { fill: boolean; stroke: boolean },
  ) {
    if (this.path && this.pathOpen) {
      for (const item of path) this.path.push(item);
      this.builder.budget.pathItems -= path.length;
      return;
    }
    const blend = this.getBlend();
    if (!blend) return;
    this.builder.add({
      type: "path",
      path,
      fill: fill ? this.getFill() : undefined,
      stroke: stroke ? this.stroke : undefined,
      evenOdd: this.state.evenOdd,
      clip: this.state.clip,
      blend,
    });
  }

  private strokeCache?: { state: State; stroke?: Stroke };

  /** The same object as long as nothing changed, so lines can be joined. */
  private get stroke() {
    const { state } = this;
    const last = this.strokeCache?.state;
    if (
      !last ||
      last.pen !== state.pen ||
      last.world !== state.world ||
      last.rop2 !== state.rop2 ||
      last.windowSize !== state.windowSize ||
      last.viewportSize !== state.viewportSize ||
      last.mapMode !== state.mapMode ||
      last.miterLimit !== state.miterLimit
    ) {
      this.strokeCache = { state, stroke: this.getStroke() };
    }
    return this.strokeCache?.stroke;
  }

  fillPicturePath(path: PathData, brush: Brush, evenOdd: boolean) {
    const blend = this.getBlend();
    const fill = this.getFill(brush);
    if (!blend || !fill) return;
    this.builder.add({
      type: "path",
      path,
      fill,
      evenOdd,
      clip: this.state.clip,
      blend,
    });
  }

  /** Draws with another drawing mode for a moment. */
  withRop2(rop2: number, draw: () => void) {
    const { state } = this;
    this.state = { ...state, rop2 };
    draw();
    this.state = state;
  }

  moveTo(x: number, y: number) {
    this.update({ position: { x, y } });
    if (this.path && this.pathOpen) {
      const point = this.toPicture(x, y);
      this.path.push("M", point.x, point.y);
      this.figureStart = { x, y };
    }
  }

  lineTo(x: number, y: number) {
    const from = this.toPicture(this.state.position.x, this.state.position.y);
    const to = this.toPicture(x, y);
    this.update({ position: { x, y } });
    if (this.path && this.pathOpen) {
      this.startFigure(from);
      this.path.push("L", to.x, to.y);
      return;
    }
    const blend = this.getBlend();
    const { stroke } = this;
    if (!blend || !stroke) return;
    this.builder.addLine(from, to, {
      stroke,
      evenOdd: false,
      clip: this.state.clip,
      blend,
    });
  }

  /** Continues from the current position, as the "To" commands do. */
  continueWith(commands: PathData, last: Point) {
    const { position } = this.state;
    if (this.path && this.pathOpen) {
      this.startFigure(this.toPicture(position.x, position.y));
      for (const item of transformPath(commands, this.matrix)) {
        this.path.push(item);
      }
    } else {
      this.shape(["M", position.x, position.y, ...commands], {
        fill: false,
        stroke: true,
      });
    }
    this.update({ position: last });
  }

  private startFigure(point: Point) {
    const last = this.path?.at(-1);
    if (this.path && (last === undefined || last === "Z")) {
      this.path.push("M", point.x, point.y);
    }
  }

  // Paths

  beginPath() {
    this.path = [];
    this.pathOpen = true;
  }

  endPath() {
    this.pathOpen = false;
  }

  abortPath() {
    this.path = undefined;
    this.pathOpen = false;
  }

  closeFigure() {
    if (!this.path || !this.pathOpen || this.path.length === 0) return;
    this.path.push("Z");
    if (this.figureStart) this.update({ position: this.figureStart });
  }

  drawPath(fill: boolean, stroke: boolean) {
    const path = this.path as PathData | undefined;
    this.abortPath();
    if (path) this.drawPicturePath(path, { fill, stroke });
  }

  // Clipping. All shapes are in picture units.

  setClip(path: PathData | undefined, evenOdd: boolean, mode: number) {
    const { clip } = this.state;
    if (!path) {
      if (mode === 5) this.update({ clip: [] });
      return;
    }
    const added = { path, evenOdd };
    if (mode === 5) this.update({ clip: [added] });
    else if (mode === 1) this.update({ clip: [...clip, added] });
    else if (mode === 4) this.excludeClip(path);
    else if (mode === 2) {
      // Joining is only possible with a single shape. Otherwise show more
      // rather than less.
      this.update({
        clip:
          clip.length === 1
            ? [{ path: [...clip[0].path, ...path], evenOdd: false }]
            : [],
      });
    } else if (mode === 3 && clip.length === 1) {
      this.update({
        clip: [{ path: [...clip[0].path, ...path], evenOdd: true }],
      });
    }
  }

  excludeClip(path: PathData) {
    const outside = rectPath(-everything, -everything, everything, everything);
    this.update({
      clip: [
        ...this.state.clip,
        { path: [...outside, ...path], evenOdd: true },
      ],
    });
  }

  rectInPicture(left: number, top: number, right: number, bottom: number) {
    return transformPath(rectPath(left, top, right, bottom), this.matrix);
  }

  // Arcs

  /** Part of an ellipse between two directions, starting with a move. */
  arcPath(box: readonly number[], from: Point, to: Point): PathData {
    const [left, top, right, bottom] = box;
    const centerX = (left + right) / 2;
    const centerY = (top + bottom) / 2;
    const radiusX = (right - left) / 2;
    const radiusY = (bottom - top) / 2;
    const angle = (point: Point) =>
      Math.atan2(
        (point.y - centerY) / (radiusY || 1),
        (point.x - centerX) / (radiusX || 1),
      );
    const start = angle(from);
    let sweep = angle(to) - start;
    const { matrix } = this;
    // Counter-clockwise on paper is the default, whichever way the axes run.
    const mirrored =
      (matrix[0] * matrix[3] - matrix[1] * matrix[2]) * radiusX * radiusY < 0;
    const growing = this.state.clockwise !== mirrored;
    if (growing && sweep <= 0) sweep += Math.PI * 2;
    if (!growing && sweep >= 0) sweep -= Math.PI * 2;
    return [
      "M",
      centerX + radiusX * Math.cos(start),
      centerY + radiusY * Math.sin(start),
      ...arcCurves(centerX, centerY, radiusX, radiusY, start, sweep),
    ];
  }

  // Images

  /** Draws an image into a rectangle of logical units. */
  image(
    image: Picture,
    box: Box,
    source: Box | undefined,
    rop: number,
    opacity = 1,
  ) {
    if (!box.width || !box.height) return;
    const matrix = multiply(
      [box.width, 0, 0, box.height, box.x, box.y],
      this.matrix,
    );
    const code = (rop >>> 16) & 255;
    const blend = blendByRop3[code];
    if (!blend && code !== 0x33) {
      this.builder.missing.add("special effects in pictures");
    }
    const inverted =
      code === 0x33 && !isEncoded(image) ? invertRaster(image) : image;
    this.builder.add({
      type: "image",
      image: inverted,
      source,
      matrix,
      opacity,
      clip: this.state.clip,
      blend: blend ?? "normal",
    });
  }

  /** Fills a rectangle without using an image. */
  patternBlock(box: Box, rop: number) {
    if (!box.width || !box.height) return;
    const code = (rop >>> 16) & 255;
    const { evenOdd } = this.state;
    const path = this.rectInPicture(
      box.x,
      box.y,
      box.x + box.width,
      box.y + box.height,
    );
    const paint = (rop2: number, brush = this.state.brush) =>
      this.withRop2(rop2, () => this.fillPicturePath(path, brush, evenOdd));
    if (code === 0x00) paint(1, { type: "solid", color: black });
    else if (code === 0xff) paint(16, { type: "solid", color: white });
    else if (code === 0xf0) paint(13);
    else if (code === 0x0f) paint(4);
    else if (code === 0x5a) paint(7);
    else if (code === 0x55) paint(6, { type: "solid", color: white });
    else if (code === 0xa0) paint(9);
    else if (code === 0xfa) paint(15);
    else if (code !== 0xaa) {
      this.builder.missing.add("special effects in pictures");
    }
  }

  // Text

  text(
    characters: string,
    x: number,
    y: number,
    {
      dx,
      rect,
      isOpaque = false,
      isClipped = false,
      keepsShape = true,
    }: {
      dx?: readonly number[];
      rect?: readonly [number, number, number, number];
      isOpaque?: boolean;
      isClipped?: boolean;
      keepsShape?: boolean;
    } = {},
  ) {
    const { font, textAlign, textColor, backColor, clip } = this.state;
    if (rect && isOpaque) {
      this.fillPicturePath(
        this.rectInPicture(...rect),
        { type: "solid", color: backColor },
        true,
      );
    }
    if (!characters) return;
    const family = normalizeFamily(font.family);
    const heights = getFontHeights(family);
    const symbol = font.charset === 2 || isSymbolFamily(family);
    const total = heights.ascent + heights.descent;
    const size =
      font.height < 0
        ? -font.height
        : font.height > 0
          ? font.height / total
          : 12 * this.device.cssPixel;
    const usesPosition = (textAlign & 1) === 1;
    const origin = usesPosition ? this.state.position : { x, y };
    const place = this.toPicture(origin.x, origin.y);

    // Mapping modes with the y axis upwards do not turn text upside down, and
    // in the older graphics mode they do not stretch the letters either.
    const page = this.getPageMatrix();
    const pageX = Math.abs(page[0]) || 1;
    const pageY = Math.abs(page[3]) || 1;
    const glyphX = keepsShape ? pageY : pageX;
    // The angle does follow the axes: with one of them reversed, it turns the
    // other way.
    const turn = page[0] * page[3] < 0 ? 1 : -1;
    const angle = (turn * font.escapement * Math.PI) / 1800;
    const advanceScale = keepsShape
      ? Math.hypot(Math.cos(angle) * pageX, Math.sin(angle) * pageY) / pageY
      : 1;
    let stretch = 1;
    if (font.width) {
      const natural = heights.average * size * glyphX;
      stretch = (Math.abs(font.width) * pageX) / natural;
      // The average width is only an estimate, so leave small differences.
      if (!(stretch < 0.85 || stretch > 1.18) || stretch < 0.1) stretch = 1;
      stretch = Math.min(stretch, 20);
    }
    const [worldA, worldB, worldC, worldD] = this.state.world;
    const upright = multiply(
      [glyphX, 0, 0, pageY, 0, 0],
      [worldA, worldB, worldC, worldD, place.x, place.y],
    );
    let textMatrix = multiply(
      [
        Math.cos(angle),
        Math.sin(angle),
        -Math.sin(angle),
        Math.cos(angle),
        0,
        0,
      ],
      upright,
    );
    const vertical = textAlign & 24;
    const shiftY =
      vertical === 24
        ? 0
        : vertical === 8
          ? -heights.descent * size
          : heights.ascent * size;
    textMatrix = multiply([stretch, 0, 0, 1, 0, shiftY], textMatrix);

    const cells: string[] = [];
    const positions: number[] = [];
    let width = 0;
    const units = [...characters];
    let unitIndex = 0;
    for (const unit of units) {
      const code = unit.codePointAt(0) ?? 0;
      const shown = code < 32 ? "" : symbol ? decodeSymbol(unit, family) : unit;
      const joins = /\p{M}/u.test(unit) && cells.length > 0;
      if (joins) cells[cells.length - 1] += shown;
      else {
        cells.push(shown);
        positions.push(width);
      }
      for (let part = 0; part < unit.length; part += 1) {
        width += ((dx?.[unitIndex] ?? 0) * advanceScale) / stretch;
        unitIndex += 1;
      }
    }
    const horizontal = textAlign & 6;
    const align =
      horizontal === 6 ? "center" : horizontal === 2 ? "right" : "left";
    const hasPositions = Boolean(dx) && width !== 0;
    const start =
      align === "left" ? 0 : align === "right" ? -width : -width / 2;

    if (this.state.opaque && hasPositions && !(rect && isOpaque)) {
      const box = rectPath(
        start,
        -heights.ascent * size,
        start + width,
        heights.descent * size,
      );
      this.fillPicturePath(
        transformPath(box, textMatrix),
        { type: "solid", color: backColor },
        true,
      );
    }
    if (rect && isClipped) this.setClip(this.rectInPicture(...rect), true, 1);
    this.builder.add({
      type: "text",
      cells: hasPositions ? cells : [cells.join("")],
      positions: hasPositions
        ? positions.map((value) => value + start)
        : undefined,
      width: hasPositions ? width : undefined,
      background:
        this.state.opaque && !hasPositions && !(rect && isOpaque)
          ? backColor
          : undefined,
      align: hasPositions ? "left" : align,
      font: {
        family,
        size,
        weight: font.weight || 400,
        italic: font.italic,
        underline: font.underline,
        strikeout: font.strikeout,
      },
      color: this.getInk(textColor),
      matrix: textMatrix,
      clip: this.state.clip,
    });
    if (rect && isClipped) this.update({ clip });
    if (usesPosition) {
      const advance =
        (width * stretch) / advanceScale || cells.length * size * 0.5;
      this.update({
        position: {
          x:
            origin.x +
            (align === "right" ? -advance : align === "left" ? advance : 0),
          y: origin.y,
        },
      });
    }
  }
}

const blendByRop3: Readonly<Record<number, Blend>> = {
  0xcc: "normal",
  0x88: "multiply",
  0xee: "lighten",
  0x66: "difference",
  // Copies that also involve the brush, which is white in nearly all files.
  0xc0: "normal",
  0xb8: "normal",
  0xca: "normal",
  0xe2: "normal",
};

function invertRaster(image: {
  width: number;
  height: number;
  data: Uint8ClampedArray<ArrayBuffer>;
}) {
  const data = image.data.slice();
  for (let at = 0; at < data.length; at += 1) {
    if (at % 4 !== 3) data[at] = 255 - data[at];
  }
  return { width: image.width, height: image.height, data };
}
