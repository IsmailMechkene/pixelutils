/** Reads documents of WordPerfect for Macintosh, versions 2 to 4. */

import { getWordPerfectCharacter, unknownCharacter } from "./charset";
import {
  ContentBuilder,
  eachParagraph,
  getParagraphText,
  marks,
  type Alignment,
} from "./document";
import { maxDepth, type ReadContext, type ReadResult } from "./reader";

/** Whole length of the codes 0xC0 to 0xCF, both gates included. */
const fixedLengths = [5, 8, 7, 4, 4, 7, 10, 7, 4, 5, 6, 6, 7, 9, 7, 4];

const alignments: readonly Alignment[] = [
  "left",
  "center",
  "right",
  "justify",
  "justify",
  "left",
];

const attributeMarks: Readonly<Record<number, number>> = {
  0: marks.bold,
  1: marks.italic,
  2: marks.underline,
  9: marks.strike,
  10: marks.subscript,
  11: marks.superscript,
  12: marks.underline,
  18: marks.smallCaps,
};
const attributeScales: Readonly<Record<number, number>> = {
  13: 2,
  14: 1.5,
  15: 1.2,
  16: 0.8,
  17: 0.6,
};

const macRoman = new TextDecoder("macintosh");

class MacReader {
  private readonly view: DataView;

  constructor(
    private readonly data: Uint8Array,
    private readonly context: ReadContext,
  ) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  private readPart(start: number, end: number, depth: number) {
    const builder = new ContentBuilder(this.context.shared);
    if (depth < maxDepth && start < end) {
      this.read(start, end, builder, depth + 1);
    }
    return builder.finish();
  }

  /** Text stored behind its own length. */
  private readSized(at: number, last: number, depth: number) {
    const size = at + 2 <= last ? this.view.getUint16(at) : 0;
    const end = Math.min(last, at + 2 + size);
    return { blocks: this.readPart(at + 2, end, depth), end };
  }

