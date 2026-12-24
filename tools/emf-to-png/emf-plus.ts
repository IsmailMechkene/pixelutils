import { decodeUtf16 } from "@/lib/file-tools/text";

import { recolorMono } from "./dib";
import {
  spreadStops,
  type Clip,
  type Drawing,
  type DrawingBuilder,
  type GradientStop,
  type Paint,
  type Stroke,
} from "./drawing";
import {
  PlusReader,
  readBrush,
  readFont,
  readFormat,
  readImage,
  readPath,
  readPen,
  readRegion,
  toPath,
  type PlusBrush,
  type PlusCap,
  type PlusFont,
  type PlusImage,
  type PlusObject,
  type PlusPen,
  type PlusRegion,
} from "./emf-plus-objects";
import {
  decodeGlyphNumbers,
  decodeSymbol,
  getFontHeights,
  isSymbolFamily,
  normalizeFamily,
} from "./fonts";
import {
  arcCurves,
  ellipsePath,
  getPathBox,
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
import { drawTriangle, mixColors } from "./gradients";

interface PlusState {
  readonly world: Matrix;
  readonly page: Matrix;
  /** Set by containers, which nest one coordinate system in another. */
  readonly base: Matrix;
  readonly clip: Clip;
}

const everything = 1e7;
const nothing: Clip = [{ path: ["M", 0, 0], evenOdd: false }];
const outside = rectPath(-everything, -everything, everything, everything);

/** Records that only tune quality or carry notes. */
const ignoredRecords = new Set([
  0x4002, 0x4003, 0x4005, 0x4006, 0x4007, 0x401d, 0x401e, 0x401f, 0x4020,
  0x4021, 0x4022, 0x4023, 0x4024, 0x4038, 0x4039,
]);

/** Plays the newer drawing commands that Office stores in EMF files. */
export class EmfPlusPlayer {
  /** The file also holds the picture as old commands. */
  isDual = false;
  /** Until the next command, the old commands belong to the picture. */
  allowsOldRecords = false;

  private readonly objects = new Map<number, PlusObject>();
  private readonly stack: { index: number; state: PlusState }[] = [];
  private pending?: { id: number; size: number; parts: Uint8Array[] };
  private dpi = 96;
  private state: PlusState = {
    world: identity,
    page: identity,
    base: identity,
    clip: [],
  };

  constructor(
    private readonly builder: DrawingBuilder,
    private readonly cssPixel: number,
    private readonly parseNested: (bytes: Uint8Array) => Drawing | undefined,
  ) {}

  play(data: DataView) {
    this.allowsOldRecords = false;
    let offset = 0;
    while (offset + 12 <= data.byteLength) {
      const type = data.getUint16(offset, true);
      const flags = data.getUint16(offset + 2, true);
      const size = data.getUint32(offset + 4, true);
      const dataSize = data.getUint32(offset + 8, true);
      if (size < 12) return;
      const length = Math.min(dataSize, data.byteLength - offset - 12);
      const reader = new PlusReader(
        new DataView(data.buffer, data.byteOffset + offset + 12, length),
      );
      try {
        this.playRecord(type, flags, reader);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        this.builder.missing.add("damaged drawing commands");
      }
      offset += size;
    }
  }

  private get matrix(): Matrix {
    const { world, page, base } = this.state;
    return multiply(multiply(world, page), base);
  }

  private setState(change: Partial<PlusState>) {
    this.state = { ...this.state, ...change };
  }

  private restore(index: number) {
    for (let at = this.stack.length - 1; at >= 0; at -= 1) {
      if (this.stack[at].index !== index) continue;
      this.state = this.stack[at].state;
      this.stack.length = at;
      return;
    }
  }

  private save(index: number) {
    if (this.stack.length < 10_000)
      this.stack.push({ index, state: this.state });
  }

  // Objects

  private readObject(flags: number, reader: PlusReader) {
    const id = flags & 0x7fff;
    if (flags & 0x8000) {
      const size = reader.uint();
      if (this.pending?.id !== id) this.pending = { id, size, parts: [] };
      this.pending.parts.push(reader.bytes(reader.left));
      const total = this.pending.parts.reduce(
        (sum, part) => sum + part.length,
        0,
      );
      if (total < size) return;
      this.finishObject();
      return;
    }
    if (this.pending) {
      // The last part comes without the mark.
      if (this.pending.id === id) {
        this.pending.parts.push(reader.bytes(reader.left));
        this.finishObject();
        return;
      }
      this.pending = undefined;
    }
    this.storeObject(id, reader);
  }

  private finishObject() {
    const { pending } = this;
    this.pending = undefined;
    if (!pending) return;
    const total = pending.parts.reduce((sum, part) => sum + part.length, 0);
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const part of pending.parts) {
      bytes.set(part, offset);
      offset += part.length;
    }
    this.storeObject(pending.id, new PlusReader(new DataView(bytes.buffer)));
  }

  private storeObject(id: number, reader: PlusReader) {
    const type = id >> 8;
    const slot = id & 255;
    const { budget } = this.builder;
    this.objects.delete(slot);
    if (type === 1) {
      this.objects.set(slot, {
        type: "brush",
        brush: readBrush(reader, budget),
      });
    } else if (type === 2) {
      this.objects.set(slot, { type: "pen", pen: readPen(reader, budget) });
    } else if (type === 3) {
      this.objects.set(slot, { type: "path", path: readPath(reader) });
    } else if (type === 4) {
      this.objects.set(slot, { type: "region", region: readRegion(reader) });
    } else if (type === 5) {
      this.objects.set(slot, {
        type: "image",
        image: readImage(reader, budget),
      });
    } else if (type === 6) {
      this.objects.set(slot, { type: "font", font: readFont(reader) });
    } else if (type === 7) {
      this.objects.set(slot, { type: "format", format: readFormat(reader) });
    }
  }

  private getObject<Type extends PlusObject["type"]>(
    id: number,
    type: Type,
  ): Extract<PlusObject, { type: Type }> | undefined {
    const object = this.objects.get(id & 255);
    return object?.type === type
      ? (object as Extract<PlusObject, { type: Type }>)
      : undefined;
  }

  /** The brush of a record, or a plain colour written in its place. */
  private readRecordBrush(
    flags: number,
    reader: PlusReader,
  ): PlusBrush | undefined {
    if (flags & 0x8000) return { type: "solid", color: reader.color() };
    return this.getObject(reader.uint(), "brush")?.brush;
  }

  // Painting

  private getUnit(unit: number) {
    if (unit === 3) return this.dpi / 72;
    if (unit === 4) return this.dpi;
    if (unit === 5) return this.dpi / 300;
    if (unit === 6) return this.dpi / 25.4;
    return 1;
  }

  /** Fills a shape given in picture units. */
  private fill(
    path: PathData,
    brush: PlusBrush | undefined,
    evenOdd = true,
    clip = this.state.clip,
  ) {
    if (!brush) return;
    if (brush.type === "radial") {
      this.fillRadial(path, brush, evenOdd, clip);
      return;
    }
    const paint = this.getPaint(brush, path);
    if (!paint) return;
    this.builder.add({
      type: "path",
      path,
      fill: paint,
      evenOdd,
      clip,
      blend: "normal",
    });
  }

  private getPaint(brush: PlusBrush, path: PathData): Paint | undefined {
    if (brush.type === "solid") return brush;
    if (brush.type === "hatch") {
      const { front, back, tile } = brush;
      const image = recolorMono(
        tile,
        [front.r, front.g, front.b],
        [back.r, back.g, back.b],
        back.a * 255,
      );
      return {
        type: "pattern",
        image,
        matrix: [this.cssPixel, 0, 0, this.cssPixel, 0, 0],
        smooth: false,
      };
    }
    if (brush.type === "texture") {
      if (!brush.image) {
        this.builder.missing.add("a texture");
        return undefined;
      }
      return {
        type: "pattern",
        image: brush.image,
        matrix: multiply(brush.matrix, this.matrix),
        smooth: true,
      };
    }
    if (brush.type === "radial") {
      return { type: "solid", color: brush.stops[0].color };
    }
    return this.getLinearPaint(brush, path);
  }

  private getLinearPaint(
    brush: Extract<PlusBrush, { type: "linear" }>,
    path: PathData,
  ): Paint {
    const matrix = multiply(brush.matrix, this.matrix);
    const start = transform(matrix, brush.x, brush.y);
    const across = transform(matrix, brush.x + brush.width, brush.y);
    const along = transform(matrix, brush.x, brush.y + brush.height);
    // Colours run at a right angle to the lines of equal colour, which stay
    // parallel to the side of the brush even when it is skewed.
    const lineX = along.x - start.x;
    const lineY = along.y - start.y;
    const length = Math.hypot(lineX, lineY) || 1;
    const normalX = -lineY / length;
    const normalY = lineX / length;
    const distance =
      (across.x - start.x) * normalX + (across.y - start.y) * normalY;
    const deltaX = normalX * distance;
    const deltaY = normalY * distance;
    const box = getPathBox(path);
    let from = 0;
    let to = 1;
    if (box && distance !== 0) {
      const shares = [box.x, box.x + box.width].flatMap((x) =>
        [box.y, box.y + box.height].map(
          (y) => ((x - start.x) * normalX + (y - start.y) * normalY) / distance,
        ),
      );
      from = Math.min(...shares);
      to = Math.max(...shares);
      // Rounding must not start another round of colours.
      if (from > -0.01) from = 0;
      if (to < 1.01) to = 1;
    }
    const spread =
      brush.wrapMode === 4 ? "pad" : brush.wrapMode % 2 ? "reflect" : "repeat";
    const range = spreadStops(brush.stops, spread, from, to);
    return {
      type: "linear",
      x1: start.x + deltaX * range.from,
      y1: start.y + deltaY * range.from,
      x2: start.x + deltaX * range.to,
      y2: start.y + deltaY * range.to,
      stops: range.stops,
    };
  }

  /** Colours from an outline towards a centre, drawn as nested shapes. */
  private fillRadial(
    path: PathData,
    brush: Extract<PlusBrush, { type: "radial" }>,
    evenOdd: boolean,
    outerClip: Clip,
  ) {
    const clip = [...outerClip, { path, evenOdd }];
    const matrix = multiply(brush.matrix, this.matrix);
    const { colors, stops, center } = brush;
    const points = getCorners(brush.boundary);
    const isPlain = colors.every(
      (color) =>
        color.r === colors[0].r &&
        color.g === colors[0].g &&
        color.b === colors[0].b &&
        color.a === colors[0].a,
    );
    if (!isPlain && points.length <= 64 && stops.length === 2) {
      const middle = {
        ...transform(matrix, center.x, center.y),
        color: stops[stops.length - 1].color,
      };
      const corner = (index: number) => {
        const at = index % points.length;
        return {
          ...transform(matrix, points[at].x, points[at].y),
          color: colors[Math.min(at, colors.length - 1)],
        };
      };
      points.forEach((_, index) => {
        drawTriangle(
          this.builder,
          clip,
          middle,
          corner(index),
          corner(index + 1),
        );
      });
      return;
    }
    const steps = 48;
    for (let step = 0; step < steps; step += 1) {
      const share = step / steps;
      const size = 1 - share;
      const shrink: Matrix = [
        size,
        0,
        0,
        size,
        center.x * share,
        center.y * share,
      ];
      const nested = transformPath(brush.boundary, multiply(shrink, matrix));
      const next =
        step + 1 < steps
          ? getColorAt(stops, share + 0.5 / steps)
          : getColorAt(stops, 1);
      this.builder.add({
        type: "path",
        path: nested,
        fill: { type: "solid", color: next },
        evenOdd: false,
        clip,
        blend: "normal",
      });
    }
  }

  private stroke(path: PathData, pen: PlusPen | undefined) {
    if (!pen) return;
    const { matrix } = this;
    const inPicture = transformPath(path, matrix);
    const paint = this.getPaint(pen.brush, inPicture);
    if (!paint) return;
    const uniform = isUniform(matrix);
    const usesWorld = pen.unit === 0;
    const scale = usesWorld
      ? uniform
        ? getScale(matrix)
        : 1
      : this.getUnit(pen.unit) * getScale(this.state.base);
    const width = Math.max(0, pen.width * scale);
    // GDI+ never draws a line thinner than a pixel.
    const unit = width || this.cssPixel;
    const stroke: Stroke = {
      paint,
      width,
      dash: pen.dash.map((value) => value * unit),
      dashOffset: pen.dashOffset * unit,
      cap: pen.cap,
      join: pen.join,
      miterLimit: pen.miterLimit,
      matrix:
        usesWorld && !uniform
          ? [matrix[0], matrix[1], matrix[2], matrix[3], 0, 0]
          : undefined,
    };
    const size = Math.max(
      usesWorld && !uniform ? width * getScale(matrix) : width,
      this.cssPixel,
    );
    const caps =
      pen.startCap || pen.endCap
        ? getLineEnds(inPicture).flatMap((end) => {
            const cap = end.isStart ? pen.startCap : pen.endCap;
            return cap ? [{ cap, end }] : [];
          })
        : [];
    const line = [...inPicture];
    for (const { cap, end } of caps) {
      const inset = cap.inset * cap.scale * size;
      line[end.index] = end.x - end.directionX * inset;
      line[end.index + 1] = end.y - end.directionY * inset;
    }
    this.builder.add({
      type: "path",
      path: line,
      stroke,
      evenOdd: false,
      clip: this.state.clip,
      blend: "normal",
    });
    for (const { cap, end } of caps) this.drawCap(cap, end, size, paint);
  }

  private drawCap(cap: PlusCap, end: LineEnd, width: number, paint: Paint) {
    const size = width * cap.scale;
    const { x, y, directionX, directionY } = end;
    const path = transformPath(cap.path, [
      directionY * size,
      -directionX * size,
      directionX * size,
      directionY * size,
      x,
      y,
    ]);
    this.builder.add({
      type: "path",
      path,
      fill: cap.filled ? paint : undefined,
      stroke: cap.filled
        ? undefined
        : {
            paint,
            width,
            dash: [],
            cap: "butt",
            join: "miter",
            miterLimit: 10,
          },
      evenOdd: false,
      clip: this.state.clip,
      blend: "normal",
    });
  }

  // Clipping

  /** A region as a list of shapes that all have to contain a point. */
  private getClip(region: PlusRegion): Clip {
    if (region.type === "everything") return [];
    if (region.type === "empty") return nothing;
    if (region.type === "path") {
      return [{ path: transformPath(region.path, this.matrix), evenOdd: true }];
    }
    return combineClips(
      this.getClip(region.left),
      this.getClip(region.right),
      region.mode,
    );
  }

  private changeClip(next: Clip, flags: number) {
    const mode = (flags >> 8) & 15;
    this.setState({
      clip: mode === 0 ? next : combineClips(this.state.clip, next, mode),
    });
  }

  // Records

  private readRects(flags: number, reader: PlusReader, count: number): Box[] {
    const small = (flags & 0x4000) !== 0;
    if (count * (small ? 8 : 16) > reader.left) {
      throw new RangeError("Too many rectangles");
    }
    return Array.from({ length: count }, () => {
      const read = () => (small ? reader.short() : reader.float());
      return { x: read(), y: read(), width: read(), height: read() };
    });
  }

  private readPoints(flags: number, reader: PlusReader) {
    const count = reader.uint();
    if (count > reader.left) throw new RangeError("Too many points");
    return reader.points(count, (flags & 0x4000) !== 0, (flags & 0x800) !== 0);
  }

  private arc(start: number, sweep: number, box: Box, closed: boolean) {
    const radiusX = box.width / 2;
    const radiusY = box.height / 2;
    const x = box.x + radiusX;
    const y = box.y + radiusY;
    // The file gives the angles seen from the centre of a stretched ellipse.
    const convert = (degrees: number) => {
      const angle = (degrees * Math.PI) / 180;
      const turns = Math.round(degrees / 360) * Math.PI * 2;
      return (
        Math.atan2(radiusX * Math.sin(angle), radiusY * Math.cos(angle)) + turns
      );
    };
    const limited = Math.max(-360, Math.min(360, sweep));
    const from = convert(start);
    let turn = convert(start + limited) - from;
    if (Math.abs(limited) === 360) turn = Math.sign(limited) * Math.PI * 2;
    const startX = x + radiusX * Math.cos(from);
    const startY = y + radiusY * Math.sin(from);
    const curves = arcCurves(x, y, radiusX, radiusY, from, turn);
    const path: PathData = closed
      ? ["M", x, y, "L", startX, startY, ...curves, "Z"]
      : ["M", startX, startY, ...curves];
    return path;
  }

  private drawImage(
    image: PlusImage | undefined,
    source: Box,
    corners: readonly Point[],
  ) {
    if (corners.length < 3) return;
    if (!image) {
      this.builder.missing.add("a damaged or unknown picture");
      return;
    }
    const [a, b, c] = corners.map((point) =>
      transform(this.matrix, point.x, point.y),
    );
    const matrix: Matrix = [
      b.x - a.x,
      b.y - a.y,
      c.x - a.x,
      c.y - a.y,
      a.x,
      a.y,
    ];
    const { clip } = this.state;
    if (image.type === "picture") {
      this.builder.add({
        type: "image",
        image: image.picture,
        source: source.width && source.height ? source : undefined,
        matrix,
        opacity: 1,
        clip,
        blend: "normal",
      });
      return;
    }
    const drawing = this.parseNested(image.bytes);
    if (!drawing) {
      this.builder.missing.add("a picture inside the picture");
      return;
    }
    for (const item of drawing.missing) this.builder.missing.add(item);
    const { view } = drawing;
    this.builder.add({
      type: "group",
      operations: drawing.operations,
      matrix: multiply(
        [
          1 / view.width,
          0,
          0,
          1 / view.height,
          -view.x / view.width,
          -view.y / view.height,
        ],
        matrix,
      ),
      clip: [
        ...clip,
        { path: transformPath(rectPath(0, 0, 1, 1), matrix), evenOdd: false },
      ],
    });
  }

  private getTextFont(font: PlusFont) {
    const family = normalizeFamily(font.family);
    const pixels =
      font.unit === 0
        ? font.size
        : (font.size * this.getUnit(font.unit)) /
          (font.unit === 2 ? 1 : getScale(this.state.page) || 1);
    return {
      family,
      size: pixels,
      weight: font.style & 1 ? 700 : 400,
      italic: (font.style & 2) !== 0,
      underline: (font.style & 4) !== 0,
      strikeout: (font.style & 8) !== 0,
    };
  }

  private getTextColor(brush: PlusBrush | undefined) {
    if (!brush) return undefined;
    if (brush.type === "solid") return brush.color;
    if (brush.type === "hatch") return brush.front;
    return brush.type === "texture" ? undefined : brush.stops[0]?.color;
  }

  private drawString(flags: number, reader: PlusReader) {
    const color = this.getTextColor(this.readRecordBrush(flags, reader));
    const format = this.getObject(reader.uint(), "format")?.format;
    const stored = this.getObject(flags, "font")?.font;
    const length = reader.uint();
    const [x, y, width, height] = [
      reader.float(),
      reader.float(),
      reader.float(),
      reader.float(),
    ];
    if (!stored || !color) return;
    const font = this.getTextFont(stored);
    const isSymbol = isSymbolFamily(font.family);
    const text = decodeUtf16(
      reader.bytes(Math.min(length * 2, reader.left & ~1)),
    );
    const limit =
      width > 0 && !format?.noWrap ? width / (font.size * 0.5) : Infinity;
    const lines = text
      .split(/\r\n|\r|\n/)
      .slice(0, 5000)
      .flatMap((line) => wrapLine(line, limit * 1.1));
    const heights = getFontHeights(font.family);
    const lineHeight = font.size * (heights.ascent + heights.descent);
    const align = format?.align ?? 0;
    const lineAlign = format?.lineAlign ?? 0;
    const padding = align === 1 ? 0 : font.size / 6;
    const top =
      y +
      ((height - lineHeight * lines.length) * (height > 0 ? lineAlign : 0)) / 2;
    const left =
      align === 0
        ? x + padding
        : align === 1
          ? x + width / 2
          : x + width - padding;
    lines.forEach((line, index) => {
      this.builder.add({
        type: "text",
        cells: [
          isSymbol
            ? [...line].map((one) => decodeSymbol(one, font.family)).join("")
            : line,
        ],
        align: align === 0 ? "left" : align === 1 ? "center" : "right",
        font,
        color,
        matrix: multiply(
          [
            1,
            0,
            0,
            1,
            left,
            top + lineHeight * index + heights.ascent * font.size,
          ],
          this.matrix,
        ),
        clip: this.state.clip,
      });
    });
  }

  private drawGlyphs(flags: number, reader: PlusReader) {
    const color = this.getTextColor(this.readRecordBrush(flags, reader));
    const options = reader.uint();
    const hasMatrix = reader.uint() !== 0;
    const count = reader.count(2);
    const stored = this.getObject(flags, "font")?.font;
    const codes = Array.from({ length: count }, () => reader.short() & 0xffff);
    const positions = reader.points(
      options & 4 ? Math.min(1, count) : count,
      false,
    );
    const own = hasMatrix ? reader.matrix() : identity;
    if (!stored || !color || count === 0) return;
    const font = this.getTextFont(stored);
    const characters =
      options & 1
        ? String.fromCharCode(...codes)
        : decodeGlyphNumbers(codes, font.family);
    if (characters === undefined) {
      this.builder.missing.add("text saved without its characters");
      return;
    }
    const isSymbol = isSymbolFamily(font.family);
    const cells = characters
      .split("")
      .map((one) => (isSymbol ? decodeSymbol(one, font.family) : one));
    const add = (part: string[], places: readonly Point[] | undefined) => {
      const first = places?.[0] ?? positions[0];
      this.builder.add({
        type: "text",
        cells: part,
        positions: places?.map((place) => place.x - first.x),
        align: "left",
        font,
        color,
        matrix: multiply(
          multiply(own, [1, 0, 0, 1, first.x, first.y]),
          this.matrix,
        ),
        clip: this.state.clip,
      });
    };
    if (options & 4) {
      add([cells.join("")], undefined);
      return;
    }
    // Letters on one line stay together, so the text can be selected.
    let start = 0;
    for (let index = 1; index <= cells.length; index += 1) {
      if (index < cells.length && positions[index].y === positions[start].y) {
        continue;
      }
      add(cells.slice(start, index), positions.slice(start, index));
      start = index;
    }
  }

  private playRecord(type: number, flags: number, reader: PlusReader) {
    if (ignoredRecords.has(type)) return;
    const { matrix } = this;
    const pen = () => this.getObject(flags, "pen")?.pen;
    const place = (path: PathData) => transformPath(path, matrix);
    switch (type) {
      case 0x4001: {
        this.isDual = (flags & 1) === 1;
        reader.uint();
        reader.uint();
        const dpi = reader.uint();
        if (dpi >= 24 && dpi <= 9600) this.dpi = dpi;
        return;
      }
      case 0x4004:
        this.allowsOldRecords = true;
        return;
      case 0x4008:
        return this.readObject(flags, reader);
      case 0x4009: {
        const color = reader.color();
        if (color.a > 0) this.fill(outside, { type: "solid", color });
        return;
      }

      case 0x400a: {
        const brush = this.readRecordBrush(flags, reader);
        for (const box of this.readRects(flags, reader, reader.uint())) {
          this.fill(place(boxPath(box)), brush);
        }
        return;
      }
      case 0x400b:
        for (const box of this.readRects(flags, reader, reader.uint())) {
          this.stroke(boxPath(box), pen());
        }
        return;
      case 0x400c: {
        const brush = this.readRecordBrush(flags, reader);
        return this.fill(
          place(toPath(this.readPoints(flags, reader), true)),
          brush,
        );
      }
      case 0x400d:
        return this.stroke(
          toPath(this.readPoints(flags, reader), (flags & 0x2000) !== 0),
          pen(),
        );
      case 0x400e: {
        const brush = this.readRecordBrush(flags, reader);
        const [box] = this.readRects(flags, reader, 1);
        return this.fill(place(ellipseIn(box)), brush);
      }
      case 0x400f: {
        const [box] = this.readRects(flags, reader, 1);
        return this.stroke(ellipseIn(box), pen());
      }
      case 0x4010:
      case 0x4011:
      case 0x4012: {
        const brush =
          type === 0x4010 ? this.readRecordBrush(flags, reader) : undefined;
        const start = reader.float();
        const sweep = reader.float();
        const [box] = this.readRects(flags, reader, 1);
        const path = this.arc(start, sweep, box, type !== 0x4012);
        if (type === 0x4010) this.fill(place(path), brush);
        else this.stroke(path, pen());
        return;
      }
      case 0x4013: {
        const brush = this.readRecordBrush(flags, reader);
        const region = this.getObject(flags, "region")?.region;
        if (!region) return;
        const shapes = this.getClip(region);
        const [first, ...others] = shapes;
        return this.fill(first?.path ?? outside, brush, first?.evenOdd, [
          ...this.state.clip,
          ...others,
        ]);
      }
      case 0x4014: {
        const brush = this.readRecordBrush(flags, reader);
        const path = this.getObject(flags, "path")?.path;
        if (path) this.fill(place(path), brush);
        return;
      }
      case 0x4015: {
        const path = this.getObject(flags, "path")?.path;
        const line = this.getObject(reader.uint(), "pen")?.pen;
        if (path) this.stroke(path, line);
        return;
      }
      case 0x4037: {
        const path = this.getObject(flags, "path")?.path;
        const line = this.getObject(reader.uint(), "pen")?.pen;
        const brush = this.getObject(reader.uint(), "brush")?.brush;
        if (!path) return;
        this.fill(place(path), brush);
        return this.stroke(path, line);
      }
      case 0x4016: {
        const brush = this.readRecordBrush(flags, reader);
        const tension = reader.float();
        const points = this.readPoints(flags, reader);
        return this.fill(place(curvePath(points, tension, true)), brush);
      }
      case 0x4017: {
        const tension = reader.float();
        const points = this.readPoints(flags, reader);
        return this.stroke(curvePath(points, tension, true), pen());
      }
      case 0x4018: {
        const tension = reader.float();
        const first = reader.uint();
        const segments = reader.uint();
        const points = this.readPoints(flags, reader);
        return this.stroke(
          curvePath(points, tension, false, first, segments),
          pen(),
        );
      }
      case 0x4019: {
        const points = this.readPoints(flags, reader);
        if (points.length < 4) return;
        const path: (string | number)[] = ["M", points[0].x, points[0].y];
        for (let index = 1; index + 2 < points.length; index += 3) {
          path.push("C");
          for (const point of points.slice(index, index + 3)) {
            path.push(point.x, point.y);
          }
        }
        return this.stroke(path as PathData, pen());
      }

      case 0x401a:
      case 0x401b: {
        reader.uint();
        reader.uint();
        const [source] = this.readRects(0, reader, 1);
        let corners: Point[];
        if (type === 0x401a) {
          const [box] = this.readRects(flags, reader, 1);
          corners = [
            { x: box.x, y: box.y },
            { x: box.x + box.width, y: box.y },
            { x: box.x, y: box.y + box.height },
          ];
        } else corners = this.readPoints(flags, reader);
        return this.drawImage(
          this.getObject(flags, "image")?.image,
          source,
          corners,
        );
      }
      case 0x401c:
        return this.drawString(flags, reader);
      case 0x4036:
        return this.drawGlyphs(flags, reader);

      case 0x4025:
        return this.save(reader.uint());
      case 0x4026:
      case 0x4029:
        return this.restore(reader.uint());
      case 0x4027:
      case 0x4028: {
        const [target, source] =
          type === 0x4027 ? this.readRects(0, reader, 2) : [];
        this.save(reader.uint());
        const unit = this.getUnit(flags & 255);
        const base =
          target && source?.width && source.height
            ? multiply(
                [
                  target.width / (source.width * unit),
                  0,
                  0,
                  target.height / (source.height * unit),
                  target.x - (source.x * target.width) / source.width,
                  target.y - (source.y * target.height) / source.height,
                ],
                matrix,
              )
            : matrix;
        return this.setState({ base, world: identity, page: identity });
      }

      case 0x402a:
        return this.setState({ world: reader.matrix() });
      case 0x402b:
        return this.setState({ world: identity });
      case 0x402c:
        return this.changeWorld(reader.matrix(), flags);
      case 0x402d:
        return this.changeWorld(
          [1, 0, 0, 1, reader.float(), reader.float()],
          flags,
        );
      case 0x402e:
        return this.changeWorld(
          [reader.float(), 0, 0, reader.float(), 0, 0],
          flags,
        );
      case 0x402f: {
        const angle = (reader.float() * Math.PI) / 180;
        return this.changeWorld(
          [
            Math.cos(angle),
            Math.sin(angle),
            -Math.sin(angle),
            Math.cos(angle),
            0,
            0,
          ],
          flags,
        );
      }
      case 0x4030: {
        const scale = this.getUnit(flags & 255) * reader.float();
        return this.setState({ page: [scale, 0, 0, scale, 0, 0] });
      }

      case 0x4031:
        return this.setState({ clip: [] });
      case 0x4032: {
        const [box] = this.readRects(0, reader, 1);
        return this.changeClip(
          [{ path: place(boxPath(box)), evenOdd: false }],
          flags,
        );
      }
      case 0x4033: {
        const path = this.getObject(flags, "path")?.path;
        if (!path) return;
        return this.changeClip([{ path: place(path), evenOdd: true }], flags);
      }
      case 0x4034: {
        const region = this.getObject(flags, "region")?.region;
        if (region) this.changeClip(this.getClip(region), flags);
        return;
      }
      case 0x4035: {
        const x = reader.float();
        const y = reader.float();
        const origin = transform(matrix, 0, 0);
        const moved = transform(matrix, x, y);
        const shift: Matrix = [
          1,
          0,
          0,
          1,
          moved.x - origin.x,
          moved.y - origin.y,
        ];
        return this.setState({
          clip: this.state.clip.map((item) => ({
            ...item,
            path: transformPath(item.path, shift),
          })),
        });
      }
      default:
        this.builder.missing.add("rarely used drawing commands");
    }
  }

  private changeWorld(change: Matrix, flags: number) {
    const { world } = this.state;
    this.setState({
      world: flags & 0x2000 ? multiply(world, change) : multiply(change, world),
    });
  }
}

