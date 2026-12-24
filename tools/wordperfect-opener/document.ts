/** What the readers of the different WordPerfect versions produce. */

export const marks = {
  bold: 1,
  italic: 2,
  underline: 4,
  strike: 8,
  superscript: 16,
  subscript: 32,
  smallCaps: 64,
} as const;

export type Alignment = "left" | "center" | "right" | "justify";

export interface TextRun {
  readonly text: string;
  /** The bits of `marks` that apply. */
  readonly marks: number;
  /** Points, or 0 for the size the document starts with. */
  readonly size: number;
  /** Position in `WordPerfectDocument.notes`. */
  readonly note?: number;
  /** The number of the page, which changes on every page. */
  readonly pageNumber?: boolean;
}

export interface Paragraph {
  readonly kind: "paragraph";
  readonly runs: readonly TextRun[];
  readonly align: Alignment;
  /** Steps of half an inch. */
  readonly indent: number;
  /** 1 to 3 for headings, 0 for normal text. */
  readonly heading: number;
  readonly pageBreakBefore: boolean;
}

export interface TableCell {
  readonly blocks: readonly Paragraph[];
  readonly colSpan: number;
  readonly rowSpan: number;
}

export interface Table {
  readonly kind: "table";
  readonly rows: readonly (readonly TableCell[])[];
}

export type Block = Paragraph | Table;

export interface Note {
  readonly kind: "footnote" | "endnote";
  readonly blocks: readonly Block[];
}

export interface PageText {
  readonly kind: "header" | "footer";
  readonly blocks: readonly Block[];
}

export interface WordPerfectDocument {
  /** For example "WordPerfect 5.1". */
  readonly version: string;
  readonly blocks: readonly Block[];
  readonly notes: readonly Note[];
  readonly pageTexts: readonly PageText[];
  readonly comments: readonly string[];
  readonly pictures: number;
  /** Parts of the file could not be followed. */
  readonly damaged: boolean;
}

/** Protects memory against files that repeat the same text endlessly. */
const maxCharacters = 20_000_000;
const maxBlocks = 400_000;
/** WordPerfect's own starting size in points. */
const defaultSize = 12;

type Mutable<T> = { -readonly [Key in keyof T]: T[Key] };

/** What all parts of one document share. */
export interface SharedContent {
  readonly notes: Note[];
  readonly pageTexts: PageText[];
  readonly comments: string[];
  pictures: number;
  characters: number;
  blocks: number;
  damaged: boolean;
}

export function createSharedContent(): SharedContent {
  return {
    notes: [],
    pageTexts: [],
    comments: [],
    pictures: 0,
    characters: 0,
    blocks: 0,
    damaged: false,
  };
}

interface OpenTable {
  readonly rows: TableCell[][];
  cell?: { blocks: Paragraph[]; colSpan: number; rowSpan: number };
  /** The text of a cell that only continues another one is left out. */
  covered: boolean;
}

/** Turns the stream of characters and codes into paragraphs and tables. */
export class ContentBuilder {
  readonly blocks: Block[] = [];
  marks = 0;
  size = 0;
  /** Enlargement from codes such as Large and Very Large. */
  scale = 1;
  align: Alignment = "left";
  private heading = 0;
  private lineHeading = 0;
  private runs: Mutable<TextRun>[] = [];
  private lineAlign?: Alignment;
  private indent = 0;
  private breakNext = false;
  private table?: OpenTable;
  private afterParagraph: Block[] = [];
  private outerFormat = { marks: 0, align: "left" as Alignment };

  constructor(readonly shared: SharedContent) {}

  get isEmptyLine() {
    return this.runs.length === 0;
  }

  get inTable() {
    return this.table !== undefined;
  }

