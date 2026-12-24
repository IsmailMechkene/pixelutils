/**
 * Reads documents of WordPerfect 4.2 for DOS, which have no header at all.
 */

import { getDosCharacter } from "./charset";
import { ContentBuilder, marks } from "./document";
import { maxDepth, type ReadContext, type ReadResult } from "./reader";

/**
 * Whole length of the codes 0xC0 to 0xF6, both gates included. 0 stands for
 * codes that run up to the next byte with the same value.
 */
const lengths = [
  6, 4, 3, 5, 5, 6, 4, 6, 8, 42, 3, 6, 4, 3, 4, 3, 6, 0, 0, 4, 4, 4, 6, 0, 4, 4,
  4, 4, 0, 24, 4, 0, 4, 3, 0, 150, 6, 23, 11, 3, 3, 0, 0, 32, 4, 0, 44, 18, 6,
  106, 0, 100, 4, 0, 5,
];

/** Keeps the search for a missing end short in files of another kind. */
const maxCodeLength = 65_536;

/** Finds the end of a code, or 0 when there is none. */
function getCodeEnd(data: Uint8Array, offset: number) {
  const code = data[offset];
  const length = lengths[code - 0xc0];
  if (length === undefined) return 0;
  if (length > 0)
    return data[offset + length - 1] === code ? offset + length : 0;
  const limit = Math.min(data.length, offset + maxCodeLength);
  for (let at = offset + 1; at < limit; at += 1) {
    if (data[at] === code) return at + 1;
    // The character inside an extended character may look like a gate.
    if (data[at] === 0xe1 && data[at + 2] === 0xe1) at += 2;
  }
  return 0;
}

/**
 * Tells whether the content fits WordPerfect 4.2. "text" means that it holds
 * characters and line ends only.
 */
export function detectVersion4(
  data: Uint8Array,
): "document" | "text" | undefined {
  let codes = 0;
  let broken = 0;
  let controls = 0;
  let letters = 0;
  for (let offset = 0; offset < data.length;) {
    const value = data[offset];
    if (value >= 0xc0) {
      const end = getCodeEnd(data, offset);
      if (end > 0) codes += 1;
      else broken += 1;
      if (broken > 200 && broken > codes) return undefined;
      offset = end || offset + 1;
      continue;
    }
    if (value >= 0x80) codes += 1;
    else if (value >= 0x20) letters += 1;
    else if (value !== 0x1a && (value < 0x09 || value > 0x0d)) controls += 1;
    offset += 1;
  }
  if (letters < 3 || controls > letters / 50) return undefined;
  if (broken > codes / 20) return undefined;
  if (codes === 0) return "text";
  return codes < letters * 3 ? "document" : undefined;
}

function readRange(
  data: Uint8Array,
  start: number,
  end: number,
  builder: ContentBuilder,
  context: ReadContext,
  depth: number,
) {
  let afterHyphen = false;
  let raised = 0;

  function readPart(from: number, to: number) {
    const part = new ContentBuilder(context.shared);
    // The text of notes and headers starts after 0xFF and two margins.
    const marker = data.indexOf(0xff, from);
    if (marker > 0 && marker + 3 <= to && depth < maxDepth) {
      let first = marker;
      while (data[first] === 0xff) first += 1;
      readRange(data, first + 2, to, part, context, depth + 1);
    }
    return part.finish();
  }

  for (let offset = start; offset < end;) {
    const code = data[offset];
    if (code < 0xc0) {
      offset += 1;
      const wasHyphen = afterHyphen;
      afterHyphen = false;
      if (code >= 0x20 && code < 0x7f) {
        builder.addText(String.fromCharCode(code));
        if (raised) builder.setMark(raised, false);
        raised = 0;
        continue;
      }
      switch (code) {
        case 0x02:
          builder.addText("#", { pageNumber: true });
          break;
        case 0x09:
          builder.addText("\t");
          break;
        case 0x0a:
        case 0x8c:
          builder.endParagraph();
          break;
        case 0x0b:
        case 0x0d:
          if (!wasHyphen) builder.addText(" ");
          break;
        case 0x0c:
          builder.addPageBreak();
          break;
        case 0x92:
        case 0x93:
          builder.setMark(marks.strike, code === 0x92);
          break;
        case 0x94:
        case 0x95:
          builder.setMark(marks.underline, code === 0x94);
          break;
        case 0x9c:
        case 0x9d:
          builder.setMark(marks.bold, code === 0x9d);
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
        case 0xad:
        case 0xae:
          afterHyphen = true;
          break;
        case 0xb1:
          builder.addText("-");
          break;
        case 0xb2:
        case 0xb3:
          builder.setMark(marks.italic, code === 0xb2);
          break;
        case 0xbc:
        case 0xbd:
          raised = code === 0xbc ? marks.superscript : marks.subscript;
          builder.setMark(raised, true);
          break;
      }
      continue;
    }

    const next = getCodeEnd(data, offset);
    if (next === 0 || next > end) {
      if (code !== 0xff) context.shared.damaged = true;
      offset += 1;
      continue;
    }
    const at = offset;
    const last = next - 1;
    offset = next;
    switch (code) {
      case 0xc3:
        builder.alignLine("center");
        break;
      case 0xc4:
        if ((data[at + 1] & 0x7f) === 0x0a || (data[at + 1] & 0x7f) === 0x0c) {
          builder.alignLine("right");
        } else builder.addText("\t");
        break;
      case 0xcc:
      case 0xe0:
        builder.addIndent();
        break;
      case 0xd1:
        // Ends with 0xFF, the number of lines and what kind of text it is.
        if (last - at > 6 && data[last - 1] >> 2 !== 0) {
          context.addPageText(
            (data[last - 1] & 3) < 2 ? "header" : "footer",
            readPart(at + 3, last - 3),
          );
        }
        break;
      case 0xe1:
        builder.addText(getDosCharacter(data[at + 1]));
        break;
      case 0xd2:
      case 0xe2:
        context.addNote(
          builder,
          code === 0xe2 && data[at + 1] & 2 ? "endnote" : "footnote",
          () => readPart(at + 2, last),
        );
        break;
      case 0xeb:
        builder.addText("[date]");
        break;
      case 0xf2: {
        const comment = new ContentBuilder(context.shared);
        if (depth < maxDepth) {
          readRange(data, at + 5, last, comment, context, depth + 1);
        }
        context.addComment(comment.finish());
        break;
      }
    }
  }
}

export function readVersion4(
  data: Uint8Array,
  context: ReadContext,
): ReadResult {
  const builder = new ContentBuilder(context.shared);
  let end = data.length;
  // Files from CP/M days are padded to a full block.
  while (end > 0 && (data[end - 1] === 0x1a || data[end - 1] === 0)) end -= 1;
  readRange(data, 0, end, builder, context, 0);
  return { blocks: builder.finish(), complete: true };
}
