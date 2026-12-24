/** Parts that the readers of all versions share. */

import {
  documentToText,
  hasText,
  marks,
  type Block,
  type ContentBuilder,
  type Note,
  type PageText,
  type SharedContent,
} from "./document";

/** Notes in boxes in notes: deeper than this is a damaged file. */
export const maxDepth = 6;

export interface ReadResult {
  readonly blocks: Block[];
  /** False when text marked as deleted never ended. */
  readonly complete: boolean;
}

function toText(blocks: readonly Block[]) {
  return documentToText({
    version: "",
    blocks,
    notes: [],
    pageTexts: [],
    comments: [],
    pictures: 0,
    damaged: false,
  });
}

export class ReadContext {
  private readonly knownPageTexts = new Set<string>();

  constructor(
    readonly shared: SharedContent,
    /** Shows text that the undo history marks as deleted. */
    readonly keepDeleted = false,
  ) {}

  addNote(
    builder: ContentBuilder,
    kind: Note["kind"],
    readBlocks: () => Block[],
  ) {
    const { notes } = this.shared;
    const index = notes.length;
    // Reserved first, so that a note inside the note gets the next number.
    notes.push({ kind, blocks: [] });
    notes[index] = { kind, blocks: readBlocks() };
    builder.addText(`[${index + 1}]`, { note: index });
  }

  /** Documents repeat the same header after many formatting changes. */
  addPageText(kind: PageText["kind"], blocks: Block[]) {
    const key = `${kind}\n${toText(blocks)}`;
    if (!hasText(blocks) || this.knownPageTexts.has(key)) return;
    this.knownPageTexts.add(key);
    this.shared.pageTexts.push({ kind, blocks });
  }

  addComment(blocks: readonly Block[]) {
    const text = toText(blocks);
    if (text) this.shared.comments.push(text);
  }
}

const attributeMarks: Readonly<Record<number, number>> = {
  5: marks.superscript,
  6: marks.subscript,
  8: marks.italic,
  11: marks.underline,
  12: marks.bold,
  13: marks.strike,
  14: marks.underline,
  15: marks.smallCaps,
};
/** Extra large, very large, large, small and fine. */
const attributeScales = [2, 1.5, 1.2, 0.8, 0.6];

/** Applies an attribute of WordPerfect 5 and later by its number. */
export function applyAttribute(
  builder: ContentBuilder,
  attribute: number,
  on: boolean,
) {
  const scale = attributeScales[attribute];
  if (scale) builder.scale = on ? scale : 1;
  else if (attributeMarks[attribute]) {
    builder.setMark(attributeMarks[attribute], on);
  }
}

/** Applies the attributes of a table cell, which are bits in a number. */
export function applyAttributeWord(builder: ContentBuilder, word: number) {
  for (const attribute of Object.keys(attributeMarks).map(Number)) {
    if (word & (1 << attribute)) applyAttribute(builder, attribute, true);
  }
}
