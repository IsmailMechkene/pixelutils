/** Reads documents of WordPerfect 5.0, 5.1 and 5.2. */

import { getWordPerfectCharacter } from "./charset";
import {
  ContentBuilder,
  eachParagraph,
  getParagraphText,
  type Alignment,
} from "./document";
import {
  applyAttribute,
  applyAttributeWord,
  maxDepth,
  type ReadContext,
  type ReadResult,
} from "./reader";

/** Whole length of the codes 0xC0 to 0xCF, both gates included. */
const fixedLengths = [4, 9, 11, 3, 3, 5, 6, 7, 4, 5, 6, 6, 8, 10, 10, 12];

const alignments: readonly Alignment[] = ["left", "justify", "center", "right"];
/** The definition of a table counts them in another order. */
const columnAlignments: readonly Alignment[] = [
  "left",
  "right",
  "center",
  "justify",
];

/** Puts accents behind the letter that they were printed over. */
function combineOverstrike(text: string) {
  const letters = text.replace(/\p{M}/gu, "");
  return (letters + text.replace(/\P{M}/gu, "")).normalize("NFC");
}

class Version5Reader {
  private readonly view: DataView;

  constructor(
    private readonly data: Uint8Array,
    private readonly context: ReadContext,
  ) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  private readPart(start: number, end: number, depth: number) {
    const builder = new ContentBuilder(this.context.shared);
    if (depth < maxDepth) this.read(start, end, builder, depth + 1);
    return builder.finish();
  }

  private readColumns(at: number, last: number) {
    const oldColumns = this.view.getUint16(at + 6, true);
    const start = at + 28 + oldColumns * 5;
    if (start + 24 > last) return [];
    const count = this.view.getUint16(start + 2, true);
    if (count > 32 || start + 24 + count * 5 > last) return [];
    return Array.from({ length: count }, (_, index) => ({
      attributes: this.view.getUint16(start + 24 + (count + index) * 2, true),
      align:
        columnAlignments[this.data[start + 24 + count * 4 + index] & 7] ??
        "left",
    }));
  }

