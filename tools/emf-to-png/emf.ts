import { decodeBytes, decodeUtf16, trimNull } from "@/lib/file-tools/text";

import { decodeDib, recolorMono } from "./dib";
import {
  black,
  DeviceContext,
  defaultFont,
  readColor,
  type Brush,
  type Font,
  type Pen,
} from "./device-context";
import {
  DrawingBuilder,
  getOperationsBox,
  isEncoded,
  MetafileError,
  type Budget,
  type Color,
  type Drawing,
  type Paint,
  type Picture,
} from "./drawing";
import { EmfPlusPlayer } from "./emf-plus";
import { decodeGlyphNumbers, getCodepage, normalizeFamily } from "./fonts";
import { drawTriangle } from "./gradients";
import {
  arcCurves,
  ellipsePath,
  identity,
  multiply,
  rectPath,
  roundedRectPath,
  transformPath,
  type Box,
  type Matrix,
  type PathData,
} from "./geometry";
import { getSourceBox } from "./wmf";

const emfSignature = 0x464d4520;
const plusSignature = 0x2b464d45;

export function isEmf(bytes: Uint8Array): boolean {
  if (bytes.length < 88) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return (
    view.getUint32(0, true) === 1 && view.getUint32(40, true) === emfSignature
  );
}

type EmfObject =
  | { readonly type: "pen"; readonly pen: Pen }
  | { readonly type: "brush"; readonly brush: Brush }
  | { readonly type: "font"; readonly font: Font };

const gray = (value: number): Color => ({ r: value, g: value, b: value, a: 1 });

const solid = (color: Color): EmfObject => ({
  type: "brush",
  brush: { type: "solid", color },
});

const thinPen = (style: number, color: Color): EmfObject => ({
  type: "pen",
  pen: { style, width: 0, color, cosmetic: true },
});

/** Pens, brushes and fonts that Windows always has ready. */
function getStockObject(index: number): EmfObject | undefined {
  switch (index) {
    case 0:
    case 18:
      return solid(gray(255));
    case 1:
      return solid(gray(192));
    case 2:
      return solid(gray(128));
    case 3:
      return solid(gray(64));
    case 4:
      return solid(black);
    case 5:
      return { type: "brush", brush: { type: "none" } };
    case 6:
      return thinPen(0, gray(255));
    case 7:
    case 19:
      return thinPen(0, black);
    case 8:
      return thinPen(5, black);
    case 10:
    case 11:
    case 16:
      return { type: "font", font: { ...defaultFont, family: "Courier New" } };
    case 12:
    case 13:
    case 14:
      return { type: "font", font: defaultFont };
    case 17:
      return {
        type: "font",
        font: { ...defaultFont, height: -11, family: "Tahoma" },
      };
    default:
      return undefined;
  }
}

function readFont(view: DataView, offset: number): Font {
  if (view.byteLength < offset + 92) return defaultFont;
  return {
    height: view.getInt32(offset, true),
    width: view.getInt32(offset + 4, true),
    escapement: view.getInt32(offset + 8, true),
    weight: view.getInt32(offset + 16, true),
    italic: view.getUint8(offset + 20) !== 0,
    underline: view.getUint8(offset + 21) !== 0,
    strikeout: view.getUint8(offset + 22) !== 0,
    charset: view.getUint8(offset + 23),
    family: trimNull(
      decodeUtf16(
        new Uint8Array(view.buffer, view.byteOffset + offset + 28, 64),
      ),
    ),
  };
}

/** Reads the rectangles of a region, after its 32 byte header. */
function readRegion(view: DataView, offset: number, size: number): PathData {
  const path: (string | number)[] = [];
  const end = Math.min(view.byteLength, offset + size);
  for (let at = offset + 32; at + 16 <= end; at += 16) {
    path.push(
      ...rectPath(
        view.getInt32(at, true),
        view.getInt32(at + 4, true),
        view.getInt32(at + 8, true),
        view.getInt32(at + 12, true),
      ),
    );
  }
  return path as PathData;
}

/** Records that change nothing visible, or that are read elsewhere. */
const ignoredRecords = new Set([
  1, 14, 16, 21, 23, 28, 48, 49, 50, 51, 52, 65, 66, 70, 98, 99, 100, 101, 104,
  105, 106, 109, 110, 111, 112, 113, 115, 119, 120, 121, 122,
]);

const both = { fill: true, stroke: true };
const line = { fill: false, stroke: true };

