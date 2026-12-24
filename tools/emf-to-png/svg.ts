import { dropNeutralColor, isComplexText, type DecodedPicture } from "./canvas";
import {
  isEncoded,
  type Blend,
  type Clip,
  type Color,
  type Drawing,
  type ImageOperation,
  type Operation,
  type Paint,
  type Picture,
  type Stroke,
  type TextOperation,
} from "./drawing";
import { getFontStack } from "./fonts";
import {
  getScale,
  invert,
  multiply,
  transformPath,
  type Matrix,
  type PathData,
} from "./geometry";

export interface LinkedPicture extends Omit<DecodedPicture, "source"> {
  /** A data: address, so the file stays complete on its own. */
  readonly url: string;
}

export type LinkPicture = (
  picture: Picture,
) => Promise<LinkedPicture | undefined>;

export function escapeXml(text: string): string {
  return text
    .replace(/[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

class SvgWriter {
  readonly body: string[] = [];
  readonly definitions: string[] = [];
  private readonly clips = new Map<Clip, string>();
  private lastId = 0;

  constructor(
    private readonly link: LinkPicture,
    private readonly cssPixel: number,
    private readonly digits: number,
  ) {}

  private createId() {
    this.lastId += 1;
    return `d${this.lastId}`;
  }

  private number(value: number) {
    return String(Number(value.toFixed(this.digits)));
  }

  private path(path: PathData) {
    return path
      .map((item) => (typeof item === "string" ? item : this.number(item)))
      .join(" ");
  }

  private matrix(matrix: Matrix) {
    return `matrix(${matrix.map((value) => Number(value.toPrecision(8))).join(" ")})`;
  }

  private color(name: string, { r, g, b, a }: Color) {
    const hex = [r, g, b]
      .map((value) =>
        Math.max(0, Math.min(255, Math.round(value)))
          .toString(16)
          .padStart(2, "0"),
      )
      .join("");
    const opacity = a < 1 ? ` ${name}-opacity="${Number(a.toFixed(3))}"` : "";
    return `${name}="#${hex}"${opacity}`;
  }

  /** Nested clip paths, because all shapes have to contain a point. */
  private clip(clip: Clip) {
    if (clip.length === 0) return "";
    let id = this.clips.get(clip);
    if (!id) {
      let outer = "";
      for (const { path, evenOdd } of clip) {
        id = this.createId();
        this.definitions.push(
          `<clipPath id="${id}"${outer}><path d="${this.path(path)}"${evenOdd ? ' clip-rule="evenodd"' : ""}/></clipPath>`,
        );
        outer = ` clip-path="url(#${id})"`;
      }
      this.clips.set(clip, id as string);
    }
    return ` clip-path="url(#${id})"`;
  }

  private blend(blend: Blend) {
    return blend === "normal" ? "" : ` style="mix-blend-mode:${blend}"`;
  }

  private async paint(name: "fill" | "stroke", paint: Paint, blend: Blend) {
    if (paint.type === "solid") return this.color(name, paint.color);
    const id = this.createId();
    if (paint.type === "linear") {
      const stops = paint.stops
        .map(
          (stop) =>
            `<stop offset="${Number(stop.offset.toFixed(5))}" ${this.color("stop", stop.color).replace('stop="', 'stop-color="')}/>`,
        )
        .join("");
      const [x1, y1, x2, y2] = [paint.x1, paint.y1, paint.x2, paint.y2].map(
        (value) => this.number(value),
      );
      this.definitions.push(
        `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops}</linearGradient>`,
      );
    } else {
      const image = isEncoded(paint.image)
        ? paint.image
        : dropNeutralColor(paint.image, blend);
      const picture = await this.link(image);
      if (!picture) return undefined;
      const { width, height, url } = picture;
      this.definitions.push(
        `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${width}" height="${height}" patternTransform="${this.matrix(paint.matrix)}"><image width="${width}" height="${height}" href="${url}"${paint.smooth ? "" : ' style="image-rendering:pixelated"'}/></pattern>`,
      );
    }
    return `${name}="url(#${id})"`;
  }

  private stroke(stroke: Stroke, width: number) {
    const dash = stroke.dash.length
      ? ` stroke-dasharray="${stroke.dash.map((value) => this.number(value)).join(" ")}"`
      : "";
    const offset =
      dash && stroke.dashOffset
        ? ` stroke-dashoffset="${this.number(stroke.dashOffset)}"`
        : "";
    const cap = stroke.cap === "butt" ? "" : ` stroke-linecap="${stroke.cap}"`;
    return ` stroke-width="${this.number(width)}"${dash}${offset}${cap} stroke-linejoin="${stroke.join}" stroke-miterlimit="${this.number(stroke.miterLimit)}"`;
  }

  async add(operation: Operation) {
    const clip = this.clip(operation.clip);
    if (operation.type === "text") {
      this.body.push(this.text(operation, clip));
    } else if (operation.type === "image") {
      const image = await this.image(operation);
      if (image) this.body.push(clip ? `<g${clip}>${image}</g>` : image);
    } else if (operation.type === "group") {
      this.body.push(
        `<g${clip}><g transform="${this.matrix(operation.matrix)}">`,
      );
      for (const item of operation.operations) await this.add(item);
      this.body.push("</g></g>");
    } else {
      const { path, fill, stroke, evenOdd, blend } = operation;
      const common = `${clip}${this.blend(blend)}`;
      const fillText = fill && (await this.paint("fill", fill, blend));
      const strokeText =
        stroke && (await this.paint("stroke", stroke.paint, "normal"));
      const rule = evenOdd && fillText ? ' fill-rule="evenodd"' : "";
      const back = stroke?.matrix && invert(stroke.matrix);
      if (stroke?.matrix && back && strokeText) {
        // The pen is stretched, so the outline is written unstretched.
        if (fillText) {
          this.body.push(
            `<path d="${this.path(path)}" ${fillText}${rule}${common}/>`,
          );
        }
        const line = `<path d="${this.path(transformPath(path, back))}" fill="none" ${strokeText}${this.stroke(stroke, stroke.width || this.cssPixel / getScale(stroke.matrix))} transform="${this.matrix(stroke.matrix)}"/>`;
        this.body.push(common ? `<g${common}>${line}</g>` : line);
        return;
      }
      if (!fillText && !strokeText) return;
      this.body.push(
        `<path d="${this.path(path)}" ${fillText ?? 'fill="none"'}${rule}${
          stroke && strokeText
            ? ` ${strokeText}${this.stroke(stroke, stroke.width || this.cssPixel)}`
            : ""
        }${common}/>`,
      );
    }
  }

  private text(operation: TextOperation, clip: string) {
    const { font, cells, positions, align } = operation;
    const text = cells.join("");
    if (!text.trim() && !font.underline) return "";
    // SVG places single characters, so letters with marks stay together.
    const isSpread =
      positions !== undefined &&
      !isComplexText(text) &&
      cells.every((cell) => [...cell].length === 1);
    const x = isSpread
      ? positions.map((value) => this.number(value)).join(" ")
      : this.number(positions?.[0] ?? 0);
    const decoration = [
      font.underline ? "underline" : "",
      font.strikeout ? "line-through" : "",
    ]
      .filter(Boolean)
      .join(" ");
    const attributes = [
      `x="${x}"`,
      `font-family="${escapeXml(getFontStack(font.family))}"`,
      `font-size="${this.number(font.size)}"`,
      font.weight === 400 ? "" : `font-weight="${Math.round(font.weight)}"`,
      font.italic ? 'font-style="italic"' : "",
      decoration ? `text-decoration="${decoration}"` : "",
      align === "left"
        ? ""
        : `text-anchor="${align === "right" ? "end" : "middle"}"`,
      !isSpread && operation.width
        ? `textLength="${this.number(operation.width)}"`
        : "",
      this.color("fill", operation.color),
      `transform="${this.matrix(operation.matrix)}"`,
      'xml:space="preserve"',
    ]
      .filter(Boolean)
      .join(" ");
    const element = `<text ${attributes}>${escapeXml(text)}</text>`;
    return clip ? `<g${clip}>${element}</g>` : element;
  }

  private async image(operation: ImageOperation) {
    const { blend } = operation;
    const picture = await this.link(
      isEncoded(operation.image)
        ? operation.image
        : dropNeutralColor(operation.image, blend),
    );
    if (!picture) return undefined;
    let { matrix } = operation;
    let source = operation.source ?? {
      x: 0,
      y: 0,
      width: picture.width,
      height: picture.height,
    };
    if (source.width < 0) {
      source = { ...source, x: source.x + source.width, width: -source.width };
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
    if (!source.width || !source.height) return undefined;
    const opacity =
      operation.opacity < 1
        ? ` opacity="${Number(operation.opacity.toFixed(3))}"`
        : "";
    const element = `<image width="${picture.width}" height="${picture.height}" preserveAspectRatio="none" href="${picture.url}"/>`;
    return `<g transform="${this.matrix(matrix)}"${opacity}${this.blend(blend)}><svg width="1" height="1" preserveAspectRatio="none" viewBox="${source.x} ${source.y} ${source.width} ${source.height}">${element}</svg></g>`;
  }
}

/** Writes a drawing as SVG text. The file runs no scripts and loads nothing. */
export async function createSvg(
  drawing: Drawing,
  link: LinkPicture,
  background?: string,
): Promise<string> {
  const { view } = drawing;
  const digits = Math.max(
    0,
    Math.min(6, 5 - Math.floor(Math.log10(Math.max(view.width, view.height)))),
  );
  const linked = new Map<Picture, Promise<LinkedPicture | undefined>>();
  const writer = new SvgWriter(
    (picture) => {
      let result = linked.get(picture);
      if (!result) {
        result = link(picture);
        linked.set(picture, result);
      }
      return result;
    },
    view.width / drawing.width,
    digits,
  );
  for (const operation of drawing.operations) await writer.add(operation);
  const box = [view.x, view.y, view.width, view.height]
    .map((value) => Number(value.toFixed(digits)))
    .join(" ");
  const [width, height] = [drawing.width, drawing.height].map((value) =>
    Number(value.toFixed(2)),
  );
  const definitions = writer.definitions.length
    ? `<defs>${writer.definitions.join("")}</defs>\n`
    : "";
  const paper = background
    ? `<rect x="${view.x}" y="${view.y}" width="${view.width}" height="${view.height}" fill="${escapeXml(background)}"/>\n`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${box}">\n${definitions}${paper}${writer.body.filter(Boolean).join("\n")}\n</svg>\n`;
}
