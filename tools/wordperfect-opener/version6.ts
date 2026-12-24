/** Reads documents of WordPerfect 6 and every later version. */

import { getWordPerfectCharacter, version6LowCharacters } from "./charset";
import { ContentBuilder, marks, type Alignment } from "./document";
import {
  applyAttribute,
  applyAttributeWord,
  maxDepth,
  type ReadContext,
  type ReadResult,
} from "./reader";

/** Whole length of the codes 0xF0 to 0xFE, both gates included. */
const fixedLengths = [4, 5, 3, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 8, 8];
/** Whole length of the details inside an end of line, from 0x80 on. */
const detailLengths = [5, 0, 4, 4, 9, 4, 10, 6, 5, 11, 0, 3, 3, 1];

const alignments: readonly Alignment[] = [
  "left",
  "justify",
  "center",
  "right",
  "justify",
  "left",
];

const packetTypes = { text: 0x08, comment: 0x1b, font: 0x25, graphic: 0x40 };

interface Packet {
  readonly flags: number;
  readonly type: number;
  readonly start: number;
  readonly end: number;
}

interface ColumnFormat {
  readonly attributes: number;
  readonly justification: number;
}

interface CodeParts {
  readonly packetIds: readonly number[];
  /** Where the documented data of the code starts and ends. */
  readonly start: number;
  readonly end: number;
}

class Version6Reader {
  private readonly view: DataView;
  private readonly packets: Packet[] = [];

  constructor(
    private readonly data: Uint8Array,
    private readonly context: ReadContext,
  ) {
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    this.readPackets();
  }

  private readPackets() {
    const { data, view } = this;
    const indexStart = view.getUint16(14, true) || 0x200;
    if (indexStart + 14 > data.length) return;
    const count = view.getUint16(indexStart + 2, true);
    for (let index = 1; index < count; index += 1) {
      const at = indexStart + index * 14;
      if (at + 14 > data.length) break;
      const start = view.getUint32(at + 10, true);
      const size = view.getUint32(at + 6, true);
      const valid = start + size <= data.length;
      this.packets.push({
        flags: data[at],
        type: data[at + 1],
        start: valid ? start : 0,
        end: valid ? start + size : 0,
      });
    }
  }

  getInitialSize() {
    const packet = this.packets.find(({ type }) => type === packetTypes.font);
    if (!packet) return 0;
    const start = packet.start + this.getChildren(packet).size;
    return start + 2 <= packet.end ? this.view.getUint16(start, true) / 50 : 0;
  }

  private getChildren(packet: Packet) {
    if ((packet.flags & 1) === 0 || packet.start + 2 > packet.end) {
      return { ids: [], size: 0 };
    }
    const count = this.view.getUint16(packet.start, true);
    const size = 2 + count * 2;
    if (packet.start + size > packet.end) return { ids: [], size: 2 };
    const ids = Array.from({ length: count }, (_, index) =>
      this.view.getUint16(packet.start + 2 + index * 2, true),
    );
    return { ids, size };
  }

  /** Reads the text that a packet, or the packet it points to, holds. */
  private readTextPacket(id: number, depth: number) {
    const builder = new ContentBuilder(this.context.shared);
    let packet: Packet | undefined = this.packets[id - 1];
    if (packet?.type === packetTypes.comment) {
      packet = this.getChildren(packet)
        .ids.map((child) => this.packets[child - 1])
        .find((child) => child?.type === packetTypes.text);
    }
    if (!packet || packet.type !== packetTypes.text || depth >= maxDepth) {
      return builder.finish();
    }
    const table = packet.start + this.getChildren(packet).size;
    if (table + 6 > packet.end) return builder.finish();
    const blockCount = this.view.getUint16(table, true);
    const start = table + 6 + blockCount * 4;
    if (blockCount === 0 || start > packet.end) return builder.finish();
    let size = 0;
    for (let index = 0; index < blockCount; index += 1) {
      size += this.view.getUint32(table + 6 + index * 4, true);
    }
    this.read(start, Math.min(packet.end, start + size), builder, depth + 1);
    return builder.finish();
  }