class EmfPlayer {
  readonly objects = new Map<number, EmfObject>();

  constructor(
    readonly context: DeviceContext,
    readonly budget: Budget,
  ) {}

  private select(index: number) {
    const object =
      index >= 0x80000000
        ? getStockObject(index - 0x80000000)
        : this.objects.get(index);
    if (object?.type === "pen") this.context.update({ pen: object.pen });
    if (object?.type === "brush") this.context.update({ brush: object.brush });
    if (object?.type === "font") this.context.update({ font: object.font });
  }

  private getBrush(index: number): Brush {
    const object =
      index >= 0x80000000
        ? getStockObject(index - 0x80000000)
        : this.objects.get(index);
    return object?.type === "brush" ? object.brush : this.context.state.brush;
  }

  private readPicture(
    view: DataView,
    header: number,
    headerSize: number,
    bits: number,
    bitsSize: number,
    paletteIndexes: boolean,
    alpha?: "premultiplied",
  ): Picture | undefined {
    if (header < 8 || header >= view.byteLength || headerSize === 0) {
      return undefined;
    }
    const slice = (offset: number, size: number) =>
      new Uint8Array(
        view.buffer,
        view.byteOffset + Math.min(offset, view.byteLength),
        Math.min(size, Math.max(0, view.byteLength - offset)),
      );
    const picture = decodeDib(
      slice(header, headerSize),
      slice(bits, bitsSize),
      this.budget,
      { paletteIndexes, alpha },
    );
    if (!picture) {
      this.context.builder.missing.add("a damaged or unknown picture");
    }
    return picture;
  }

  /** Points in 32 or 16 bits. */
  private readPoints(
    view: DataView,
    offset: number,
    count: number,
    small: boolean,
  ) {
    const size = small ? 4 : 8;
    const available = Math.floor((view.byteLength - offset) / size);
    const points: number[] = [];
    for (let index = 0; index < Math.min(count, available); index += 1) {
      const at = offset + index * size;
      points.push(
        small ? view.getInt16(at, true) : view.getInt32(at, true),
        small ? view.getInt16(at + 2, true) : view.getInt32(at + 4, true),
      );
    }
    return points;
  }

  private drawPoly(type: number, view: DataView, small: boolean) {
    const { context } = this;
    const points = this.readPoints(view, 28, view.getUint32(24, true), small);
    if (points.length < 2) return;
    const last = { x: points[points.length - 2], y: points[points.length - 1] };
    if (type === 2) return context.shape(toBeziers(points, true), line);
    if (type === 3) {
      return context.shape([...toLines(points, true), "Z"], both);
    }
    if (type === 4) return context.shape(toLines(points, true), line);
    context.continueWith(
      type === 5 ? toBeziers(points, false) : toLines(points, false),
      last,
    );
  }

  private drawPolyPoly(view: DataView, small: boolean, closed: boolean) {
    const count = view.getUint32(24, true);
    let offset = 32 + count * 4;
    if (offset > view.byteLength) return;
    const path: (string | number)[] = [];
    for (let index = 0; index < count; index += 1) {
      const size = view.getUint32(32 + index * 4, true);
      const points = this.readPoints(view, offset, size, small);
      for (const item of toLines(points, true)) path.push(item);
      if (closed && points.length > 0) path.push("Z");
      offset += size * (small ? 4 : 8);
    }
    this.context.shape(path as PathData, closed ? both : line);
  }

  private drawMixed(view: DataView, small: boolean) {
    const { context } = this;
    const count = view.getUint32(24, true);
    const points = this.readPoints(view, 28, count, small);
    const types = 28 + count * (small ? 4 : 8);
    for (let index = 0; index * 2 < points.length; index += 1) {
      if (types + index >= view.byteLength) return;
      const type = view.getUint8(types + index);
      const x = points[index * 2];
      const y = points[index * 2 + 1];
      if ((type & 6) === 6) context.moveTo(x, y);
      else if ((type & 6) === 4) {
        const curve = points.slice(index * 2, index * 2 + 6);
        if (curve.length < 6) return;
        context.continueWith(["C", ...curve], { x: curve[4], y: curve[5] });
        index += 2;
      } else context.lineTo(x, y);
      if ((view.getUint8(types + index) ?? 0) & 1) context.closeFigure();
    }
  }