  addText(text: string, extra?: Pick<TextRun, "note" | "pageNumber">) {
    if (!text) return;
    this.shared.characters += text.length;
    if (this.shared.characters > maxCharacters) {
      this.shared.damaged = true;
      return;
    }
    const size =
      this.scale === 1
        ? this.size
        : Math.round((this.size || defaultSize) * this.scale * 2) / 2;
    const marks = this.marks;
    const last = this.runs.at(-1);
    if (
      !extra &&
      last &&
      last.marks === marks &&
      last.size === size &&
      last.note === undefined &&
      !last.pageNumber
    ) {
      last.text += text;
    } else {
      this.runs.push({ text, marks, size, ...extra });
    }
  }

  setMark(mark: number, on: boolean) {
    this.marks = on ? this.marks | mark : this.marks & ~mark;
  }

  /** Centres or right-aligns the rest of the line. */
  alignLine(align: Alignment) {
    if (this.isEmptyLine) this.lineAlign = align;
    else this.addText("\t");
  }

  addIndent() {
    if (this.isEmptyLine) this.indent = Math.min(this.indent + 1, 12);
    else this.addText("\t");
  }

  endParagraph() {
    this.shared.blocks += 1;
    const paragraph: Paragraph = {
      kind: "paragraph",
      runs: this.shared.blocks > maxBlocks ? [] : this.runs,
      align: this.lineAlign ?? this.align,
      indent: this.indent,
      heading: this.lineHeading || this.heading,
      pageBreakBefore: this.breakNext && !this.table,
    };
    this.runs = [];
    this.lineAlign = undefined;
    this.lineHeading = 0;
    this.indent = 0;
    this.breakNext = false;
    if (this.shared.blocks > maxBlocks) {
      this.shared.damaged = true;
      return;
    }
    const boxes = this.afterParagraph;
    this.afterParagraph = [];
    if (!this.table) this.blocks.push(paragraph, ...boxes);
    else if (!this.table.covered) {
      this.table.cell?.blocks.push(paragraph, ...eachParagraph(boxes));
    }
  }

  /** Text boxes follow the paragraph that they belong to. */
  addBox(blocks: readonly Block[]) {
    if (hasText(blocks)) this.afterParagraph.push(...blocks);
  }

  startHeading(level: number) {
    this.heading = Math.min(3, level);
  }

  endHeading() {
    if (!this.isEmptyLine) this.lineHeading = this.heading;
    this.heading = 0;
  }

  addPageBreak() {
    if (this.runs.length > 0) this.endParagraph();
    this.breakNext = true;
  }

  startTable() {
    if (this.table) this.endTable();
    if (this.runs.length > 0) this.endParagraph();
    this.outerFormat = { marks: this.marks, align: this.align };
    this.table = { rows: [], covered: false };
  }

  startRow() {
    if (!this.table) this.startTable();
    this.endCell();
    this.table?.rows.push([]);
  }

  startCell({ colSpan = 1, rowSpan = 1, covered = false } = {}) {
    if (!this.table || this.table.rows.length === 0) this.startRow();
    this.endCell();
    if (!this.table) return;
    this.table.covered = covered;
    this.table.cell = {
      blocks: [],
      colSpan: 1,
      rowSpan: 1,
    };
    this.setCellSpan(colSpan, rowSpan);
  }

  setCellSpan(colSpan: number, rowSpan: number) {
    const cell = this.table?.cell;
    if (!cell) return;
    cell.colSpan = Math.min(Math.max(1, colSpan), 64);
    cell.rowSpan = Math.min(Math.max(1, rowSpan), 1000);
  }

  endCell() {
    const table = this.table;
    if (!table) return;
    if (table.cell && (this.runs.length > 0 || !table.cell.blocks.length)) {
      this.endParagraph();
    }
    this.runs = [];
    if (table.cell && !table.covered) table.rows.at(-1)?.push(table.cell);
    table.cell = undefined;
    table.covered = false;
    this.marks = this.outerFormat.marks;
    this.align = this.outerFormat.align;
  }

  endTable() {
    const table = this.table;
    if (!table) return;
    this.endCell();
    this.table = undefined;
    const rows = table.rows.filter((row) => row.length > 0);
    if (rows.length > 0) this.blocks.push({ kind: "table", rows });
  }

