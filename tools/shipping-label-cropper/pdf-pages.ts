import type {
  PDFContext,
  PDFDict,
  PDFDocument,
  PDFObject,
  PDFPage,
  PDFRef,
} from "pdf-lib";

import {
  type Box,
  type Matrix,
  type PageGeometry,
  toQuarterTurn,
  transformBox,
} from "./geometry";

// Places whole PDF pages on other pages without turning them into pictures, so
// barcodes and thin lines stay as sharp as in the original.

type PdfLib = typeof import("pdf-lib");

const letter: Box = { left: 0, bottom: 0, right: 612, top: 792 };
const maxAnnotations = 2000;

function readNumbers(lib: PdfLib, value: PDFObject | undefined, count: number) {
  if (!(value instanceof lib.PDFArray) || value.size() < count) {
    return undefined;
  }
  const numbers: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const item = value.lookup(index);
    if (!(item instanceof lib.PDFNumber)) return undefined;
    numbers.push(item.asNumber());
  }
  return numbers.every(Number.isFinite) ? numbers : undefined;
}

function readBox(lib: PdfLib, value: PDFObject | undefined): Box | undefined {
  const numbers = readNumbers(lib, value, 4);
  if (!numbers) return undefined;
  const [x1, y1, x2, y2] = numbers;
  const box = {
    left: Math.min(x1, x2),
    bottom: Math.min(y1, y2),
    right: Math.max(x1, x2),
    top: Math.max(y1, y2),
  };
  return box.right - box.left > 0 && box.top - box.bottom > 0 ? box : undefined;
}

export function readPageGeometry(lib: PdfLib, page: PDFPage): PageGeometry {
  const { node } = page;
  const context = node.context;
  const inherited = (name: string) =>
    context.lookup(node.getInheritableAttribute(lib.PDFName.of(name)));
  const media = readBox(lib, inherited("MediaBox")) ?? letter;
  const crop = readBox(lib, inherited("CropBox")) ?? media;
  const visible = {
    left: Math.max(media.left, crop.left),
    bottom: Math.max(media.bottom, crop.bottom),
    right: Math.min(media.right, crop.right),
    top: Math.min(media.top, crop.top),
  };
  const rotate = inherited("Rotate");
  const unit = node.lookup(lib.PDFName.of("UserUnit"));
  return {
    box:
      visible.right > visible.left && visible.top > visible.bottom
        ? visible
        : media,
    rotation:
      rotate instanceof lib.PDFNumber ? toQuarterTurn(rotate.asNumber()) : 0,
    unit:
      unit instanceof lib.PDFNumber && unit.asNumber() > 0
        ? unit.asNumber()
        : 1,
  };
}

function formatNumber(value: number) {
  // PDF does not know exponents such as 1e-7.
  return String(Number(value.toFixed(6)));
}

export function matrixOperator(matrix: Matrix) {
  return `${matrix.map(formatNumber).join(" ")} cm`;
}

function joinContents(lib: PdfLib, parts: readonly Uint8Array[]) {
  const joined = new Uint8Array(
    parts.reduce((total, part) => total + part.length + 1, 0),
  );
  let offset = 0;
  for (const part of parts) {
    joined.set(part, offset);
    joined[offset + part.length] = lib.CharCodes.Newline;
    offset += part.length + 1;
  }
  return joined;
}

/** The drawing instructions of a page as a form that can be placed anywhere. */
function createContentForm(
  lib: PdfLib,
  context: PDFContext,
  page: PDFPage,
  box: Box,
) {
  const entries = {
    Type: "XObject",
    Subtype: "Form",
    BBox: [box.left, box.bottom, box.right, box.top],
    Resources: page.node.Resources() ?? {},
  };
  const contents = page.node.lookup(lib.PDFName.of("Contents"));
  if (contents instanceof lib.PDFRawStream) {
    // Kept in its original compression, so any filter works.
    const dict = context.obj(entries);
    for (const name of ["Filter", "DecodeParms"]) {
      const value = contents.dict.get(lib.PDFName.of(name));
      if (value) dict.set(lib.PDFName.of(name), value);
    }
    return lib.PDFRawStream.of(dict, contents.contents);
  }
  const parts: Uint8Array[] = [];
  if (contents instanceof lib.PDFArray) {
    for (let index = 0; index < contents.size(); index += 1) {
      const stream = contents.lookup(index);
      if (stream instanceof lib.PDFRawStream) {
        parts.push(lib.decodePDFRawStream(stream).decode());
      } else if (stream instanceof lib.PDFContentStream) {
        parts.push(stream.getUnencodedContents());
      }
    }
  } else if (contents instanceof lib.PDFContentStream) {
    parts.push(contents.getUnencodedContents());
  }
  return context.flateStream(joinContents(lib, parts), entries);
}