  private drawText(view: DataView, start: number, isUnicode: boolean) {
    const { context } = this;
    const { font } = context.state;
    const count = Math.min(view.getUint32(start + 8, true), 100_000);
    const offset = view.getUint32(start + 12, true);
    const options = view.getUint32(start + 16, true);
    const widths = view.getUint32(start + 36, true);
    const size = count * (isUnicode ? 2 : 1);
    if (offset + size > view.byteLength) return;
    const bytes = new Uint8Array(view.buffer, view.byteOffset + offset, size);
    const pairs = (options & 0x2000) !== 0;
    const step = pairs ? 8 : 4;
    const dx =
      widths > 0 && widths + count * step <= view.byteLength
        ? Array.from({ length: count }, (_, index) =>
            view.getInt32(widths + index * step, true),
          )
        : undefined;
    let text: string;
    if (options & 0x10) {
      const glyphs = Array.from({ length: count }, (_, index) =>
        view.getUint16(offset + index * 2, true),
      );
      const known = decodeGlyphNumbers(glyphs, normalizeFamily(font.family));
      if (known === undefined && count > 0) {
        context.builder.missing.add("text saved without its characters");
      }
      text = known ?? "";
    } else if (!isUnicode) {
      text = decodeBytes(bytes, getCodepage(font.charset));
    } else {
      // Kept as code units, because each of them has its own width.
      text = decodeUtf16(bytes);
    }
    context.text(
      text,
      view.getInt32(start, true),
      view.getInt32(start + 4, true),
      {
        dx,
        rect: [20, 24, 28, 32].map((at) =>
          view.getInt32(start + at, true),
        ) as unknown as [number, number, number, number],
        isOpaque: (options & 2) !== 0,
        isClipped: (options & 4) !== 0,
        keepsShape: view.getUint32(24, true) !== 2,
      },
    );
  }

  private drawSmallText(view: DataView) {
    const count = Math.min(view.getUint32(16, true), 100_000);
    const options = view.getUint32(20, true);
    const isUnicode = (options & 0x200) === 0;
    const hasRect = (options & 0x100) === 0;
    const offset = hasRect ? 52 : 36;
    const size = count * (isUnicode ? 2 : 1);
    if (offset + size > view.byteLength) return;
    const bytes = new Uint8Array(view.buffer, view.byteOffset + offset, size);
    this.context.text(
      isUnicode
        ? decodeUtf16(bytes)
        : decodeBytes(bytes, getCodepage(this.context.state.font.charset)),
      view.getInt32(8, true),
      view.getInt32(12, true),
      { keepsShape: view.getUint32(24, true) !== 2 },
    );
  }

  /** The bitmap commands that share one layout up to the source position. */
  private drawBitmap(type: number, view: DataView) {
    const { context } = this;
    const int = (offset: number) => view.getInt32(offset, true);
    if (view.byteLength < 100) return;
    const place = { x: int(24), y: int(28), width: int(32), height: int(36) };
    const rop = view.getUint32(40, true);
    const picture = this.readPicture(
      view,
      int(84),
      int(88),
      int(92),
      int(96),
      int(80) === 1,
      type === 114 && view.getUint8(43) === 1 ? "premultiplied" : undefined,
    );
    if (!picture) {
      if (type !== 114 && type !== 116 && int(88) === 0) {
        context.patternBlock(place, rop);
      }
      return;
    }
    const hasSize = type !== 76 && type !== 78 && view.byteLength >= 108;
    let image = picture;
    const depthAt = int(84) + 14;
    const isMono =
      depthAt + 2 <= view.byteLength && view.getUint16(depthAt, true) === 1;
    if (isMono && int(88) <= 40 && !isEncoded(picture)) {
      const { textColor, backColor } = context.state;
      image = recolorMono(
        picture,
        [textColor.r, textColor.g, textColor.b],
        [backColor.r, backColor.g, backColor.b],
      );
    }
    const source = getSourceBox(
      image,
      int(44),
      int(48),
      hasSize ? int(100) : place.width,
      hasSize ? int(104) : place.height,
      false,
    );
    if (type === 114) {
      return context.image(
        image,
        place,
        source,
        0xcc0020,
        view.getUint8(42) / 255,
      );
    }
    if (type === 116) {
      return context.image(
        isEncoded(image) ? image : removeColor(image, readColor(rop)),
        place,
        source,
        0xcc0020,
      );
    }
    if (type === 78) return this.drawMasked(view, image, place, source, rop);
    context.image(image, place, source, rop);
  }