  read(start: number, end: number, builder: ContentBuilder, depth: number) {
    const { data, view } = this;
    const { shared } = this.context;
    let deleted = false;

    for (let offset = start; offset < end;) {
      const code = data[offset];
      if (code < 0xc0) {
        offset += 1;
        if (deleted) continue;
        if (code >= 0x20 && code < 0x7f) {
          builder.addText(String.fromCharCode(code));
        } else if (code === 0x80) builder.endParagraph();
        else if (code === 0x81) builder.addPageBreak();
        else if (code === 0x82) builder.addText("\t");
        else if (code === 0x84 || code === 0x85) builder.addIndent();
        else if (code === 0x96) builder.addText("-");
        else if (code === 0xa0) builder.addText("\u00a0");
        else if (code === 0xa1) builder.addText("#", { pageNumber: true });
        continue;
      }

      const length =
        code < 0xd0
          ? fixedLengths[code - 0xc0]
          : offset + 4 <= end
            ? view.getUint16(offset + 2) + 4
            : 0;
      if (
        length < (code < 0xd0 ? 3 : 6) ||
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
      const last = offset - 4;

      if (code === 0xcd) {
        if (!this.context.keepDeleted && type <= 1) deleted = type === 0;
        continue;
      }
      if (deleted) continue;

      switch (code) {
        case 0xc0: {
          const character = getWordPerfectCharacter(
            data[at + 2],
            data[at + 3],
            5,
          );
          builder.addText(
            type >= 0x20
              ? macRoman.decode(data.subarray(at + 1, at + 2))
              : character,
          );
          break;
        }
        case 0xc1:
          if (type === 1) builder.alignLine("center");
          else if (type === 2) builder.alignLine("right");
          else if (type !== 3 && type !== 4) builder.addText("\t");
          break;
        case 0xc2:
          builder.addIndent();
          break;
        case 0xc3: {
          const on = (data[at + 2] & 1) === 1;
          if (attributeMarks[type]) builder.setMark(attributeMarks[type], on);
          else if (attributeScales[type]) {
            builder.scale = on ? attributeScales[type] : 1;
          }
          break;
        }
        case 0xc4:
          builder.addText(String.fromCharCode(type));
          break;
        case 0xc8:
          builder.addText(unknownCharacter);
          break;
        case 0xd0:
          if (type === 6 && at + 5 < last) {
            builder.align = alignments[data[at + 5]] ?? "left";
          }
          break;
        case 0xd1:
          if (type === 2 && at + 8 <= last) {
            builder.size = view.getUint16(at + 6);
          }
          break;
        case 0xd5: {
          if (type > 3 || at + 20 > last) break;
          // The text before the last change comes first.
          const next = at + 20 + view.getUint16(at + 18);
          if (next + 7 > last) break;
          this.context.addPageText(
            type < 2 ? "header" : "footer",
            this.readSized(next + 5, last, depth).blocks,
          );
          break;
        }
        case 0xd6: {
          if (type > 1 || at + 31 > last) break;
          const breaks = at + 31 + view.getUint16(at + 29) * 4;
          if (breaks + 2 > last) break;
          const text = breaks + 2 + view.getUint16(breaks) * 6;
          this.context.addNote(
            builder,
            type === 0 ? "footnote" : "endnote",
            () => this.readPart(text, last, depth),
          );
          break;
        }
        case 0xd8:
          if (type === 0) builder.addText("[date]");
          else if (type === 6) builder.addText("#", { pageNumber: true });
          else if (type === 2) {
            const text = [...eachParagraph(this.readPart(at + 9, last, depth))]
              .map(getParagraphText)
              .join("");
            builder.addText(text.normalize("NFC"));
          } else if ((type === 4 || type === 5) && at + 9 <= last) {
            const size = data[at + 8];
            builder.addText(
              macRoman.decode(
                data.subarray(at + 9, Math.min(last, at + 9 + size)),
              ),
            );
          }
          break;
        case 0xda: {
          if (type > 5 || at + 84 > last) break;
          const content = data[at + 52];
          const caption = at + 82 + data[at + 81] * 8;
          if (caption + 2 > last) break;
          const first = this.readSized(caption, last, depth);
          builder.addBox(first.blocks);
          builder.addBox(this.readSized(first.end, last, depth).blocks);
          if (content >= 1 && content <= 3) shared.pictures += 1;
          break;
        }
        case 0xdc:
          this.endLine(type, builder);
          break;
        case 0xe2:
          if (type === 1) {
            builder.startTable();
            builder.startCell();
          } else if (type === 2 && at + 8 <= last) {
            builder.setCellSpan(
              view.getUint16(at + 4) + 1,
              view.getUint16(at + 6) + 1,
            );
          }
          break;
      }
    }
    return !deleted;
  }

  private endLine(type: number, builder: ContentBuilder) {
    switch (type) {
      case 0x00:
      case 0x01:
        builder.addText(" ");
        break;
      case 0x02:
      case 0x03:
      case 0x04:
      case 0x06:
      case 0x0a:
      case 0x0b:
        builder.endParagraph();
        break;
      case 0x05:
      case 0x07:
      case 0x09:
      case 0x15:
        builder.addPageBreak();
        break;
      case 0x08:
      case 0x14:
        if (!builder.isEmptyLine) builder.endParagraph();
        break;
      case 0x0c:
      case 0x0d:
        builder.addText("-");
        break;
      case 0x16:
        builder.startCell();
        break;
      case 0x18:
      case 0x19:
      case 0x1c:
      case 0x1d:
        builder.startRow();
        builder.startCell();
        break;
      case 0x1a:
      case 0x1b:
        builder.endTable();
        break;
    }
  }
}

export function readMacVersion(
  data: Uint8Array,
  context: ReadContext,
): ReadResult {
  const builder = new ContentBuilder(context.shared);
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const complete = new MacReader(data, context).read(
    view.getUint32(4, true),
    data.length,
    builder,
    0,
  );
  return { blocks: builder.finish(), complete };
}
