import type { PDFDocument, PDFRef } from "pdf-lib";

import { spreadStops, type GradientStop } from "../emf-to-png/drawing";
import {
  getPathBox,
  identity,
  invert,
  multiply,
  rectPath,
  transform,
  type Box,
} from "../emf-to-png/geometry";
import type { XpsFont } from "./font";
import type { EmbeddedImage, PdfLib } from "./images";
import {
  getChildren,
  getMatrix,
  getProperty,
  isContent,
  openScope,
  parseGeometry,
  type PropertyValue,
  type Scope,
  type SharedItem,
} from "./markup";
import { resolvePart, XpsError } from "./package";
import {
  fromLinear,
  parseColor,
  parseGlyphs,
  parseNumber,
  parseNumbers,
  parsePoint,
  toLinear,
  type Color,
  type Matrix,
  type PathData,
  type Point,
} from "./values";

/** Pictures, fonts and dictionaries, loaded before a page is drawn. */
export interface Resources {
  getImage(part: string): EmbeddedImage | undefined;
  getFont(key: string): UsedFont | undefined;
  getDictionary(part: string): Element | undefined;
}

export interface UsedFont {
  readonly font: XpsFont;
  readonly ref: PDFRef;
  /** The glyphs that are needed, with the text they stand for. */
  readonly glyphs: Map<number, string>;
  readonly numbers?: Uint16Array;
}

type ResourceKind = "ExtGState" | "Font" | "Pattern" | "Shading" | "XObject";

/** The commands of a page, a group or a tile, with what they refer to. */
export class Content {
  readonly commands: string[] = [];
  private readonly resources = new Map<ResourceKind, Map<string, PDFRef>>();

  push(command: string) {
    this.commands.push(command);
  }

  use(kind: ResourceKind, ref: PDFRef): string {
    const name = `${kind[0]}${ref.objectNumber}`;
    const items = this.resources.get(kind) ?? new Map<string, PDFRef>();
    items.set(name, ref);
    this.resources.set(kind, items);
    return `/${name}`;
  }

  getResources(document: PDFDocument) {
    return document.context.obj(
      Object.fromEntries(
        [...this.resources].map(([kind, items]) => [
          kind,
          document.context.obj(Object.fromEntries(items)),
        ]),
      ),
    );
  }
}

interface DrawState {
  readonly content: Content;
  readonly scope: Scope;
  /** From here to the start of the content. */
  readonly matrix: Matrix;
  /** From here to the page, for links. Missing inside tiles. */
  readonly pageMatrix?: Matrix;
  /** What can be seen, measured at the start of the content. */
  readonly area: Box;
  readonly opacity: number;
  readonly link?: string;
  readonly depth: number;
}

/** How to paint an area. */
type Paint =
  | { readonly type: "color"; readonly color: Color }
  | {
      readonly type: "pattern";
      readonly pattern: PDFRef;
      readonly opacity: number;
      readonly mask?: PDFRef;
      /** Covers everything, apart from the opacity and the mask. */
      readonly isSolid?: boolean;
      /** Where the colours of a gradient do not reach. */
      readonly background?: Color;
    }
  | {
      /** Drawn a single time inside the area. */
      readonly type: "once";
      readonly draw: (state: DrawState) => void;
    };

const maxElements = 4_000_000;
const maxDepth = 48;
const italicSkew = Math.tan((20 * Math.PI) / 180);

function format(value: number, digits = 4): string {
  if (!Number.isFinite(value)) return "0";
  // PDF does not know numbers like 1e-7.
  const text = Math.max(-1e9, Math.min(1e9, value)).toFixed(digits);
  return text.replace(/\.?0+$/, "").replace(/^-0$/, "0");
}

function formatMatrix(matrix: Matrix): string {
  return matrix.map((value) => format(value, 7)).join(" ");
}

function formatColor({ r, g, b }: Color): string {
  return [r, g, b]
    .map((value) => format(Math.max(0, Math.min(1, value / 255))))
    .join(" ");
}

const pathCommands = { M: "m", L: "l", C: "c", Z: "h" } as const;

function formatPath(path: PathData): string {
  const output: string[] = [];
  let command = "";
  for (const item of path) {
    if (typeof item === "number") output.push(format(item));
    else {
      if (command) output.push(command);
      command = pathCommands[item];
    }
  }
  if (command) output.push(command);
  return output.join(" ");
}

function transformBox(box: Box, matrix: Matrix): Box {
  const corners = [
    transform(matrix, box.x, box.y),
    transform(matrix, box.x + box.width, box.y),
    transform(matrix, box.x, box.y + box.height),
    transform(matrix, box.x + box.width, box.y + box.height),
  ];
  const x = Math.min(...corners.map((corner) => corner.x));
  const y = Math.min(...corners.map((corner) => corner.y));
  return {
    x,
    y,
    width: Math.max(...corners.map((corner) => corner.x)) - x,
    height: Math.max(...corners.map((corner) => corner.y)) - y,
  };
}