  private drawMasked(
    view: DataView,
    image: Picture,
    place: Box,
    source: Box | undefined,
    rop: number,
  ) {
    const int = (offset: number) => view.getInt32(offset, true);
    const hasMask = view.byteLength >= 128 && int(116) > 0;
    // Office describes "copy where the mask is set" with this code.
    const mask = hasMask
      ? this.readPicture(view, int(112), int(116), int(120), int(124), false)
      : undefined;
    if (
      mask &&
      !isEncoded(mask) &&
      !isEncoded(image) &&
      mask.width === image.width &&
      mask.height === image.height
    ) {
      const data = image.data.slice();
      for (let at = 0; at < data.length; at += 4) {
        data[at + 3] = mask.data[at] > 127 ? 255 : 0;
      }
      return this.context.image({ ...image, data }, place, source, 0xcc0020);
    }
    this.context.image(image, place, source, hasMask ? 0xcc0020 : rop);
  }

  private drawParallelogram(view: DataView) {
    const int = (offset: number) => view.getInt32(offset, true);
    if (view.byteLength < 140) return;
    const picture = this.readPicture(
      view,
      int(96),
      int(100),
      int(104),
      int(108),
      int(92) === 1,
    );
    if (!picture) return;
    const { context } = this;
    const [ax, ay, bx, by, cx, cy] = [24, 28, 32, 36, 40, 44].map(int);
    context.builder.add({
      type: "image",
      image: picture,
      source: getSourceBox(picture, int(48), int(52), int(56), int(60), false),
      matrix: multiply(
        [bx - ax, by - ay, cx - ax, cy - ay, ax, ay],
        context.matrix,
      ),
      opacity: 1,
      clip: context.state.clip,
      blend: "normal",
    });
  }

  private drawGradient(view: DataView) {
    const { context } = this;
    const count = view.getUint32(24, true);
    const shapes = view.getUint32(28, true);
    const mode = view.getUint32(32, true);
    const start = 36 + count * 16;
    if (start > view.byteLength) return;
    const vertex = (index: number) => {
      const at = 36 + index * 16;
      if (index >= count) return undefined;
      const point = context.toPicture(
        view.getInt32(at, true),
        view.getInt32(at + 4, true),
      );
      return {
        ...point,
        color: {
          r: view.getUint8(at + 9),
          g: view.getUint8(at + 11),
          b: view.getUint8(at + 13),
          a: 1,
        },
      };
    };
    const { clip } = context.state;
    const step = mode === 2 ? 12 : 8;
    for (let index = 0; index < shapes; index += 1) {
      const at = start + index * step;
      if (at + step > view.byteLength) return;
      const a = vertex(view.getUint32(at, true));
      const b = vertex(view.getUint32(at + 4, true));
      if (!a || !b) continue;
      if (mode === 2) {
        const c = vertex(view.getUint32(at + 8, true));
        if (c) drawTriangle(context.builder, clip, a, b, c);
        continue;
      }
      const paint: Paint = {
        type: "linear",
        x1: a.x,
        y1: a.y,
        x2: mode === 0 ? b.x : a.x,
        y2: mode === 0 ? a.y : b.y,
        stops: [
          { offset: 0, color: a.color },
          { offset: 1, color: b.color },
        ],
      };
      context.builder.add({
        type: "path",
        path: rectPath(a.x, a.y, b.x, b.y),
        fill: paint,
        evenOdd: false,
        clip,
        blend: "normal",
      });
    }
  }

  private createPen(view: DataView, extended: boolean): EmfObject {
    const style = view.getUint32(extended ? 28 : 12, true);
    if (!extended) {
      const width = Math.abs(view.getInt32(16, true));
      return {
        type: "pen",
        pen: {
          style,
          width,
          color: readColor(view.getUint32(24, true)),
          cosmetic: width === 0,
          solidWhenWide: true,
        },
      };
    }
    const count = Math.min(view.getUint32(48, true), 32);
    const isUser = (style & 15) === 7;
    const dash: number[] = [];
    for (let index = 0; isUser && index < count; index += 1) {
      const at = 52 + index * 4;
      if (at + 4 <= view.byteLength) dash.push(view.getUint32(at, true));
    }
    const isHollow = view.getUint32(36, true) === 1;
    return {
      type: "pen",
      pen: {
        style: isHollow ? 5 : style,
        width: view.getUint32(32, true),
        color: readColor(view.getUint32(40, true)),
        dash: dash.some((value) => value > 0) ? dash : undefined,
        cosmetic: (style & 0x10000) === 0,
      },
    };
  }