const boxPath = ({ x, y, width, height }: Box) =>
  rectPath(x, y, x + width, y + height);

const ellipseIn = ({ x, y, width, height }: Box) =>
  ellipsePath(x, y, x + width, y + height);

function combineClips(left: Clip, right: Clip, mode: number): Clip {
  if (mode === 1) return [...left, ...right];
  if (mode === 5) return combineClips(right, left, 4);
  if (mode === 4) {
    if (right.length === 0) return nothing;
    // Only a single shape can be cut out. Otherwise show more than less.
    return right.length === 1
      ? [...left, { path: [...outside, ...right[0].path], evenOdd: true }]
      : left;
  }
  if (left === nothing) return right;
  if (right === nothing) return left;
  if (left.length !== 1 || right.length !== 1) return [];
  return [{ path: [...left[0].path, ...right[0].path], evenOdd: mode === 3 }];
}

/** The end points of all pieces of a path, without control points. */
function getCorners(path: PathData): Point[] {
  const corners: Point[] = [];
  for (let index = 0; index < path.length; index += 1) {
    const command = path[index];
    if (command === "Z") continue;
    const size = command === "C" ? 6 : 2;
    corners.push({
      x: path[index + size - 1] as number,
      y: path[index + size] as number,
    });
    index += size;
  }
  const first = corners[0];
  const last = corners.at(-1);
  if (corners.length > 1 && last && first.x === last.x && first.y === last.y) {
    corners.pop();
  }
  return corners;
}