function growBox(box: Box, by: number): Box {
  return {
    x: box.x - by,
    y: box.y - by,
    width: box.width + 2 * by,
    height: box.height + 2 * by,
  };
}

function parseBox(text: string | null): Box | undefined {
  const [x, y, width, height] = parseNumbers(text);
  return width > 0 && height > 0 ? { x, y, width, height } : undefined;
}

function intersectBoxes(first: Box, second: Box): Box {
  const x = Math.max(first.x, second.x);
  const y = Math.max(first.y, second.y);
  return {
    x,
    y,
    width: Math.max(
      0,
      Math.min(first.x + first.width, second.x + second.width) - x,
    ),
    height: Math.max(
      0,
      Math.min(first.y + first.height, second.y + second.height) - y,
    ),
  };
}

/** Whether a box lies inside another one, give or take a hair. */
function isInside(inner: Box, outer: Box) {
  const x = outer.width * 0.005;
  const y = outer.height * 0.005;
  return (
    inner.x >= outer.x - x &&
    inner.y >= outer.y - y &&
    inner.x + inner.width <= outer.x + outer.width + x &&
    inner.y + inner.height <= outer.y + outer.height + y
  );
}

/** Orders the colours and makes them start at 0 and end at 1. */
export function normalizeStops(
  stops: readonly GradientStop[],
  isLinearLight = false,
): GradientStop[] {
  const sorted = [...stops].sort(
    (first, second) => first.offset - second.offset,
  );
  const mix = (first: GradientStop, second: GradientStop, offset: number) => {
    const share = (offset - first.offset) / (second.offset - first.offset);
    const channel = (from: number, to: number) =>
      isLinearLight
        ? fromLinear(toLinear(from) * (1 - share) + toLinear(to) * share)
        : from * (1 - share) + to * share;
    return {
      offset,
      color: {
        r: channel(first.color.r, second.color.r),
        g: channel(first.color.g, second.color.g),
        b: channel(first.color.b, second.color.b),
        a: first.color.a * (1 - share) + second.color.a * share,
      },
    };
  };
  const output: GradientStop[] = [];
  sorted.forEach((stop, index) => {
    const previous = sorted[index - 1];
    if (!previous) {
      if (stop.offset > 0) output.push({ ...stop, offset: 0 });
    } else {
      for (const edge of [0, 1]) {
        if (previous.offset < edge && stop.offset > edge) {
          output.push(mix(previous, stop, edge));
        }
      }
      // PDF mixes screen values, so steps in between keep the right colours.
      for (let step = 1; isLinearLight && step < 8; step += 1) {
        const offset =
          previous.offset + ((stop.offset - previous.offset) * step) / 8;
        if (offset > previous.offset && offset > 0 && offset < 1) {
          output.push(mix(previous, stop, offset));
        }
      }
    }
    if (stop.offset >= 0 && stop.offset <= 1) output.push(stop);
  });
  output.sort((first, second) => first.offset - second.offset);
  if (output.length === 0) {
    const color = (sorted[0].offset > 1 ? sorted[0] : sorted[sorted.length - 1])
      .color;
    return [
      { offset: 0, color },
      { offset: 1, color },
    ];
  }
  if (output[0].offset > 0) output.unshift({ ...output[0], offset: 0 });
  const last = output[output.length - 1];
  if (last.offset < 1) output.push({ ...last, offset: 1 });
  return output;
}

/** Draws the elements of XPS pages as PDF commands. */
export class XpsWriter {
  readonly warnings = new Set<string>();
  private readonly alphaStates = new Map<string, PDFRef>();
  private elementsLeft = maxElements;
  private links: { readonly target: string; readonly box: Box }[] = [];

  constructor(
    private readonly lib: PdfLib,
    readonly document: PDFDocument,
    private readonly resources: Resources,
  ) {}

  createRef(): PDFRef {
    return this.document.context.nextRef();
  }

  drawPage(root: Element, part: string, width: number, height: number) {
    const page = this.document.addPage([width * 0.75, height * 0.75]);
    const matrix: Matrix = [0.75, 0, 0, -0.75, 0, height * 0.75];
    const content = new Content();
    content.push(`q ${formatMatrix(matrix)} cm`);
    this.links = [];
    this.drawChildren(root, {
      content,
      scope: { entries: new Map(), base: part },
      matrix,
      pageMatrix: matrix,
      area: { x: 0, y: 0, width: width * 0.75, height: height * 0.75 },
      opacity: 1,
      depth: 0,
    });
    content.push("Q");
    const { context } = this.document;
    const { PDFName, PDFString } = this.lib;
    page.node.set(
      PDFName.of("Contents"),
      context.register(context.flateStream(content.commands.join("\n"))),
    );
    page.node.set(PDFName.of("Resources"), content.getResources(this.document));
    if (this.links.length > 0) {
      page.node.set(
        PDFName.of("Annots"),
        context.obj(
          this.links.map(({ target, box }) =>
            context.register(
              context.obj({
                Type: "Annot",
                Subtype: "Link",
                Rect: [box.x, box.y, box.x + box.width, box.y + box.height],
                Border: [0, 0, 0],
                A: context.obj({
                  S: "URI",
                  URI: PDFString.of(target.replace(/[()\\]/g, "\\$&")),
                }),
              }),
            ),
          ),
        ),
      );
    }
  }