  private createBrush(view: DataView): EmfObject {
    const style = view.getUint32(12, true);
    const color = readColor(view.getUint32(16, true));
    return {
      type: "brush",
      brush:
        style === 1
          ? { type: "none" }
          : style === 2
            ? { type: "hatch", color, style: view.getUint32(20, true) }
            : { type: "solid", color },
    };
  }

  play(type: number, view: DataView) {
    const { context } = this;
    const { state } = context;
    const int = (offset: number) => view.getInt32(offset, true);
    const uint = (offset: number) => view.getUint32(offset, true);
    const point = (offset: number) => ({ x: int(offset), y: int(offset + 4) });
    const matrix = (offset: number) =>
      [0, 4, 8, 12, 16, 20].map((at) =>
        view.getFloat32(offset + at, true),
      ) as unknown as Matrix;
    const box = (offset: number) =>
      [
        int(offset),
        int(offset + 4),
        int(offset + 8),
        int(offset + 12),
      ] as const;

    if (ignoredRecords.has(type)) return;
    switch (type) {
      case 2:
      case 3:
      case 4:
      case 5:
      case 6:
        return this.drawPoly(type, view, false);
      case 85:
      case 86:
      case 87:
      case 88:
      case 89:
        return this.drawPoly(type - 83, view, true);
      case 7:
      case 8:
        return this.drawPolyPoly(view, false, type === 8);
      case 90:
      case 91:
        return this.drawPolyPoly(view, true, type === 91);
      case 56:
      case 92:
        return this.drawMixed(view, type === 92);

      case 9:
        return context.update({ windowSize: point(8) });
      case 10:
        return context.update({ windowOrigin: point(8) });
      case 11:
        return context.update({ viewportSize: point(8) });
      case 12:
        return context.update({ viewportOrigin: point(8) });
      case 17:
        return context.setMapMode(uint(8));
      case 31:
      case 32: {
        const scale = (value: number, index: number) =>
          (value * int(8 + index * 8)) / (int(12 + index * 8) || 1) || value;
        const key = type === 31 ? "viewportSize" : "windowSize";
        return context.update({
          [key]: { x: scale(state[key].x, 0), y: scale(state[key].y, 1) },
        });
      }
      case 35:
        return context.update({ world: cleanMatrix(matrix(8)) });
      case 36: {
        const mode = uint(32);
        const next = cleanMatrix(matrix(8));
        return context.update({
          world:
            mode === 1
              ? identity
              : mode === 2
                ? multiply(next, state.world)
                : mode === 3
                  ? multiply(state.world, next)
                  : next,
        });
      }
      case 33:
        return context.save();
      case 34:
        return context.restore(int(8));

      case 13:
        return context.update({ brushOrigin: point(8) });
      case 20:
        return context.update({ rop2: uint(8) });
      case 18:
        return context.update({ opaque: uint(8) !== 1 });
      case 19:
        return context.update({ evenOdd: uint(8) !== 2 });
      case 22:
        return context.update({ textAlign: uint(8) });
      case 25:
        return context.update({ backColor: readColor(uint(8)) });
      case 24:
        return context.update({ textColor: readColor(uint(8)) });
      case 58:
        return context.update({ miterLimit: Math.max(1, uint(8)) });

      case 27:
        return context.moveTo(int(8), int(12));
      case 54:
        return context.lineTo(int(8), int(12));
      case 15:
        return context.fillPicturePath(
          context.rectInPicture(int(8), int(12), int(8) + 1, int(12) + 1),
          { type: "solid", color: readColor(uint(16)) },
          true,
        );
      case 42:
        return context.shape(ellipsePath(...box(8)), both);
      case 43:
        return context.shape(rectPath(...box(8)), both);
      case 44:
        return context.shape(
          roundedRectPath(...box(8), int(24), int(28)),
          both,
        );
      case 45:
      case 46:
      case 47:
      case 55:
        return this.drawArc(type, view);
      case 41:
        return this.drawAngleArc(view);
      case 57:
        return context.update({ clockwise: uint(8) === 2 });

      case 29:
        return context.excludeClip(context.rectInPicture(...box(8)));
      case 30:
        return context.setClip(context.rectInPicture(...box(8)), true, 1);
      case 67:
        return this.clipToPath(uint(8));
      case 75: {
        const size = uint(8);
        return context.setClip(
          size > 0 ? readRegion(view, 16, size) : undefined,
          false,
          uint(12),
        );
      }
      case 71:
        return this.fillRegion(
          readRegion(view, 32, uint(24)),
          this.getBrush(uint(28)),
        );
      case 72:
        return this.frameRegion(view);
      case 74:
        return this.fillRegion(readRegion(view, 28, uint(24)), state.brush);
      case 73:
        return context.withRop2(6, () =>
          this.fillRegion(readRegion(view, 28, uint(24)), {
            type: "solid",
            color: black,
          }),
        );

      case 59:
        return context.beginPath();
      case 60:
        return context.endPath();
      case 61:
        return context.closeFigure();
      case 62:
        return context.drawPath(true, false);
      case 63:
        return context.drawPath(true, true);
      case 64:
        return context.drawPath(false, true);
      case 68:
        return context.abortPath();

      case 37:
        return this.select(uint(8));
      case 38:
        this.objects.set(uint(8), this.createPen(view, false));
        return;
      case 95:
        this.objects.set(uint(8), this.createPen(view, true));
        return;
      case 39:
        this.objects.set(uint(8), this.createBrush(view));
        return;
      case 40:
        this.objects.delete(uint(8));
        return;
      case 82:
        this.objects.set(uint(8), { type: "font", font: readFont(view, 12) });
        return;
      case 93:
      case 94: {
        const image = this.readPicture(
          view,
          uint(16),
          uint(20),
          uint(24),
          uint(28),
          uint(12) === 1,
        );
        this.objects.set(
          uint(8),
          image
            ? {
                type: "brush",
                brush: { type: "pattern", image, mono: type === 93 },
              }
            : solid(gray(192)),
        );
        return;
      }

      case 83:
      case 84:
        return this.drawText(view, 36, type === 84);
      case 96:
      case 97: {
        const count = Math.min(uint(36), 10_000);
        for (let index = 0; index < count; index += 1) {
          this.drawText(view, 40 + index * 40, type === 97);
        }
        return;
      }
      case 108:
        return this.drawSmallText(view);

      case 76:
      case 77:
      case 78:
      case 114:
      case 116:
        return this.drawBitmap(type, view);
      case 79:
        return this.drawParallelogram(view);
      case 80: {
        const image = this.readPicture(
          view,
          int(48),
          int(52),
          int(56),
          int(60),
          int(64) === 1,
        );
        if (!image) return;
        return context.image(
          image,
          { x: int(24), y: int(28), width: int(40), height: int(44) },
          getSourceBox(image, int(32), int(36), int(40), int(44), true),
          0xcc0020,
        );
      }
      case 81: {
        const place = {
          x: int(24),
          y: int(28),
          width: int(72),
          height: int(76),
        };
        const image = this.readPicture(
          view,
          int(48),
          int(52),
          int(56),
          int(60),
          int(64) === 1,
        );
        if (!image) {
          if (int(52) === 0) context.patternBlock(place, uint(68));
          return;
        }
        return context.image(
          image,
          place,
          getSourceBox(image, int(32), int(36), int(40), int(44), true),
          uint(68),
        );
      }
      case 118:
        return this.drawGradient(view);
      case 53:
        context.builder.missing.add("areas filled with the paint bucket");
        return;
      default:
        context.builder.missing.add("rarely used drawing commands");
    }
  }