interface LineEnd {
  readonly x: number;
  readonly y: number;
  readonly directionX: number;
  readonly directionY: number;
  readonly isStart: boolean;
  /** Where the point stands in the path. */
  readonly index: number;
}

/** Where open lines begin and end, and which way they point there. */
function getLineEnds(path: PathData): LineEnd[] {
  const ends: LineEnd[] = [];
  let points: (Point & { index: number })[] = [];
  const finish = () => {
    const add = (
      at: Point & { index: number },
      isStart: boolean,
      others: readonly Point[],
    ) => {
      const from = others.find(
        (point) => Math.hypot(point.x - at.x, point.y - at.y) > 1e-6,
      );
      if (!from) return;
      const length = Math.hypot(at.x - from.x, at.y - from.y);
      ends.push({
        x: at.x,
        y: at.y,
        directionX: (at.x - from.x) / length,
        directionY: (at.y - from.y) / length,
        isStart,
        index: at.index,
      });
    };
    const last = points.at(-1);
    if (points.length > 1 && last) {
      add(points[0], true, points);
      add(last, false, [...points].reverse());
    }
    points = [];
  };
  for (let index = 0; index < path.length; index += 1) {
    const item = path[index];
    if (item === "M") finish();
    if (item === "Z") points = [];
    if (typeof item === "number") {
      points.push({ x: item, y: path[index + 1] as number, index });
      index += 1;
    }
  }
  finish();
  return ends;
}