  private drawChildren(parent: Element, state: DrawState) {
    const scope = openScope(parent, state.scope, (part) =>
      this.resources.getDictionary(part),
    );
    for (const element of getChildren(parent)) {
      if (isContent(element)) this.draw({ element, scope }, state);
    }
  }

  private draw(item: SharedItem, outer: DrawState) {
    this.elementsLeft -= 1;
    if (this.elementsLeft < 0 || outer.depth > maxDepth) {
      throw new XpsError("too-complex");
    }
    const { element } = item;
    const kind = element.localName;
    if (kind !== "Canvas" && kind !== "Path" && kind !== "Glyphs") return;
    const own = getMatrix(getProperty(item, "RenderTransform"));
    if (!invert(own)) return;
    const { content } = outer;
    const matrix = multiply(own, outer.matrix);
    let { area } = outer;
    const clip = getProperty(item, "Clip");
    const clipShape = clip && parseGeometry(clip);
    if (clipShape) {
      const box = getPathBox(clipShape.path);
      if (!box) return;
      area = intersectBoxes(area, transformBox(box, matrix));
      if (area.width === 0 || area.height === 0) return;
    }
    content.push("q");
    if (own !== identity) content.push(`${formatMatrix(own)} cm`);
    if (clipShape) {
      content.push(
        `${formatPath(clipShape.path)} ${clipShape.evenOdd ? "W*" : "W"} n`,
      );
    }
    const state: DrawState = {
      ...outer,
      scope: item.scope,
      matrix,
      area,
      pageMatrix: outer.pageMatrix && multiply(own, outer.pageMatrix),
      link: this.getLink(element) ?? outer.link,
      depth: outer.depth + 1,
    };
    const opacity = Math.max(
      0,
      Math.min(1, parseNumber(element.getAttribute("Opacity"), 1)),
    );
    const mask = getProperty(item, "OpacityMask");
    const hasParts =
      kind === "Canvas" ||
      (getProperty(item, "Fill") !== undefined &&
        getProperty(item, "Stroke") !== undefined);
    const drawContent = (inner: DrawState) => {
      if (kind === "Canvas") this.drawChildren(element, inner);
      else if (kind === "Path") this.drawPath(item, inner);
      else this.drawGlyphs(item, inner);
    };
    if (opacity > 0) {
      if (mask || (opacity < 1 && hasParts)) {
        this.drawGroup(
          kind === "Path" ? this.limitToPath(item, state) : state,
          opacity,
          mask,
          drawContent,
        );
      } else drawContent({ ...state, opacity });
    }
    content.push("Q");
  }

  /** Small groups are much faster to show than groups as large as the page. */
  private limitToPath(item: SharedItem, state: DrawState): DrawState {
    const data = getProperty(item, "Data");
    const geometry = data && parseGeometry(data);
    const box = geometry && getPathBox(geometry.strokePath ?? geometry.path);
    if (!box) return state;
    const width = parseNumber(item.element.getAttribute("StrokeThickness"), 1);
    const limit = parseNumber(
      item.element.getAttribute("StrokeMiterLimit"),
      10,
    );
    const margin = getProperty(item, "Stroke")
      ? Math.max(1, width * Math.max(1.5, limit / 2))
      : 1;
    const area = intersectBoxes(
      state.area,
      transformBox(growBox(box, margin), state.matrix),
    );
    return { ...state, area };
  }

  private getLink(element: Element): string | undefined {
    const target = Array.from(element.attributes).find((attribute) =>
      attribute.name.endsWith("FixedPage.NavigateUri"),
    )?.value;
    // Other addresses lead into the package or could start programs.
    return target && /^(https?|mailto):[\x21-\x7e]+$/i.test(target)
      ? target
      : undefined;
  }

  private addLink(state: DrawState, box: Box) {
    if (!state.link || !state.pageMatrix || this.links.length >= 5000) return;
    this.links.push({
      target: state.link,
      box: transformBox(box, state.pageMatrix),
    });
  }

  /** The visible area in the units of the current element. */
  private getVisibleBox(state: DrawState): Box {
    const back = invert(state.matrix);
    return back ? transformBox(state.area, back) : state.area;
  }

  /** Compressing a few characters only makes them longer. */
  private createStream(content: Content, entries: Record<string, unknown>) {
    const { context } = this.document;
    const text = content.commands.join("\n");
    const all = {
      ...entries,
      Resources: content.getResources(this.document),
    } as unknown as Parameters<typeof context.stream>[1];
    return context.register(
      text.length > 200
        ? context.flateStream(text, all)
        : context.stream(text, all),
    );
  }