  private drawArc(type: number, view: DataView) {
    const { context } = this;
    const [left, top, right, bottom] = [8, 12, 16, 20].map((offset) =>
      view.getInt32(offset, true),
    );
    const from = { x: view.getInt32(24, true), y: view.getInt32(28, true) };
    const to = { x: view.getInt32(32, true), y: view.getInt32(36, true) };
    const arc = context.arcPath([left, top, right, bottom], from, to);
    if (type === 45) return context.shape(arc, line);
    if (type === 55) {
      const last = {
        x: arc[arc.length - 2] as number,
        y: arc[arc.length - 1] as number,
      };
      return context.continueWith(["L", ...arc.slice(1)], last);
    }
    context.shape(
      type === 46
        ? [...arc, "Z"]
        : [...arc, "L", (left + right) / 2, (top + bottom) / 2, "Z"],
      both,
    );
  }

  private drawAngleArc(view: DataView) {
    const { context } = this;
    const x = view.getInt32(8, true);
    const y = view.getInt32(12, true);
    const radius = view.getUint32(16, true);
    const start = (-view.getFloat32(20, true) * Math.PI) / 180;
    const sweep = (-view.getFloat32(24, true) * Math.PI) / 180;
    if (!Number.isFinite(start) || !Number.isFinite(sweep)) return;
    const path = arcAround(
      x,
      y,
      radius,
      start,
      Math.max(-7, Math.min(7, sweep)),
    );
    context.continueWith(path, {
      x: path[path.length - 2] as number,
      y: path[path.length - 1] as number,
    });
  }