/** The picture a filled field, stamp or note shows on the page, if any. */
export function findAppearance(lib: PdfLib, annotation: PDFDict) {
  const name = lib.PDFName.of;
  const flags = annotation.lookup(name("F"));
  const flagBits = flags instanceof lib.PDFNumber ? flags.asNumber() : 0;
  // Hidden, or not to be shown.
  if (flagBits & (2 | 32)) return undefined;
  if (annotation.lookup(name("Subtype")) === name("Popup")) return undefined;
  const appearances = annotation.lookup(name("AP"));
  if (!(appearances instanceof lib.PDFDict)) return undefined;
  let ref = appearances.get(name("N"));
  const states = appearances.lookup(name("N"));
  if (states instanceof lib.PDFDict) {
    const state = annotation.lookup(name("AS"));
    if (!(state instanceof lib.PDFName)) return undefined;
    ref = states.get(state);
  }
  const stream = annotation.context.lookup(ref);
  if (!(ref instanceof lib.PDFRef) || !(stream instanceof lib.PDFStream)) {
    return undefined;
  }
  const box = readBox(lib, stream.dict.lookup(name("BBox")));
  const place = readBox(lib, annotation.lookup(name("Rect")));
  if (!box || !place) return undefined;
  const own = readNumbers(lib, stream.dict.lookup(name("Matrix")), 6);
  const shown = transformBox(
    (own as Matrix | undefined) ?? [1, 0, 0, 1, 0, 0],
    box,
  );
  if (shown.right <= shown.left || shown.top <= shown.bottom) return undefined;
  const scaleX = (place.right - place.left) / (shown.right - shown.left);
  const scaleY = (place.top - place.bottom) / (shown.top - shown.bottom);
  const matrix: Matrix = [
    scaleX,
    0,
    0,
    scaleY,
    place.left - shown.left * scaleX,
    place.bottom - shown.bottom * scaleY,
  ];
  return { ref, matrix };
}

function findAppearances(lib: PdfLib, page: PDFPage) {
  const annotations = page.node.lookup(lib.PDFName.of("Annots"));
  if (!(annotations instanceof lib.PDFArray)) return [];
  const found: { readonly ref: PDFRef; readonly matrix: Matrix }[] = [];
  const count = Math.min(annotations.size(), maxAnnotations);
  for (let index = 0; index < count; index += 1) {
    const annotation = annotations.lookup(index);
    if (!(annotation instanceof lib.PDFDict)) continue;
    const appearance = findAppearance(lib, annotation);
    if (appearance) found.push(appearance);
  }
  return found;
}

/** The page with everything on it, including filled fields and stamps. */
function createPageForm(lib: PdfLib, page: PDFPage, box: Box) {
  const context = page.node.context;
  const content = context.register(createContentForm(lib, context, page, box));
  const appearances = findAppearances(lib, page);
  if (appearances.length === 0) return content;
  const drawings: Record<string, PDFRef> = { Page: content };
  const operators = ["/Page Do"];
  appearances.forEach(({ ref, matrix }, index) => {
    drawings[`Note${index}`] = ref;
    operators.push(`q ${matrixOperator(matrix)} /Note${index} Do Q`);
  });
  return context.register(
    context.flateStream(operators.join("\n"), {
      Type: "XObject",
      Subtype: "Form",
      BBox: [box.left, box.bottom, box.right, box.top],
      Resources: { XObject: drawings },
    }),
  );
}

export interface PdfLayer {
  /** The id that PDF.js uses for the same layer. */
  readonly id: string;
  readonly ref: PDFRef;
  readonly name: string;
  readonly visible: boolean;
}