function getColorAt(stops: readonly GradientStop[], share: number) {
  const next = stops.findIndex((stop) => stop.offset >= share);
  if (next === -1) return stops[stops.length - 1].color;
  if (next === 0) return stops[0].color;
  const before = stops[next - 1];
  const after = stops[next];
  const length = after.offset - before.offset || 1;
  return mixColors(before.color, after.color, (share - before.offset) / length);
}

/** Cardinal splines, turned into Bezier curves. */
function curvePath(
  points: readonly Point[],
  tension: number,
  closed: boolean,
  first = 0,
  segments = points.length,
): PathData {
  if (points.length < 2) return [];
  const count = points.length;
  const at = (index: number) =>
    closed
      ? points[(index + count) % count]
      : points[Math.max(0, Math.min(count - 1, index))];
  const last = closed ? count : Math.min(count - 1, first + segments);
  const factor = tension / 3;
  const path: (string | number)[] = ["M", at(first).x, at(first).y];
  for (let index = first; index < last; index += 1) {
    const [before, from, to, after] = [
      at(index - 1),
      at(index),
      at(index + 1),
      at(index + 2),
    ];
    path.push(
      "C",
      from.x + (to.x - before.x) * factor,
      from.y + (to.y - before.y) * factor,
      to.x - (after.x - from.x) * factor,
      to.y - (after.y - from.y) * factor,
      to.x,
      to.y,
    );
  }
  if (closed) path.push("Z");
  return path as PathData;
}

/** Breaks a line at spaces. Widths are estimates, as fonts are unknown. */
function wrapLine(line: string, limit: number): string[] {
  if (line.length <= limit) return [line];
  const lines: string[] = [];
  let current = "";
  for (const word of line.split(" ")) {
    if (current && current.length + 1 + word.length > limit) {
      lines.push(current);
      current = word;
    } else current = current ? `${current} ${word}` : word;
  }
  lines.push(current);
  return lines;
}