  private clipToPath(mode: number) {
    const { context } = this;
    const path = context.path as PathData | undefined;
    context.abortPath();
    if (path) context.setClip(path, context.state.evenOdd, mode);
  }

  private fillRegion(region: PathData, brush: Brush) {
    this.context.fillPicturePath(
      transformPath(region, this.context.matrix),
      brush,
      false,
    );
  }

  private frameRegion(view: DataView) {
    const region = readRegion(view, 40, view.getUint32(24, true));
    const brush = this.getBrush(view.getUint32(28, true));
    if (brush.type !== "solid") return;
    const { context } = this;
    context.builder.add({
      type: "path",
      path: transformPath(region, context.matrix),
      evenOdd: false,
      stroke: {
        paint: { type: "solid", color: brush.color },
        width: 0,
        dash: [],
        cap: "butt",
        join: "miter",
        miterLimit: 10,
      },
      clip: context.state.clip,
      blend: "normal",
    });
  }
}

function toLines(points: readonly number[], startsHere: boolean): PathData {
  const path: (string | number)[] = [];
  for (let index = 0; index + 1 < points.length; index += 2) {
    path.push(
      startsHere && index === 0 ? "M" : "L",
      points[index],
      points[index + 1],
    );
  }
  return path as PathData;
}

function toBeziers(points: readonly number[], startsHere: boolean): PathData {
  const path: (string | number)[] = startsHere
    ? ["M", points[0], points[1]]
    : [];
  for (let index = startsHere ? 2 : 0; index + 5 < points.length; index += 6) {
    path.push("C", ...points.slice(index, index + 6));
  }
  return path as PathData;
}

function arcAround(
  x: number,
  y: number,
  radius: number,
  start: number,
  sweep: number,
): PathData {
  return [
    "L",
    x + radius * Math.cos(start),
    y + radius * Math.sin(start),
    ...arcCurves(x, y, radius, radius, start, sweep),
  ];
}

/** Some files store rotations with broken numbers. Treat those as none. */
function cleanMatrix(matrix: Matrix): Matrix {
  return matrix.every(Number.isFinite) ? matrix : identity;
}

function removeColor(
  image: {
    width: number;
    height: number;
    data: Uint8ClampedArray<ArrayBuffer>;
  },
  color: Color,
) {
  const data = image.data.slice();
  for (let at = 0; at < data.length; at += 4) {
    if (
      data[at] === color.r &&
      data[at + 1] === color.g &&
      data[at + 2] === color.b
    ) {
      data[at + 3] = 0;
    }
  }
  return { width: image.width, height: image.height, data };
}

interface ParseOptions {
  readonly bytes: Uint8Array;
  readonly budget: Budget;
  /** Plays a picture inside the picture. */
  readonly parseNested: (bytes: Uint8Array) => Drawing | undefined;
}

interface EmfRecord {
  readonly type: number;
  readonly view: DataView;
}

function readRecords(bytes: Uint8Array) {
  const file = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const records: EmfRecord[] = [];
  let offset = 0;
  while (offset + 8 <= bytes.length) {
    const type = file.getUint32(offset, true);
    const size = file.getUint32(offset + 4, true);
    if (type === 14) return { records, complete: true };
    if (size < 8 || size % 4 !== 0 || offset + size > bytes.length) break;
    records.push({
      type,
      view: new DataView(bytes.buffer, bytes.byteOffset + offset, size),
    });
    offset += size;
  }
  return { records, complete: false };
}

/** The commands of the newer format, which travel inside comments. */
function getPlusData({ type, view }: EmfRecord) {
  if (
    type !== 70 ||
    view.byteLength < 28 ||
    view.getUint32(12, true) !== plusSignature
  ) {
    return undefined;
  }
  const size = Math.min(view.getUint32(8, true) - 4, view.byteLength - 16);
  return size > 0
    ? new DataView(view.buffer, view.byteOffset + 16, size)
    : undefined;
}