  private createForm(
    content: Content,
    box: Box,
    group?: { readonly gray: boolean },
  ): PDFRef {
    return this.createStream(content, {
      Type: "XObject",
      Subtype: "Form",
      BBox: [box.x, box.y, box.x + box.width, box.y + box.height],
      ...(group
        ? {
            Group: this.document.context.obj({
              S: "Transparency",
              CS: group.gray ? "DeviceGray" : "DeviceRGB",
            }),
          }
        : {}),
    });
  }

  private setAlpha(content: Content, fill: number, stroke: number) {
    if (fill >= 1 && stroke >= 1) return;
    const key = `${format(fill)} ${format(stroke)}`;
    let ref = this.alphaStates.get(key);
    if (!ref) {
      const { context } = this.document;
      ref = context.register(
        context.obj({ Type: "ExtGState", ca: fill, CA: stroke }),
      );
      this.alphaStates.set(key, ref);
    }
    content.push(`${content.use("ExtGState", ref)} gs`);
  }

  private createMask(form: PDFRef, kind: "Alpha" | "Luminosity"): PDFRef {
    const { context } = this.document;
    return context.register(
      context.obj({
        Type: "ExtGState",
        SMask: context.obj({ Type: "Mask", S: kind, G: form }),
      }),
    );
  }

  /** Draws several things as one, so transparency applies to the whole. */
  private drawGroup(
    state: DrawState,
    opacity: number,
    mask: PropertyValue | undefined,
    draw: (state: DrawState) => void,
  ) {
    const box = this.getVisibleBox(state);
    const inner: DrawState = {
      ...state,
      content: new Content(),
      matrix: identity,
      area: box,
      opacity: 1,
    };
    draw(inner);
    const { content } = state;
    const cover: DrawState = { ...inner, content: new Content() };
    const paint = mask ? this.getPaint(mask, cover, box, true) : undefined;
    let alpha = opacity;
    if (paint?.type === "color") alpha *= paint.color.a;
    else if (paint?.type === "pattern" && paint.isSolid) {
      alpha *= paint.opacity;
      if (paint.mask) {
        content.push(`${content.use("ExtGState", paint.mask)} gs`);
      }
    } else if (paint) {
      const path = rectPath(
        box.x,
        box.y,
        box.x + box.width,
        box.y + box.height,
      );
      this.fill(cover, path, false, paint);
      const form = this.createForm(cover.content, box, { gray: false });
      content.push(
        `${content.use("ExtGState", this.createMask(form, "Alpha"))} gs`,
      );
    }
    this.setAlpha(content, alpha, alpha);
    const form = this.createForm(inner.content, box, { gray: false });
    content.push(`${content.use("XObject", form)} Do`);
  }

  private setPaint(
    { content, opacity }: DrawState,
    paint: Exclude<Paint, { type: "once" }>,
    use: "fill" | "stroke" | "both",
  ) {
    const alpha =
      opacity * (paint.type === "color" ? paint.color.a : paint.opacity);
    this.setAlpha(content, alpha, alpha);
    if (paint.type === "color") {
      const color = formatColor(paint.color);
      if (use !== "stroke") content.push(`${color} rg`);
      if (use !== "fill") content.push(`${color} RG`);
      return;
    }
    if (paint.mask) {
      content.push(`${content.use("ExtGState", paint.mask)} gs`);
    }
    const name = content.use("Pattern", paint.pattern);
    if (use !== "stroke") content.push(`/Pattern cs ${name} scn`);
    if (use !== "fill") content.push(`/Pattern CS ${name} SCN`);
  }

  private fill(
    state: DrawState,
    path: PathData,
    evenOdd: boolean,
    paint: Paint | undefined,
  ) {
    if (!paint || path.length === 0) return;
    const { content } = state;
    content.push("q");
    if (paint.type === "once") {
      content.push(`${formatPath(path)} ${evenOdd ? "W*" : "W"} n`);
      paint.draw(state);
    } else {
      const command = `${formatPath(path)} ${evenOdd ? "f*" : "f"}`;
      if (paint.type === "pattern" && paint.background) {
        // Some readers skip the background colour inside the gradient.
        content.push(`${formatColor(paint.background)} rg ${command}`);
      }
      this.setPaint(state, paint, "fill");
      content.push(command);
    }
    content.push("Q");
  }

  private drawPath(item: SharedItem, state: DrawState) {
    const { element } = item;
    const data = getProperty(item, "Data");
    if (!data) return;
    const { path, evenOdd, strokePath = path } = parseGeometry(data);
    const box = getPathBox(strokePath);
    if (!box) return;
    this.addLink(state, box);
    const fill = getProperty(item, "Fill");
    if (fill) {
      this.fill(state, path, evenOdd, this.getPaint(fill, state, box, true));
    }
    const stroke = getProperty(item, "Stroke");
    const width = parseNumber(element.getAttribute("StrokeThickness"), 1);
    if (!stroke || width <= 0) return;
    const paint = this.getPaint(stroke, state, growBox(box, width * 2), false);
    if (!paint || paint.type === "once") return;
    const { content } = state;
    content.push("q");
    this.setPaint(state, paint, "stroke");
    content.push(
      `${this.formatLine(element, width)} ${formatPath(strokePath)} S`,
    );
    content.push("Q");
  }