  /** Splits a variable-length code into its documented parts. */
  private getParts(offset: number, length: number): CodeParts {
    const { data, view } = this;
    const last = offset + length - 3;
    let at = offset + 5;
    const packetIds: number[] = [];
    if (data[offset + 4] & 0x80) {
      const count = data[at];
      at += 1;
      for (let index = 0; index < count && at + 2 <= last; index += 1) {
        packetIds.push(view.getUint16(at, true));
        at += 2;
      }
    }
    if (at + 2 > last) return { packetIds, start: last, end: last };
    const start = at + 2;
    return {
      packetIds,
      start,
      end: Math.min(last, start + view.getUint16(at, true)),
    };
  }

  read(start: number, end: number, builder: ContentBuilder, depth: number) {
    const { data, view } = this;
    const { shared } = this.context;
    let columns: ColumnFormat[] = [];
    let column = 0;
    let afterHyphen = false;
    /** Generated text, such as the number of a footnote, up to this code. */
    let skipUntil: readonly [group: number, code: number] | undefined;
    let deleted = false;

    const startCell = (parts: CodeParts | undefined) => {
      const cell = parts ? this.readCell(parts) : {};
      const format = columns[column];
      column += 1;
      builder.startCell(cell);
      const attributes = cell.attributes ?? format?.attributes;
      if (attributes) applyAttributeWord(builder, attributes);
      const justification = cell.justification ?? format?.justification;
      if (justification !== undefined) {
        builder.align = alignments[justification] ?? "left";
      }
    };

    const endLine = (code: number, parts?: CodeParts) => {
      if (code === 0) return;
      if (code <= 3 || (code >= 20 && code <= 22)) {
        if (!afterHyphen) builder.addText(" ");
      } else if (code <= 6 || (code >= 23 && code <= 25)) {
        builder.endParagraph();
      } else if (code === 7 || code === 26) {
        if (!builder.isEmptyLine) builder.endParagraph();
      } else if (code <= 9 || code >= 27) {
        builder.addPageBreak();
      } else if (code >= 17) {
        builder.endTable();
      } else {
        if (code > 10) {
          builder.startRow();
          column = 0;
        }
        startCell(parts);
      }
    };

    for (let offset = start; offset < end;) {
      const code = data[offset];
      const hidden = deleted || skipUntil !== undefined;
      if (code < 0x80) {
        if (!hidden && code > 0) {
          builder.addText(
            code <= 0x20
              ? version6LowCharacters[code - 1]
              : String.fromCharCode(code),
          );
          afterHyphen = false;
        }
        offset += 1;
        continue;
      }
      if (code < 0xd0) {
        offset += 1;
        if (hidden) continue;
        if (code >= 0xb4) endLine(0xd0 - code);
        else if (code === 0x80) builder.addText(" ");
        else if (code === 0x81) builder.addText("\u00a0");
        else if (code === 0x84) builder.addText("-");
        else if (code === 0x97) builder.addText("-");
        else if (code === 0x87) builder.endParagraph();
        afterHyphen = code >= 0x83 && code <= 0x86;
        continue;
      }

      const length =
        code >= 0xf0
          ? (fixedLengths[code - 0xf0] ?? 0)
          : offset + 4 <= end
            ? view.getUint16(offset + 2, true)
            : 0;
      const smallest = code >= 0xf0 ? 3 : 10;
      if (
        length < smallest ||
        offset + length > end ||
        data[offset + length - 1] !== code
      ) {
        shared.damaged = true;
        offset += 1;
        continue;
      }
      const at = offset;
      offset += length;
      const type = data[at + 1];

      if (code === 0xf1) {
        if (!this.context.keepDeleted && type <= 1) deleted = type === 0;
        continue;
      }
      if (skipUntil) {
        if (code === skipUntil[0] && type === skipUntil[1]) {
          skipUntil = undefined;
        }
        continue;
      }
      if (deleted) continue;

      if (code === 0xf0) {
        builder.addText(getWordPerfectCharacter(data[at + 2], type, 6));
        afterHyphen = false;
        continue;
      }
      if (code === 0xf2 || code === 0xf3) {
        applyAttribute(builder, type & 0x3f, code === 0xf2);
        continue;
      }
      if (code >= 0xf0) continue;

      const parts = this.getParts(at, length);
      const word = () =>
        parts.start + 2 <= parts.end ? view.getUint16(parts.start, true) : 0;
      switch (code) {
        case 0xd0:
          if (type <= 28) endLine(type, parts);
          afterHyphen = false;
          break;
        case 0xd3:
          if (type === 5 && parts.start < parts.end) {
            builder.align = alignments[data[parts.start]] ?? "left";
          }
          break;
        case 0xd4:
          if (type === 0x1a && parts.start + 8 <= parts.end) {
            builder.size = view.getUint16(parts.start + 6, true) / 50;
          } else if (type === 0x1b && word()) builder.size = word() / 50;
          else if (type === 0x1d) {
            const comment = this.readTextPacket(parts.packetIds[0], depth);
            this.context.addComment(comment);
          } else if (type === 0x2a) {
            builder.startTable();
            columns = [];
          } else if (type === 0x2c && parts.start + 12 <= parts.end) {
            columns.push({
              attributes: view.getUint16(parts.start + 7, true),
              justification: data[parts.start + 11] & 7,
            });
          } else if (type === 0x58 || type === 0x59) {
            builder.setMark(marks.strike, type === 0x58);
          }
          break;
        case 0xd6:
          if (type <= 3) {
            this.context.addPageText(
              type < 2 ? "header" : "footer",
              this.readTextPacket(parts.packetIds[0], depth),
            );
          }
          break;
        case 0xd7:
          if (type === 0 || type === 2) {
            this.context.addNote(
              builder,
              type === 0 ? "footnote" : "endnote",
              () => this.readTextPacket(parts.packetIds[0], depth),
            );
            skipUntil = [0xd7, type + 1];
          }
          break;
        case 0xda:
          // The number of the note at the start of its own text.
          if (depth > 0 && (type === 14 || type === 16)) {
            skipUntil = [0xda, type + 1];
          } else if (type === 4) {
            builder.addText("#", { pageNumber: true });
            skipUntil = [0xda, 5];
          }
          break;
        case 0xdd:
          if (type === 0 || type === 4 || type === 10) {
            const style = data[parts.start + 2];
            if (parts.start + 3 <= parts.end && style >= 68 && style <= 75) {
              builder.startHeading(style - 67);
            }
          } else if (type === 2 || type === 8) builder.endHeading();
          break;
        case 0xdf:
          if (type > 2) break;
          for (const id of parts.packetIds) {
            const kind = this.packets[id - 1]?.type;
            if (kind === packetTypes.graphic) shared.pictures += 1;
            else if (kind === packetTypes.text) {
              builder.addBox(this.readTextPacket(id, depth));
            }
          }
          break;
        case 0xe0: {
          const tab = type >> 3;
          if (tab === 6 || tab === 7) builder.addIndent();
          else if (tab === 8 || tab === 9) builder.alignLine("center");
          else if (tab === 16) builder.alignLine("right");
          else if (tab !== 0) builder.addText("\t");
          break;
        }
      }
    }
    return !deleted && !skipUntil;
  }