function getOverlap(first: Box, second: Box) {
  const width =
    Math.min(first.x + first.width, second.x + second.width) -
    Math.max(first.x, second.x);
  const height =
    Math.min(first.y + first.height, second.y + second.height) -
    Math.max(first.y, second.y);
  return Math.max(0, width) * Math.max(0, height);
}

function readHeader(bytes: Uint8Array) {
  const file = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const int = (offset: number) => file.getInt32(offset, true);
  const device = { x: int(72), y: int(76) };
  const millimeters = { x: int(80), y: int(84) };
  const isKnown =
    device.x > 0 && device.y > 0 && millimeters.x > 0 && millimeters.y > 0;
  const dotsPerMm = isKnown
    ? { x: device.x / millimeters.x, y: device.y / millimeters.y }
    : { x: 96 / 25.4, y: 96 / 25.4 };
  const bounds = {
    x: int(8),
    y: int(12),
    width: int(16) - int(8) + 1,
    height: int(20) - int(12) + 1,
  };
  const frame = {
    x: (int(24) / 100) * dotsPerMm.x,
    y: (int(28) / 100) * dotsPerMm.y,
    width: ((int(32) - int(24)) / 100) * dotsPerMm.x,
    height: ((int(36) - int(28)) / 100) * dotsPerMm.y,
  };
  const hasFrame = frame.width >= 1 && frame.height >= 1;
  const hasBounds = bounds.width > 1 && bounds.height > 1;
  // Some programs store a frame that misses their own drawing.
  const isMissed =
    hasBounds && getOverlap(bounds, frame) < 0.1 * bounds.width * bounds.height;
  // Enterprise Architect leaves out that its y axis points upwards.
  const isFlipped =
    isMissed &&
    getOverlap({ ...bounds, y: -bounds.y - bounds.height }, frame) >
      0.5 * bounds.width * bounds.height;
  const view =
    hasFrame && (!isMissed || isFlipped)
      ? frame
      : hasBounds
        ? bounds
        : undefined;
  return {
    view,
    isFlipped,
    dotsPerMm,
    viewportSize: isKnown ? device : { x: 1000, y: 1000 },
  };
}

export function parseEmf({
  bytes,
  budget,
  parseNested,
}: ParseOptions): Drawing {
  if (!isEmf(bytes)) throw new MetafileError("not-metafile");
  const { records, complete } = readRecords(bytes);
  const { view, isFlipped, dotsPerMm, viewportSize } = readHeader(bytes);
  const cssPixel = (dotsPerMm.x * 25.4) / 96;

  const play = (usesPlus: boolean) => {
    const builder = new DrawingBuilder(budget);
    const context = new DeviceContext(builder, {
      dotsPerMm,
      cssPixel,
      viewportSize,
    });
    if (isFlipped) context.update({ viewportSize: { x: 1, y: -1 } });
    const player = new EmfPlayer(context, budget);
    const plus = usesPlus
      ? new EmfPlusPlayer(builder, cssPixel, parseNested)
      : undefined;
    for (const record of records) {
      const data = plus && getPlusData(record);
      if (data) plus.play(data);
      // Beside the newer commands, the old ones only repeat the picture for
      // programs that do not know them.
      else if (!plus || plus.allowsOldRecords) {
        try {
          player.play(record.type, record.view);
        } catch (error) {
          // A record that is shorter than it should be.
          if (!(error instanceof RangeError)) throw error;
          builder.missing.add("damaged drawing commands");
        }
      }
    }
    return { builder, plus };
  };

  const hasPlus = records.some((record) => getPlusData(record));
  let result = play(hasPlus);
  if (
    hasPlus &&
    (result.builder.operations.length === 0 ||
      (result.plus?.isDual && result.builder.missing.size > 0))
  ) {
    const old = play(false);
    if (
      old.builder.operations.length > 0 &&
      (result.builder.operations.length === 0 ||
        old.builder.missing.size < result.builder.missing.size)
    ) {
      result = old;
    }
  }

  const { builder } = result;
  const drawn = getOperationsBox(builder.operations);
  if (!drawn) throw new MetafileError(complete ? "empty" : "damaged");
  const area = view ?? {
    ...drawn,
    width: Math.max(1, drawn.width),
    height: Math.max(1, drawn.height),
  };
  if (!complete) builder.missing.add("the end of the file, which is cut off");
  return {
    view: area,
    width: area.width / cssPixel,
    height: area.height / ((dotsPerMm.y * 25.4) / 96),
    operations: builder.operations,
    missing: [...builder.missing],
  };
}