  read(start: number, end: number, builder: ContentBuilder, depth: number) {
    const { data, view } = this;
    const { shared } = this.context;
    let columns: { attributes: number; align: Alignment }[] = [];
    let afterHyphen = false;

    for (let offset = start; offset < end;) {
      const code = data[offset];
      if (code >= 0x20 && code < 0x7f) {
        builder.addText(String.fromCharCode(code));
        afterHyphen = false;
        offset += 1;
        continue;
      }
      if (code < 0xc0) {
        offset += 1;
        const wasHyphen = afterHyphen;
        afterHyphen = false;
        switch (code) {
          case 0x02:
            builder.addText("#", { pageNumber: true });
            break;
          case 0x0a:
          case 0x8c:
          case 0x99:
            builder.endParagraph();
            break;
          case 0x0b:
          case 0x0d:
            if (!wasHyphen) builder.addText(" ");
            break;
          case 0x0c:
            builder.addPageBreak();
            break;
          case 0x81:
          case 0x82:
            builder.align = code === 0x81 ? "justify" : "left";
            break;
          case 0x94:
          case 0x95:
          case 0xad:
          case 0xae:
            afterHyphen = true;
            break;
          case 0xa0:
            builder.addText("\u00a0");
            break;
          case 0xa9:
          case 0xaa:
          case 0xab:
            builder.addText("-");
            afterHyphen = code !== 0xa9;
            break;
        }
        continue;
      }

      const length =
        code < 0xd0
          ? fixedLengths[code - 0xc0]
          : offset + 4 <= end
            ? view.getUint16(offset + 2, true) + 4
            : 0;
      if (
        length < (code < 0xd0 ? 3 : 8) ||
        offset + length > end ||
        data[offset + length - 1] !== code
      ) {
        if (code !== 0xff) shared.damaged = true;
        offset += 1;
        continue;
      }
      const at = offset;
      offset += length;
      const type = data[at + 1];
      /** The end of the data, before the closing length and gate. */
      const last = offset - 4;

      switch (code) {
        case 0xc0:
          builder.addText(getWordPerfectCharacter(data[at + 2], type, 5));
          afterHyphen = false;
          break;
        case 0xc1:
          if (type >> 6 === 3) builder.alignLine("center");
          else if (type >> 6 === 1 && type & 0x20) builder.alignLine("right");
          else if (type >> 6 !== 2) builder.addText("\t");
          break;
        case 0xc2:
          builder.addIndent();
          break;
        case 0xc3:
        case 0xc4:
          applyAttribute(builder, type, code === 0xc3);
          break;
        case 0xd0:
          if (type === 6 && at + 5 < last) {
            builder.align = alignments[data[at + 5]] ?? "left";
          }
          break;
        case 0xd1:
          if (type === 1 && at + 34 <= last) {
            builder.size = view.getUint16(at + 32, true) / 50 || builder.size;
          }
          break;
        case 0xd2:
          if (type === 0x0b) {
            columns = this.readColumns(at, last);
            builder.startTable();
          }
          break;
        case 0xd5:
          if (type <= 3 && at + 22 < last && data[at + 11] !== 0) {
            this.context.addPageText(
              type < 2 ? "header" : "footer",
              this.readPart(at + 22, last, depth),
            );
          }
          break;
        case 0xd6: {
          const text =
            type === 0 ? at + 8 + 2 * (data[at + 7] + 1) + 9 : at + 11;
          if (type > 1 || text > last) break;
          this.context.addNote(
            builder,
            type === 0 ? "footnote" : "endnote",
            () => this.readPart(text, last, depth),
          );
          break;
        }
        case 0xd7:
          // A reference holds the name of its target and the number to show.
          if (type === 7) {
            const separator = data.indexOf(0, at + 5);
            if (separator > 0 && separator < last) {
              this.addInline(separator + 1, last, builder, depth);
            }
          }
          break;
        case 0xd8:
          if (type === 0) builder.addText("[date]");
          else if (type === 1) this.addInline(at + 21, last, builder, depth);
          else if (type === 2) {
            const paragraphs = this.readPart(at + 6, last, depth);
            builder.addText(
              combineOverstrike(
                [...eachParagraph(paragraphs)].map(getParagraphText).join(""),
              ),
            );
          } else if (type === 3) this.addInline(at + 4, last, builder, depth);
          break;
        case 0xd9:
          if (type === 2 && at + 7 < last) {
            this.context.addComment(this.readPart(at + 7, last, depth));
          }
          break;
        case 0xda: {
          if (type > 4 || at + 121 > last) break;
          const content = data[at + 52];
          const captionEnd = at + 121 + view.getUint16(at + 119, true);
          if (captionEnd > last) break;
          builder.addBox(this.readPart(at + 121, captionEnd, depth));
          if (content === 16 || content === 17 || content === 8) {
            builder.addBox(this.readPart(captionEnd, last, depth));
          } else if (content >= 128 || content === 2) shared.pictures += 1;
          break;
        }
        case 0xdc:
        case 0xdd:
          if (type === 1 || type === 3) builder.startRow();
          else if (type === 2) builder.endTable();
          else if (code === 0xdc && type === 0 && at + 15 <= last) {
            this.startCell(at, builder, columns);
          }
          break;
      }
    }
  }

  private startCell(
    at: number,
    builder: ContentBuilder,
    columns: readonly { attributes: number; align: Alignment }[],
  ) {
    const { data, view } = this;
    const flags = data[at + 4];
    const column = columns[data[at + 5]];
    builder.startCell({
      colSpan: data[at + 6] & 0x3f,
      rowSpan: data[at + 7],
      covered: (data[at + 6] & 0x80) !== 0,
    });
    applyAttributeWord(
      builder,
      flags & 2 ? view.getUint16(at + 12, true) : (column?.attributes ?? 0),
    );
    if (flags & 1) builder.align = alignments[data[at + 14] & 7] ?? "left";
    else if (column) builder.align = column.align;
  }

  private addInline(
    start: number,
    end: number,
    builder: ContentBuilder,
    depth: number,
  ) {
    if (start < end && depth < maxDepth) {
      this.read(start, end, builder, depth + 1);
    }
  }
}

export function readVersion5(
  data: Uint8Array,
  context: ReadContext,
): ReadResult {
  const builder = new ContentBuilder(context.shared);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  new Version5Reader(data, context).read(
    view.getUint32(4, true),
    data.length,
    builder,
    0,
  );
  return { blocks: builder.finish(), complete: true };
}