  private readCell({ start, end }: CodeParts) {
    const { data, view } = this;
    const cell: {
      colSpan?: number;
      rowSpan?: number;
      covered?: boolean;
      attributes?: number;
      justification?: number;
    } = {};
    // Data for WordPerfect's own use comes before the documented details.
    if (start + 2 > end) return cell;
    let at = start + 2 + view.getUint16(start, true);
    while (at < end) {
      const code = data[at];
      const length =
        code === 0x81 && at + 3 <= end
          ? view.getUint16(at + 1, true)
          : (detailLengths[code - 0x80] ?? 0);
      if (length === 0 || at + length > end) break;
      if (code === 0x84) {
        if (data[at + 1] & 1) cell.attributes = view.getUint16(at + 4, true);
        if (data[at + 1] & 2) cell.justification = data[at + 2] & 7;
      } else if (code === 0x85) {
        cell.covered = ((data[at + 1] | data[at + 2]) & 0x80) !== 0;
        cell.colSpan = data[at + 1] & 0x7f;
        cell.rowSpan = data[at + 2] & 0x7f;
      }
      at += length;
    }
    return cell;
  }
}

export function readVersion6(
  data: Uint8Array,
  context: ReadContext,
): ReadResult {
  const reader = new Version6Reader(data, context);
  const builder = new ContentBuilder(context.shared);
  builder.size = reader.getInitialSize();
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const start = view.getUint32(4, true);
  const stated = view.getUint32(20, true);
  // Some programs leave a wrong size, which would hide the text.
  const end = stated > start && stated <= data.length ? stated : data.length;
  const complete = reader.read(start, end, builder, 0);
  return { blocks: builder.finish(), complete };
}