/** Layers such as the sizes of a sewing pattern, with their default state. */
export function readLayers(lib: PdfLib, document: PDFDocument): PdfLayer[] {
  const name = lib.PDFName.of;
  const properties = document.catalog.lookup(name("OCProperties"));
  if (!(properties instanceof lib.PDFDict)) return [];
  const groups = properties.lookup(name("OCGs"));
  if (!(groups instanceof lib.PDFArray)) return [];
  const defaults = properties.lookup(name("D"));
  const readRefs = (key: string) => {
    const list =
      defaults instanceof lib.PDFDict ? defaults.lookup(name(key)) : undefined;
    return new Set(list instanceof lib.PDFArray ? list.asArray() : []);
  };
  const on = readRefs("ON");
  const off = readRefs("OFF");
  const startsHidden =
    defaults instanceof lib.PDFDict &&
    defaults.lookup(name("BaseState")) === name("OFF");
  const layers: PdfLayer[] = [];
  for (const ref of new Set(groups.asArray())) {
    if (!(ref instanceof lib.PDFRef)) continue;
    const group = document.context.lookup(ref);
    if (!(group instanceof lib.PDFDict)) continue;
    const label = group.lookup(name("Name"));
    layers.push({
      id: `${ref.objectNumber}R${ref.generationNumber || ""}`,
      ref,
      name:
        label instanceof lib.PDFString || label instanceof lib.PDFHexString
          ? label.decodeText()
          : "Unnamed layer",
      visible: startsHidden ? on.has(ref) : !off.has(ref),
    });
  }
  return layers;
}

export interface PlacedPage {
  readonly ref: PDFRef;
  readonly group?: PDFObject;
}

/**
 * Copies pages of one document into another as placeable forms. Shared fonts
 * and pictures are copied once.
 */
export function createPageSource(
  lib: PdfLib,
  source: PDFDocument,
  output: PDFDocument,
  layers: readonly PdfLayer[] = readLayers(lib, source),
) {
  const copier = lib.PDFObjectCopier.for(source.context, output.context);
  const placed = new Map<PDFPage, PlacedPage>();
  return {
    embed(page: PDFPage): PlacedPage {
      const known = placed.get(page);
      if (known) return known;
      const { box } = readPageGeometry(lib, page);
      const group = page.node.get(lib.PDFName.of("Group"));
      const result = {
        ref: copier.copy(createPageForm(lib, page, box)),
        group: group && copier.copy(group),
      };
      placed.set(page, result);
      return result;
    },
    /** Without this list, layers that are switched off would show up. */
    finish() {
      if (layers.length === 0) return;
      const name = lib.PDFName.of;
      let properties = output.catalog.lookup(name("OCProperties"));
      if (!(properties instanceof lib.PDFDict)) {
        properties = output.context.obj({
          OCGs: [],
          D: { Order: [], ON: [], OFF: [] },
        });
        output.catalog.set(name("OCProperties"), properties);
      }
      const all = properties as PDFDict;
      const defaults = all.lookup(name("D"), lib.PDFDict);
      for (const layer of layers) {
        const ref = copier.copy(layer.ref);
        all.lookup(name("OCGs"), lib.PDFArray).push(ref);
        defaults.lookup(name("Order"), lib.PDFArray).push(ref);
        defaults
          .lookup(name(layer.visible ? "ON" : "OFF"), lib.PDFArray)
          .push(ref);
      }
    },
  };
}

/** Draws a placed page, moved by `matrix` and cut off at `clip`. */
export function drawPlacedPage(
  lib: PdfLib,
  target: PDFPage,
  { ref, group }: PlacedPage,
  matrix: Matrix,
  clip: Box,
) {
  const name = target.node.newXObject("Page", ref);
  if (group) target.node.set(lib.PDFName.of("Group"), group);
  target.pushOperators(
    lib.pushGraphicsState(),
    lib.rectangle(
      clip.left,
      clip.bottom,
      clip.right - clip.left,
      clip.top - clip.bottom,
    ),
    lib.clip(),
    lib.endPath(),
    lib.concatTransformationMatrix(...matrix),
    lib.drawObject(name),
    lib.popGraphicsState(),
  );
}

/** Asks PDF apps to print at 100 percent. Not every app listens. */
export function preferActualSize(lib: PdfLib, document: PDFDocument) {
  document.catalog
    .getOrCreateViewerPreferences()
    .setPrintScaling(lib.PrintScaling.None);
}