  private formatLine(element: Element, width: number): string {
    const dashes = parseNumbers(element.getAttribute("StrokeDashArray")).map(
      (value) => Math.max(0, value) * width,
    );
    const isDashed = dashes.some((value) => value > 0);
    const [start, end] = ["StrokeStartLineCap", "StrokeEndLineCap"].map(
      (name) => element.getAttribute(name) || "Flat",
    );
    const cap = isDashed
      ? element.getAttribute("StrokeDashCap") || "Flat"
      : start;
    if (start !== end || cap === "Triangle") {
      this.warnings.add("The ends of some lines look slightly different.");
    }
    const join = element.getAttribute("StrokeLineJoin");
    const command = [
      `${format(width)} w`,
      `${cap === "Round" || cap === "Triangle" ? 1 : cap === "Square" ? 2 : 0} J`,
      `${join === "Round" ? 1 : join === "Bevel" ? 2 : 0} j`,
      `${format(Math.max(1, parseNumber(element.getAttribute("StrokeMiterLimit"), 10)))} M`,
    ];
    if (isDashed) {
      const offset =
        parseNumber(element.getAttribute("StrokeDashOffset"), 0) * width;
      const total =
        dashes.reduce((sum, value) => sum + value, 0) *
        (dashes.length % 2 ? 2 : 1);
      command.push(
        `[${dashes.map((value) => format(value)).join(" ")}] ${format(((offset % total) + total) % total)} d`,
      );
    }
    return command.join(" ");
  }

  /** `area` is what will be painted, in the units of the element. */
  private getPaint(
    value: PropertyValue,
    state: DrawState,
    area: Box,
    allowOnce: boolean,
  ): Paint | undefined {
    if (typeof value === "string") return this.getColor(value, 1);
    const { element } = value;
    const opacity = Math.max(
      0,
      Math.min(1, parseNumber(element.getAttribute("Opacity"), 1)),
    );
    const kind = element.localName;
    if (kind === "SolidColorBrush") {
      return this.getColor(element.getAttribute("Color") ?? "", opacity);
    }
    const matrix = getMatrix(getProperty(value, "Transform"));
    if (!invert(matrix)) return undefined;
    if (kind === "ImageBrush" || kind === "VisualBrush") {
      return this.getTile(value, state, area, matrix, opacity, allowOnce);
    }
    if (kind === "LinearGradientBrush" || kind === "RadialGradientBrush") {
      return this.getGradient(value, state, area, matrix, opacity);
    }
    return undefined;
  }

  private getColor(text: string, opacity: number): Paint | undefined {
    const parsed = parseColor(text);
    if (!parsed) return undefined;
    if (parsed.approximate) this.warnApproximateColors();
    const { color } = parsed;
    return { type: "color", color: { ...color, a: color.a * opacity } };
  }

  private warnApproximateColors() {
    this.warnings.add(
      "Some colors use a color profile for printing. They can look different.",
    );
  }