  finish(): Block[] {
    if (this.table) this.endTable();
    if (this.runs.length > 0 || this.afterParagraph.length > 0) {
      this.endParagraph();
    }
    return this.blocks;
  }
}

/** Every paragraph, including those in tables. */
export function* eachParagraph(blocks: readonly Block[]): Generator<Paragraph> {
  for (const block of blocks) {
    if (block.kind === "paragraph") yield block;
    else {
      for (const row of block.rows) {
        for (const cell of row) yield* cell.blocks;
      }
    }
  }
}

export function getParagraphText(paragraph: Paragraph) {
  return paragraph.runs.map((run) => run.text).join("");
}

export function hasText(blocks: readonly Block[]) {
  for (const paragraph of eachParagraph(blocks)) {
    if (getParagraphText(paragraph).trim()) return true;
  }
  return false;
}

/**
 * Marks short lines in clearly larger type as headings, because most documents
 * were written without heading styles.
 */
export function markHeadings(blocks: readonly Block[]): Block[] {
  const sizes = new Map<number, number>();
  for (const paragraph of eachParagraph(blocks)) {
    for (const run of paragraph.runs) {
      sizes.set(run.size, (sizes.get(run.size) ?? 0) + run.text.length);
    }
  }
  let bodySize = 0;
  let most = -1;
  for (const [size, count] of sizes) {
    if (count > most) [bodySize, most] = [size, count];
  }
  bodySize ||= defaultSize;

  function getLevel(paragraph: Paragraph) {
    if (paragraph.heading) return paragraph.heading;
    const text = getParagraphText(paragraph).trim();
    if (text.length > 120 || !/\p{L}/u.test(text)) return 0;
    const smallest = Math.min(
      ...paragraph.runs
        .filter((run) => run.text.trim())
        .map((run) => (run.size || bodySize) / bodySize),
    );
    if (smallest >= 1.6) return 1;
    if (smallest >= 1.3) return 2;
    return smallest >= 1.15 ? 3 : 0;
  }

  const result = blocks.map((block): Block => {
    if (block.kind === "table") return block;
    const heading = getLevel(block);
    return heading === block.heading ? block : { ...block, heading };
  });
  const headings = result.filter(
    (block) => block.kind === "paragraph" && block.heading > 0,
  ).length;
  // Large type everywhere is a poster or a form, not a list of headings.
  return headings > 8 && headings * 2 > result.length ? [...blocks] : result;
}

function blocksToText(blocks: readonly Block[]): string {
  return blocks
    .map((block) => {
      if (block.kind === "paragraph") {
        return `${block.pageBreakBefore ? "\n" : ""}${"\t".repeat(block.indent)}${getParagraphText(block)}`;
      }
      return block.rows
        .map((row) =>
          row
            .map((cell) =>
              cell.blocks
                .map((paragraph) =>
                  getParagraphText(paragraph).replace(/\t/g, " ").trim(),
                )
                .filter(Boolean)
                .join(" / "),
            )
            .join("\t"),
        )
        .join("\n");
    })
    .join("\n");
}

/** The document as plain text, with notes and comments at the end. */
export function documentToText(content: WordPerfectDocument): string {
  const parts: string[] = [];
  const headers = content.pageTexts.map(
    ({ kind, blocks }) =>
      `[${kind === "header" ? "Header" : "Footer"}] ${blocksToText(blocks).trim()}`,
  );
  if (headers.length > 0) parts.push(headers.join("\n"));
  parts.push(blocksToText(content.blocks));
  if (content.notes.length > 0) {
    parts.push(
      `Notes\n${content.notes
        .map(
          (note, index) => `[${index + 1}] ${blocksToText(note.blocks).trim()}`,
        )
        .join("\n")}`,
    );
  }
  if (content.comments.length > 0) {
    parts.push(`Comments\n${content.comments.join("\n")}`);
  }
  return parts
    .join("\n\n")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();
}
