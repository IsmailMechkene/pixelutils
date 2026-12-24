import { decodeBytes, trimNull } from "@/lib/file-tools/text";

import { createTile, decodeDeviceBitmap, decodeDib } from "./dib";
import {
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
  type Drawing,
  type Picture,
} from "./drawing";
import { getCodepage } from "./fonts";
import {
  ellipsePath,
  rectPath,
  roundedRectPath,
  transformPath,
  type Box,
  type PathData,
} from "./geometry";

export const placeableKey = 0x9ac6cdd7;

type WmfObject =
  | { readonly type: "pen"; readonly pen: Pen }
  | { readonly type: "brush"; readonly brush: Brush }
  | { readonly type: "font"; readonly font: Font }
  | { readonly type: "region"; readonly path: PathData }
  | { readonly type: "other" };

interface WmfRecord {
  readonly code: number;
  /** The parameters, without the size and the code. */
  readonly view: DataView;
}

export function isWmf(bytes: Uint8Array): boolean {
  if (bytes.length < 18) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) === placeableKey) return bytes.length >= 40;
  const type = view.getUint16(0, true);
  const version = view.getUint16(4, true);
  return (
    (type === 1 || type === 2) &&
    view.getUint16(2, true) === 9 &&
    (version === 0x100 || version === 0x300)
  );
}

function readRecords(bytes: Uint8Array, start: number) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const records: WmfRecord[] = [];
  let offset = start;
  let complete = false;
  while (offset + 6 <= bytes.length) {
    const size = view.getUint32(offset, true) * 2;
    const code = view.getUint16(offset + 4, true);
    if (code === 0) {
      complete = true;
      break;
    }
    if (size < 6) break;
    const end = Math.min(bytes.length, offset + size);
    records.push({
      code,
      view: new DataView(
        bytes.buffer,
        bytes.byteOffset + offset + 6,
        end - offset - 6,
      ),
    });
    if (offset + size > bytes.length) break;
    offset += size;
  }
  return { records, complete };
}

/**
 * Newer programs hide a complete EMF inside comments of the WMF. It holds more
 * detail, so it is used instead.
 */