  private getTile(
    item: SharedItem,
    state: DrawState,
    area: Box,
    matrix: Matrix,
    opacity: number,
    allowOnce: boolean,
  ): Paint | undefined {
    const { element, scope } = item;
    const viewport = parseBox(element.getAttribute("Viewport"));
    const viewbox = parseBox(element.getAttribute("Viewbox"));
    const back = invert(matrix);
    if (!viewport || !viewbox || !back) return undefined;
    const scaleX = viewport.width / viewbox.width;
    const scaleY = viewport.height / viewbox.height;
    const fit: Matrix = [
      scaleX,
      0,
      0,
      scaleY,
      viewport.x - viewbox.x * scaleX,
      viewport.y - viewbox.y * scaleY,
    ];
    const clip = `${format(viewport.x)} ${format(viewport.y)} ${format(viewport.width)} ${format(viewport.height)} re W n`;

    let drawTile: (state: DrawState, place: Matrix) => void;
    if (element.localName === "ImageBrush") {
      const source = this.getImage(element, scope);
      if (!source) return undefined;
      const { image, width, height } = source;
      const isWhole =
        isInside(viewbox, { x: 0, y: 0, width, height }) &&
        isInside({ x: 0, y: 0, width, height }, viewbox);
      const toUnits: Matrix = [width, 0, 0, -height, 0, height];
      drawTile = ({ content }, place) => {
        content.push(`q ${formatMatrix(place)} cm`);
        if (!isWhole) content.push(clip);
        content.push(
          `${formatMatrix(multiply(toUnits, fit))} cm ${content.use("XObject", image.ref)} Do Q`,
        );
      };
    } else {
      const visual = getProperty(item, "Visual");
      if (!visual || typeof visual === "string") return undefined;
      drawTile = (tile, place) => {
        const inner = multiply(fit, place);
        tile.content.push(
          `q ${formatMatrix(place)} cm ${clip} ${formatMatrix(fit)} cm`,
        );
        this.draw(visual, {
          ...tile,
          matrix: multiply(inner, tile.matrix),
          pageMatrix: undefined,
          link: undefined,
          opacity: 1,
          depth: tile.depth + 1,
        });
        tile.content.push("Q");
      };
    }

    const mode = element.getAttribute("TileMode") || "None";
    if (
      allowOnce &&
      (mode === "None" || isInside(transformBox(area, back), viewport))
    ) {
      return {
        type: "once",
        draw: (target) => {
          const alpha = target.opacity * opacity;
          if (element.localName === "ImageBrush") {
            this.setAlpha(target.content, alpha, alpha);
            drawTile(target, matrix);
          } else if (alpha < 1) {
            this.drawGroup(target, alpha, undefined, (inner) =>
              drawTile(inner, matrix),
            );
          } else drawTile(target, matrix);
        },
      };
    }
    const flipX = mode === "FlipX" || mode === "FlipXY";
    const flipY = mode === "FlipY" || mode === "FlipXY";
    const cell: Box = {
      ...viewport,
      width: viewport.width * (flipX ? 2 : 1),
      height: viewport.height * (flipY ? 2 : 1),
    };
    const tile: DrawState = {
      content: new Content(),
      scope,
      matrix: identity,
      area: cell,
      opacity: 1,
      depth: state.depth + 1,
    };
    const mirrorX: Matrix = [-1, 0, 0, 1, 2 * (viewport.x + viewport.width), 0];
    const mirrorY: Matrix = [
      1,
      0,
      0,
      -1,
      0,
      2 * (viewport.y + viewport.height),
    ];
    drawTile(tile, identity);
    if (flipX) drawTile(tile, mirrorX);
    if (flipY) drawTile(tile, mirrorY);
    if (flipX && flipY) drawTile(tile, multiply(mirrorX, mirrorY));
    // A tile that must not repeat gets neighbours far outside the area.
    const reach = transformBox(area, back);
    const stepX =
      mode === "None"
        ? 4 * (cell.width + reach.width + Math.abs(reach.x - cell.x))
        : cell.width;
    const stepY =
      mode === "None"
        ? 4 * (cell.height + reach.height + Math.abs(reach.y - cell.y))
        : cell.height;
    const pattern = this.createStream(tile.content, {
      Type: "Pattern",
      PatternType: 1,
      PaintType: 1,
      TilingType: 1,
      BBox: [cell.x, cell.y, cell.x + cell.width, cell.y + cell.height],
      XStep: stepX,
      YStep: stepY,
      Matrix: [...multiply(matrix, state.matrix)],
    });
    return { type: "pattern", pattern, opacity };
  }

  private getImage(element: Element, scope: Scope) {
    let source = element.getAttribute("ImageSource") ?? "";
    const converted = /^\{ColorConvertedBitmap\s+(\S+)/.exec(source)?.[1];
    if (converted) {
      source = converted;
      this.warnApproximateColors();
    }
    const image = this.resources.getImage(resolvePart(scope.base, source));
    if (!image) {
      this.warnings.add(
        "A picture is missing, damaged or in a format that could not be read.",
      );
      return undefined;
    }
    return {
      image,
      width: (image.width / image.dpiX) * 96,
      height: (image.height / image.dpiY) * 96,
    };
  }

  private getGradient(
    item: SharedItem,
    state: DrawState,
    area: Box,
    matrix: Matrix,
    opacity: number,
  ): Paint | undefined {
    const { element } = item;
    const list = getChildren(element).find(
      (child) => child.localName === `${element.localName}.GradientStops`,
    );
    const parsed: GradientStop[] = [];
    for (const stop of list ? getChildren(list) : []) {
      const color = parseColor(stop.getAttribute("Color") ?? "");
      const offset = parseNumber(stop.getAttribute("Offset"), 0);
      if (!color) continue;
      if (color.approximate) this.warnApproximateColors();
      parsed.push({ offset, color: color.color });
    }
    if (parsed.length === 0) return undefined;
    const stops = normalizeStops(
      parsed,
      element.getAttribute("ColorInterpolationMode") ===
        "ScRgbLinearInterpolation",
    );
    const last = stops[stops.length - 1].color;
    const plain: Paint = {
      type: "color",
      color: { ...last, a: last.a * opacity },
    };
    const method = element.getAttribute("SpreadMethod");
    const spread =
      method === "Repeat" ? "repeat" : method === "Reflect" ? "reflect" : "pad";

    let coordinates: number[];
    let range: ReturnType<typeof spreadStops>;
    let place = matrix;
    let background: Color | undefined;
    if (element.localName === "LinearGradientBrush") {
      const start = parsePoint(element.getAttribute("StartPoint"));
      const end = parsePoint(element.getAttribute("EndPoint"));
      if (!start || !end) return undefined;
      const x = end.x - start.x;
      const y = end.y - start.y;
      const length = x * x + y * y;
      if (length === 0) return plain;
      const shares = this.getCorners(state, area, matrix).map(
        (corner) =>
          ((corner.x - start.x) * x + (corner.y - start.y) * y) / length,
      );
      range = spreadStops(
        stops,
        spread,
        Math.min(...shares),
        Math.max(...shares),
      );
      coordinates = [range.from, range.to].flatMap((share) => [
        start.x + x * share,
        start.y + y * share,
      ]);
    } else {
      const center = parsePoint(element.getAttribute("Center"));
      const radiusX = parseNumber(element.getAttribute("RadiusX"), 0);
      const radiusY = parseNumber(element.getAttribute("RadiusY"), 0);
      if (!center) return undefined;
      if (radiusX <= 0 || radiusY <= 0) return plain;
      const origin =
        parsePoint(element.getAttribute("GradientOrigin")) ?? center;
      place = multiply([radiusX, 0, 0, radiusY, center.x, center.y], matrix);
      let x = (origin.x - center.x) / radiusX;
      let y = (origin.y - center.y) / radiusY;
      const distance = Math.hypot(x, y);
      // On the very edge the colours would have no room to spread.
      if (distance > 0.99 && distance < 1.01) {
        x *= 0.99 / distance;
        y *= 0.99 / distance;
      }
      const gap = 1 - x * x - y * y;
      let farthest = 1;
      for (const corner of this.getCorners(state, area, place)) {
        const toX = corner.x - x;
        const toY = corner.y - y;
        const along = toX * x + toY * y;
        const share =
          (along + Math.sqrt(along * along + gap * (toX ** 2 + toY ** 2))) /
          gap;
        if (share > farthest) farthest = share;
      }
      range = spreadStops(stops, spread, 0, farthest);
      const { to } = range;
      coordinates = [x, y, 0, x * (1 - to), y * (1 - to), to];
      if (gap < 0) {
        // From outside, the colours form a cone with the last one around it.
        // Written backwards, the side towards the origin stays in front.
        background = last;
        coordinates = [...coordinates.slice(3), ...coordinates.slice(0, 3)];
        range = {
          ...range,
          stops: range.stops
            .map((stop) => ({ ...stop, offset: 1 - stop.offset }))
            .reverse(),
        };
      }
    }

    const { context } = this.document;
    const createShading = (isAlpha: boolean) =>
      context.register(
        context.obj({
          ShadingType: coordinates.length === 4 ? 2 : 3,
          ColorSpace: isAlpha ? "DeviceGray" : "DeviceRGB",
          Coords: coordinates,
          Extend: [true, true],
          Function: this.createRamp(range.stops, isAlpha),
          ...(background && !isAlpha
            ? {
                Background: [background.r, background.g, background.b].map(
                  (value) => value / 255,
                ),
              }
            : {}),
        }),
      );
    const pattern = context.register(
      context.obj({
        Type: "Pattern",
        PatternType: 2,
        Shading: createShading(false),
        Matrix: [...multiply(place, state.matrix)],
      }),
    );
    const { a } = stops[0].color;
    if (stops.every((stop) => stop.color.a === a)) {
      return {
        type: "pattern",
        pattern,
        opacity: opacity * a,
        isSolid: true,
        background: opacity * a * state.opacity === 1 ? background : undefined,
      };
    }
    // PDF colours have no transparency, so it goes into a gray picture.
    const cover = new Content();
    const box = growBox(area, Math.max(area.width, area.height) * 0.01 + 1);
    if (background) {
      cover.push(
        `${format(background.a)} g ${format(box.x)} ${format(box.y)} ${format(box.width)} ${format(box.height)} re f`,
      );
    }
    cover.push(
      `${formatMatrix(place)} cm ${cover.use("Shading", createShading(true))} sh`,
    );
    const form = this.createForm(cover, box, { gray: true });
    return {
      type: "pattern",
      pattern,
      opacity,
      mask: this.createMask(form, "Luminosity"),
      isSolid: true,
    };
  }

  /** Corners of the visible part of an area, in the units of a brush. */
  private getCorners(state: DrawState, area: Box, matrix: Matrix): Point[] {
    const visible = this.getVisibleBox(state);
    const x = Math.max(area.x, visible.x);
    const y = Math.max(area.y, visible.y);
    const right = Math.min(area.x + area.width, visible.x + visible.width);
    const bottom = Math.min(area.y + area.height, visible.y + visible.height);
    const back = invert(matrix);
    if (!back || right < x || bottom < y) return [{ x: 0, y: 0 }];
    return [
      transform(back, x, y),
      transform(back, right, y),
      transform(back, x, bottom),
      transform(back, right, bottom),
    ];
  }

  private createRamp(stops: readonly GradientStop[], isAlpha: boolean) {
    const { context } = this.document;
    const toValues = ({ r, g, b, a }: Color) =>
      isAlpha ? [a] : [r / 255, g / 255, b / 255];
    const functions: PDFRef[] = [];
    const bounds: number[] = [];
    let previous = stops[0];
    for (const stop of stops.slice(1)) {
      if (stop.offset - previous.offset > 1e-6) {
        if (functions.length > 0) bounds.push(previous.offset);
        functions.push(
          context.register(
            context.obj({
              FunctionType: 2,
              Domain: [0, 1],
              C0: toValues(previous.color),
              C1: toValues(stop.color),
              N: 1,
            }),
          ),
        );
      }
      previous = stop;
    }
    if (functions.length === 1) return functions[0];
    return context.register(
      context.obj({
        FunctionType: 3,
        Domain: [0, 1],
        Functions: functions,
        Bounds: bounds,
        Encode: functions.flatMap(() => [0, 1]),
      }),
    );
  }

  private drawGlyphs(item: SharedItem, state: DrawState) {
    const { element, scope } = item;
    const uri = element.getAttribute("FontUri") ?? "";
    const used = this.resources.getFont(getFontKey(scope.base, uri));
    if (!used) {
      this.warnings.add(
        "Some text is missing, because its font is not in the file or is damaged.",
      );
      return;
    }
    const size = parseNumber(element.getAttribute("FontRenderingEmSize"), 0);
    const fill = getProperty(item, "Fill");
    if (size <= 0 || !fill) return;
    const { font, glyphs, numbers } = used;
    const styles = element.getAttribute("StyleSimulations") ?? "";
    const isBold = styles.includes("Bold");
    const isItalic = styles.includes("Italic");
    const isSideways = /true/i.test(element.getAttribute("IsSideways") ?? "");
    const isRightToLeft =
      parseNumber(element.getAttribute("BidiLevel"), 0) % 2 === 1;
    const direction = isRightToLeft ? -1 : 1;
    const em = size / font.unitsPerEm;
    let cursor = parseNumber(element.getAttribute("OriginX"), 0);
    const baseline = parseNumber(element.getAttribute("OriginY"), 0);

    const lines: string[] = [];
    let parts: string[] = [];
    let open = "";
    let pen = 0;
    let lineY = Number.NaN;
    let left = cursor;
    let right = cursor;
    const finishText = () => {
      if (open) parts.push(`<${open}>`);
      if (parts.length > 0) lines.push(`[${parts.join(" ")}] TJ`);
      open = "";
      parts = [];
    };
    const glyphItems = parseGlyphs(
      element.getAttribute("UnicodeString") ?? "",
      element.getAttribute("Indices") ?? "",
    );
    for (const { text, glyph, advance, offsetX, offsetY } of glyphItems) {
      const number = glyph ?? font.getGlyph(text.codePointAt(0) ?? 0);
      if (number >= font.glyphCount) continue;
      if (!glyphs.get(number)) glyphs.set(number, text);
      const width = font.getAdvance(number) * em;
      const vertical = isSideways ? font.getVertical(number) : undefined;
      const natural =
        (vertical ? vertical.advance * em : width) * (isBold ? 1.02 : 1);
      const step = advance === undefined ? natural : (advance * size) / 100;
      const x =
        cursor +
        direction * ((offsetX * size) / 100) -
        (isRightToLeft ? (vertical ? natural : width) : 0);
      const y = baseline - (offsetY * size) / 100;
      const code = (numbers?.[number] ?? number).toString(16).padStart(4, "0");
      if (vertical) {
        lines.push(
          `0 -1 -1 0 ${format(x + vertical.top * em)} ${format(y + width / 2)} Tm <${code}> Tj`,
        );
      } else {
        if (y !== lineY) {
          finishText();
          lines.push(
            `1 0 ${isItalic ? format(italicSkew) : 0} -1 ${format(x)} ${format(y)} Tm`,
          );
          pen = x;
          lineY = y;
        }
        const shift = Math.round(((pen - x) / size) * 1000 * 10) / 10;
        if (Math.abs(shift) >= 0.5) {
          if (open) parts.push(`<${open}>`);
          open = "";
          parts.push(format(shift));
          pen -= (shift * size) / 1000;
        }
        open += code;
        pen += width;
      }
      left = Math.min(left, x);
      right = Math.max(right, x + Math.max(width, step));
      cursor += direction * step;
    }
    finishText();
    if (lines.length === 0) return;
    const box: Box = {
      x: left,
      y: baseline - size,
      width: right - left,
      height: size * 1.3,
    };
    this.addLink(state, box);
    const paint = this.getPaint(fill, state, growBox(box, size), false);
    if (!paint || paint.type === "once") return;
    const { content } = state;
    this.setPaint(state, paint, isBold ? "both" : "fill");
    // A thin outline makes the letters as heavy as Windows shows them.
    if (isBold) content.push(`${format(size * 0.033)} w 1 j 2 Tr`);
    content.push(
      `BT ${content.use("Font", used.ref)} ${format(size)} Tf ${lines.join(" ")} ET`,
    );
  }
}

/** Fonts are kept by part and by their position in a collection. */
export function getFontKey(base: string, uri: string): string {
  const index = /#(\d+)$/.exec(uri)?.[1] ?? "0";
  return `${resolvePart(base, uri)}#${index}`;
}