function findHiddenEmf(records: readonly WmfRecord[]) {
  const parts: Uint8Array[] = [];
  let total = 0;
  let expected = 0;
  for (const { code, view } of records) {
    if (
      code !== 0x626 ||
      view.byteLength < 38 ||
      view.getUint16(0, true) !== 15 ||
      view.getUint32(4, true) !== 0x43464d57 ||
      view.getUint32(8, true) !== 1
    ) {
      continue;
    }
    const size = view.getUint32(26, true);
    expected = view.getUint32(34, true);
    const part = new Uint8Array(
      view.buffer,
      view.byteOffset + 38,
      Math.min(size, view.byteLength - 38),
    );
    parts.push(part);
    total += part.length;
  }
  if (total === 0 || total < expected) return undefined;
  const output = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

function readFont(view: DataView): Font {
  if (view.byteLength < 18) return defaultFont;
  const charset = view.getUint8(13);
  const name = new Uint8Array(
    view.buffer,
    view.byteOffset + 18,
    Math.min(32, view.byteLength - 18),
  );
  const end = name.indexOf(0);
  return {
    height: view.getInt16(0, true),
    width: view.getInt16(2, true),
    escapement: view.getInt16(4, true),
    weight: view.getInt16(8, true),
    italic: view.getUint8(10) !== 0,
    underline: view.getUint8(11) !== 0,
    strikeout: view.getUint8(12) !== 0,
    charset,
    family: trimNull(
      decodeBytes(end < 0 ? name : name.subarray(0, end), getCodepage(charset)),
    ),
  };
}

function readRegion(view: DataView): PathData {
  const path: (string | number)[] = [];
  const scans = view.byteLength >= 22 ? view.getUint16(10, true) : 0;
  let offset = 22;
  for (let scan = 0; scan < scans && offset + 6 <= view.byteLength; scan += 1) {
    const count = view.getUint16(offset, true);
    const top = view.getInt16(offset + 2, true);
    const bottom = view.getInt16(offset + 4, true);
    offset += 6;
    if (offset + count * 2 + 2 > view.byteLength) break;
    for (let index = 0; index + 1 < count; index += 2) {
      path.push(
        ...rectPath(
          view.getInt16(offset + index * 2, true),
          top,
          view.getInt16(offset + index * 2 + 2, true),
          bottom,
        ),
      );
    }
    offset += count * 2 + 2;
  }
  return path as PathData;
}

/** Splits a string into characters and adds up the widths of their bytes. */
function readText(
  bytes: Uint8Array,
  widths: readonly number[] | undefined,
  charset: number,
) {
  const codepage = getCodepage(charset);
  const isDoubleByte = [932, 936, 949, 950].includes(codepage);
  // Symbol fonts number their signs, so no code page applies.
  const text =
    charset === 2
      ? String.fromCharCode(...bytes)
      : decodeBytes(bytes, codepage);
  if (!widths || !isDoubleByte || text.length === bytes.length) {
    return { text, dx: widths };
  }
  const dx: number[] = [];
  for (let index = 0; index < bytes.length; index += 1) {
    const byte = bytes[index];
    const isLead =
      byte >= 0x81 &&
      byte !== 0xff &&
      !(codepage === 932 && byte >= 0xa0 && byte <= 0xdf);
    let width = widths[index] ?? 0;
    if (isLead && index + 1 < bytes.length) {
      index += 1;
      width += widths[index] ?? 0;
    }
    dx.push(width);
  }
  return { text, dx };
}

/** The source rectangle, counted from the top as in the decoded image. */
export function getSourceBox(
  image: Picture,
  x: number,
  y: number,
  width: number,
  height: number,
  fromBottom: boolean,
): Box | undefined {
  if (isEncoded(image) || !width || !height) return undefined;
  const top = fromBottom ? image.height - y - height : y;
  if (
    x === 0 &&
    top === 0 &&
    width === image.width &&
    height === image.height
  ) {
    return undefined;
  }
  return { x, y: top, width, height };
}

interface WmfInput {
  readonly bytes: Uint8Array;
  readonly budget: Budget;
  readonly missing?: Set<string>;
  /** Plays an EMF found inside. */
  readonly parseEmf: (bytes: Uint8Array) => Drawing | undefined;
}

export function parseWmf({
  bytes,
  budget,
  missing,
  parseEmf,
}: WmfInput): Drawing {
  if (!isWmf(bytes)) throw new MetafileError("not-metafile");
  const file = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const placeable = file.getUint32(0, true) === placeableKey;
  // Copies inside EMF files have two more bytes behind the first header.
  const start = !placeable ? 0 : file.getUint16(22, true) === 0 ? 24 : 22;
  const { records, complete } = readRecords(bytes, start + 18);
  if (records.length === 0) {
    throw new MetafileError(complete ? "empty" : "damaged");
  }
  const hidden = findHiddenEmf(records);
  const drawing = hidden && parseEmf(hidden);
  if (drawing) return drawing;

  // Where the picture lies in the coordinates of the file.
  let area: Box | undefined;
  let unitsPerInch = 0;
  if (placeable) {
    const [left, top, right, bottom] = [6, 8, 10, 12].map((offset) =>
      file.getInt16(offset, true),
    );
    unitsPerInch = file.getUint16(14, true);
    area = { x: left, y: top, width: right - left, height: bottom - top };
  }
  if (!area?.width || !area.height) {
    const size = records.find(
      ({ code, view }) =>
        code === 0x20c &&
        view.byteLength >= 4 &&
        view.getInt16(0, true) !== 0 &&
        view.getInt16(2, true) !== 0,
    )?.view;
    const origin = records.find(
      ({ code, view }) => code === 0x20b && view.byteLength >= 4,
    )?.view;
    area = size && {
      x: origin?.getInt16(2, true) ?? 0,
      y: origin?.getInt16(0, true) ?? 0,
      width: size.getInt16(2, true),
      height: size.getInt16(0, true),
    };
    unitsPerInch = 0;
  }
  const known = area !== undefined;
  const { x, y, width, height } = area ?? {
    x: 0,
    y: 0,
    width: 1000,
    height: 1000,
  };
  const paperWidth = Math.abs(width);
  const paperHeight = Math.abs(height);
  const longest = Math.max(paperWidth, paperHeight);
  // Without a scale in the file, pick a size that fits a screen.
  const cssPixel = unitsPerInch
    ? unitsPerInch / 96
    : Math.max(1, longest / 800);

  const builder = new DrawingBuilder(budget, missing);
  const context = new DeviceContext(
    builder,
    {
      cssPixel,
      dotsPerMm: { x: 1, y: 1 },
      viewportSize: { x: paperWidth, y: paperHeight },
    },
    true,
  );
  context.update({
    mapMode: 8,
    windowOrigin: { x, y },
    windowSize: { x: width, y: height },
    viewportSize: { x: paperWidth, y: paperHeight },
  });
  const objects: (WmfObject | undefined)[] = [];
  for (const record of records) playRecord(record, context, objects, budget);

  const drawn = getOperationsBox(builder.operations);
  if (!drawn) throw new MetafileError(complete ? "empty" : "damaged");
  const view = known
    ? { x: 0, y: 0, width: paperWidth, height: paperHeight }
    : {
        ...drawn,
        width: Math.max(1, drawn.width),
        height: Math.max(1, drawn.height),
      };
  const pixel = known
    ? cssPixel
    : Math.max(1, Math.max(view.width, view.height) / 800);
  if (!complete) builder.missing.add("the end of the file, which is cut off");
  return {
    view,
    width: view.width / pixel,
    height: view.height / pixel,
    operations: builder.operations,
    missing: [...builder.missing],
  };
}

/** Reads rows of 16 bit numbers, with 0 for whatever is missing. */
function createReader(view: DataView) {
  return (index: number) =>
    index * 2 + 2 <= view.byteLength ? view.getInt16(index * 2, true) : 0;
}

function readPoints(view: DataView, start: number, count: number) {
  const available = Math.floor((view.byteLength - start) / 4);
  const path: (string | number)[] = [];
  for (let index = 0; index < Math.min(count, available); index += 1) {
    path.push(
      index === 0 ? "M" : "L",
      view.getInt16(start + index * 4, true),
      view.getInt16(start + index * 4 + 2, true),
    );
  }
  return path as PathData;
}

const both = { fill: true, stroke: true };

function playRecord(
  { code, view }: WmfRecord,
  context: DeviceContext,
  objects: (WmfObject | undefined)[],
  budget: Budget,
) {
  const at = createReader(view);
  const { state, builder } = context;
  const bytesFrom = (offset: number) =>
    new Uint8Array(
      view.buffer,
      view.byteOffset + offset,
      Math.max(0, view.byteLength - offset),
    );
  const create = (object: WmfObject) => {
    const free = objects.findIndex((item) => item === undefined);
    if (free >= 0) objects[free] = object;
    else objects.push(object);
  };
  const color = (index: number) =>
    readColor((at(index) & 0xffff) | ((at(index + 1) & 0xffff) << 16));
  const box = (index: number) =>
    [at(index + 3), at(index + 2), at(index + 1), at(index)] as const;
  const region = (index: number) => {
    const object = objects[at(index)];
    return object?.type === "region"
      ? transformPath(object.path, context.matrix)
      : undefined;
  };
  const brush = (index: number) => {
    const object = objects[at(index)];
    return object?.type === "brush" ? object.brush : state.brush;
  };

  switch (code) {
    case 0x201:
      return context.update({ backColor: color(0) });
    case 0x102:
      return context.update({ opaque: at(0) !== 1 });
    case 0x103:
      return context.setMapMode(at(0));
    case 0x104:
      return context.update({ rop2: at(0) });
    case 0x106:
      return context.update({ evenOdd: at(0) !== 2 });
    case 0x108:
      return context.update({ charExtra: at(0) });
    case 0x209:
      return context.update({ textColor: color(0) });
    case 0x12e:
      return context.update({ textAlign: at(0) });
    case 0x20b:
      return context.update({ windowOrigin: { x: at(1), y: at(0) } });
    case 0x20c:
      if (at(0) && at(1)) {
        context.update({ windowSize: { x: at(1), y: at(0) } });
      }
      return;
    case 0x20f:
      return context.update({
        windowOrigin: {
          x: state.windowOrigin.x + at(1),
          y: state.windowOrigin.y + at(0),
        },
      });
    case 0x410:
      if (at(0) && at(1) && at(2) && at(3)) {
        context.update({
          windowSize: {
            x: (state.windowSize.x * at(3)) / at(2),
            y: (state.windowSize.y * at(1)) / at(0),
          },
        });
      }
      return;
    case 0x412:
      if (at(0) && at(1) && at(2) && at(3)) {
        context.update({
          viewportSize: {
            x: (state.viewportSize.x * at(3)) / at(2),
            y: (state.viewportSize.y * at(1)) / at(0),
          },
        });
      }
      return;
    case 0x1e:
      return context.save();
    case 0x127:
      return context.restore(at(0));

    case 0x214:
      return context.moveTo(at(1), at(0));
    case 0x213:
      return context.lineTo(at(1), at(0));
    case 0x324:
      return context.shape([...readPoints(view, 2, at(0)), "Z"], both);
    case 0x325:
      return context.shape(readPoints(view, 2, at(0)), {
        fill: false,
        stroke: true,
      });
    case 0x538: {
      const count = Math.max(0, at(0));
      const path: (string | number)[] = [];
      let offset = 2 + count * 2;
      for (let index = 0; index < count; index += 1) {
        const points = Math.max(0, at(1 + index));
        for (const item of readPoints(view, offset, points)) path.push(item);
        if (points > 0) path.push("Z");
        offset += points * 4;
      }
      return context.shape(path as PathData, both);
    }
    case 0x41b:
      return context.shape(rectPath(...box(0)), both);
    case 0x418:
      return context.shape(ellipsePath(...box(0)), both);
    case 0x61c:
      return context.shape(roundedRectPath(...box(2), at(1), at(0)), both);
    case 0x817:
    case 0x81a:
    case 0x830: {
      const frame = box(4);
      const arc = context.arcPath(
        frame,
        { x: at(3), y: at(2) },
        { x: at(1), y: at(0) },
      );
      if (code === 0x817) {
        return context.shape(arc, { fill: false, stroke: true });
      }
      const center = [(frame[0] + frame[2]) / 2, (frame[1] + frame[3]) / 2];
      return context.shape(
        code === 0x830 ? [...arc, "Z"] : [...arc, "L", ...center, "Z"],
        both,
      );
    }
    case 0x41f:
      return context.fillPicturePath(
        context.rectInPicture(at(3), at(2), at(3) + 1, at(2) + 1),
        { type: "solid", color: color(0) },
        true,
      );

    case 0x415:
      return context.excludeClip(context.rectInPicture(...box(0)));
    case 0x416:
      return context.setClip(context.rectInPicture(...box(0)), true, 1);
    case 0x12c:
      return context.setClip(region(0), false, 5);
    case 0x228: {
      const path = region(0);
      if (path) context.fillPicturePath(path, brush(1), false);
      return;
    }
    case 0x12b: {
      const path = region(0);
      if (path) context.fillPicturePath(path, state.brush, false);
      return;
    }

    case 0x521: {
      const count = Math.max(0, at(0));
      const { text } = readText(
        bytesFrom(2).subarray(0, count),
        undefined,
        state.font.charset,
      );
      const place = 1 + Math.ceil(count / 2);
      return context.text(text, at(place + 1), at(place));
    }
    case 0xa32: {
      const count = Math.max(0, at(2));
      const options = at(3);
      const hasRect = (options & 6) !== 0;
      const start = hasRect ? 16 : 8;
      const letters = bytesFrom(start).subarray(0, count);
      const widthsAt = (start + count + (count % 2)) / 2;
      const hasWidths = (widthsAt + count) * 2 <= view.byteLength;
      const { text, dx } = readText(
        letters,
        hasWidths
          ? Array.from({ length: count }, (_, index) => at(widthsAt + index))
          : undefined,
        state.font.charset,
      );
      return context.text(text, at(1), at(0), {
        dx,
        rect: hasRect ? [at(4), at(5), at(6), at(7)] : undefined,
        isOpaque: (options & 2) !== 0,
        isClipped: (options & 4) !== 0,
      });
    }

    case 0x61d:
      return context.patternBlock(
        { x: at(5), y: at(4), width: at(3), height: at(2) },
        view.byteLength >= 4 ? view.getUint32(0, true) : 0,
      );
    case 0x940:
    case 0x922:
    case 0xb41:
    case 0xb23: {
      if (view.byteLength < 14) return;
      const rop = view.getUint32(0, true);
      const stretched = code === 0xb41 || code === 0xb23;
      // The high byte of the code tells the length when there is no image.
      const hasImage = view.byteLength !== (code >> 8) * 2;
      const source = stretched
        ? { height: at(2), width: at(3), y: at(4), x: at(5) }
        : { y: at(2), x: at(3), height: 0, width: 0 };
      const target = (stretched ? 6 : 4) + (hasImage ? 0 : 1);
      const place = {
        height: at(target),
        width: at(target + 1),
        y: at(target + 2),
        x: at(target + 3),
      };
      if (!hasImage) return context.patternBlock(place, rop);
      const data = bytesFrom((target + 4) * 2);
      const image =
        code === 0x940 || code === 0xb41
          ? decodeDib(data, undefined, budget)
          : decodeDeviceBitmap(data, budget);
      if (!image) {
        builder.missing.add("a damaged or unknown picture");
        return;
      }
      return context.image(
        image,
        place,
        getSourceBox(
          image,
          source.x,
          source.y,
          source.width || place.width,
          source.height || place.height,
          false,
        ),
        rop,
      );
    }
    case 0xf43: {
      if (view.byteLength < 22) return;
      const image = decodeDib(bytesFrom(22), undefined, budget, {
        paletteIndexes: at(2) === 1,
      });
      if (!image) {
        builder.missing.add("a damaged or unknown picture");
        return;
      }
      return context.image(
        image,
        { height: at(7), width: at(8), y: at(9), x: at(10) },
        getSourceBox(image, at(6), at(5), at(4), at(3), true),
        view.getUint32(0, true),
      );
    }
    case 0xd33: {
      const image = decodeDib(bytesFrom(18), undefined, budget, {
        paletteIndexes: at(0) === 1,
      });
      if (!image) {
        builder.missing.add("a damaged or unknown picture");
        return;
      }
      return context.image(
        image,
        { height: at(5), width: at(6), y: at(7), x: at(8) },
        getSourceBox(image, at(4), at(3), at(6), at(5), true),
        0xcc0020,
      );
    }

    case 0x12d: {
      const object = objects[at(0)];
      if (object?.type === "pen") context.update({ pen: object.pen });
      else if (object?.type === "brush") {
        context.update({ brush: object.brush });
      } else if (object?.type === "font") {
        context.update({ font: object.font });
      } else if (object?.type === "region") {
        context.setClip(region(0), false, 5);
      }
      return;
    }
    case 0x1f0:
      objects[at(0)] = undefined;
      return;
    case 0x2fa: {
      const width = Math.abs(at(1));
      return create({
        type: "pen",
        pen: {
          style: at(0) & 0xffff,
          width,
          color: color(3),
          cosmetic: width === 0,
          solidWhenWide: true,
        },
      });
    }
    case 0x2fb:
      return create({ type: "font", font: readFont(view) });
    case 0x2fc: {
      const style = at(0);
      return create({
        type: "brush",
        brush:
          style === 1
            ? { type: "none" }
            : style === 2
              ? { type: "hatch", color: color(1), style: at(3) }
              : { type: "solid", color: color(1) },
      });
    }
    case 0x142: {
      const image = decodeDib(bytesFrom(4), undefined, budget, {
        paletteIndexes: at(1) === 1,
      });
      const isMono = view.byteLength >= 20 && view.getUint16(18, true) === 1;
      return create({
        type: "brush",
        brush: image
          ? { type: "pattern", image, mono: at(0) === 3 && isMono }
          : { type: "solid", color: state.backColor },
      });
    }
    case 0x1f9: {
      // The header is followed by 18 unused bytes, then by the pattern.
      const data = bytesFrom(0);
      const merged = new Uint8Array(Math.max(10, data.length - 22));
      merged.set(data.subarray(0, 10));
      merged.set(data.subarray(32), 10);
      const image = decodeDeviceBitmap(merged, budget) ?? createTile([0xff]);
      return create({
        type: "brush",
        brush: { type: "pattern", image, mono: true },
      });
    }
    case 0x6ff:
      return create({ type: "region", path: readRegion(view) });
    case 0xf7:
      return create({ type: "other" });
    case 0x419:
    case 0x548:
      builder.missing.add("areas filled with the paint bucket");
      return;
    default:
      return;
  }
}
