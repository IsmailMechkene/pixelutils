import { getXmlAttribute, scanXml, type XmlToken } from "./xml";

export interface TableCell {
  /** Paragraphs are separated by line breaks. */
  readonly text: string;
  /** Columns that the cell covers. */
  readonly span: number;
}

export type Block =
  | {
      readonly kind: "paragraph";
      readonly text: string;
      /** 1 is the highest level. */
      readonly heading?: number;
      /** "•", "2." or "b)". */
      readonly marker?: string;
      /** Indentation, from 0. */
      readonly level?: number;
    }
  | {
      readonly kind: "table";
      readonly rows: readonly (readonly TableCell[])[];
    };

/** What a paragraph says about itself, before styles are looked up. */
export interface ParagraphProperties {
  style?: string;
  numberingId?: string;
  level?: number;
  outlineLevel?: number;
  /** PowerPoint marks titles with the type of their box. */
  placeholder?: string;
}

/** One document, footnote or comment. */
export interface Story {
  readonly id: string;
  readonly author?: string;
  readonly blocks: readonly Block[];
}

export interface StoryOptions {
  readonly describe?: (
    properties: ParagraphProperties,
  ) => Pick<
    Extract<Block, { kind: "paragraph" }>,
    "heading" | "marker" | "level"
  >;
  /** Text for a reference to a footnote or an endnote. */
  readonly reference?: (kind: "footnote" | "endnote", id: string) => string;
}

export interface ReadStories {
  readonly stories: readonly Story[];
  /** The XML stopped early or had places that made no sense. */
  readonly damaged: boolean;
}

interface OpenParagraph extends ParagraphProperties {
  text: string;
  /** Number of text boxes around it. */
  readonly depth: number;
}

interface OpenTable {
  rows: TableCell[][];
  row?: TableCell[];
  cell?: { lines: string[]; span: number };
}

// Deleted or moved text, second copies for old programs, reading aids above
// Asian characters, and formatting from before a tracked change.
const skipped = new Set(
  "Fallback moveFrom rt pPrChange rPrChange sectPrChange tblPrChange tcPrChange trPrChange".split(
    " ",
  ),
);
const repeatedPlaceholders = new Set(["sldNum", "dt", "ftr", "hdr"]);
const maxTableDepth = 50;

const readNumber = (value: string | undefined) => {
  const number = Number(value);
  return value && Number.isInteger(number) && number >= 0 ? number : undefined;
};

/** Reads the text of a Word or PowerPoint part, wherever it may stop. */
export function* readStories(
  xml: string,
  { describe = () => ({}), reference = () => "" }: StoryOptions = {},
): Generator<undefined, ReadStories> {
  const stories: Story[] = [];
  const paragraphs: OpenParagraph[] = [];
  const tables: OpenTable[] = [];
  let blocks: Block[] = [];
  let story: { id: string; author?: string } | undefined;
  let depth = 0;
  let runDepth = 0;
  let inText = false;
  let inProperties = false;
  let placeholder: string | undefined;
  let skipping: { name: string; depth: number } | undefined;
  let damaged = false;
  let openTags = 0;

  const addBlock = (block: Block) => {
    const cell = tables[tables.length - 1]?.cell;
    if (!cell) {
      blocks.push(block);
    } else if (block.kind === "paragraph") {
      cell.lines.push([block.marker, block.text].filter(Boolean).join(" "));
    } else {
      // A table inside a cell becomes lines of text.
      cell.lines.push(
        ...block.rows.map((row) => row.map(({ text }) => text).join(" | ")),
      );
    }
  };
  const closeParagraph = () => {
    const paragraph = paragraphs.pop();
    if (!paragraph) return;
    const text = paragraph.text.replace(/[ \t]+$/, "");
    if (
      paragraph.placeholder &&
      repeatedPlaceholders.has(paragraph.placeholder)
    )
      return;
    // Empty paragraphs count too when a list is numbered.
    const description = describe(paragraph);
    addBlock({ kind: "paragraph", text, ...(text.trim() ? description : {}) });
  };
  const closeCell = () => {
    const table = tables[tables.length - 1];
    if (!table?.cell) return;
    const { lines, span } = table.cell;
    table.cell = undefined;
    table.row ??= [];
    table.row.push({ text: lines.join("\n").trim(), span });
  };
  const closeRow = () => {
    closeCell();
    const table = tables[tables.length - 1];
    if (table?.row?.length) table.rows.push(table.row);
    if (table) table.row = undefined;
  };
  const closeTable = () => {
    closeRow();
    const table = tables.pop();
    if (table?.rows.length) addBlock({ kind: "table", rows: table.rows });
  };
  const closeStory = () => {
    while (paragraphs.length > 0) closeParagraph();
    while (tables.length > 0) closeTable();
    if (blocks.length > 0 || story) {
      stories.push({ id: "", ...story, blocks });
    }
    blocks = [];
    story = undefined;
    depth = 0;
    runDepth = 0;
    inText = false;
    inProperties = false;
  };
  const addText = (text: string) => {
    const paragraph = paragraphs[paragraphs.length - 1];
    if (paragraph) paragraph.text += text;
  };

  const open = (token: Extract<XmlToken, { kind: "open" }>) => {
    const { name, attributes, empty } = token;
    const attribute = (key: string) => getXmlAttribute(attributes, key);
    const paragraph = paragraphs[paragraphs.length - 1];
    if (skipped.has(name)) {
      if (!empty) skipping = { name, depth: 1 };
      return;
    }
    switch (name) {
      case "p":
        // Only a text box puts a paragraph inside a paragraph. Otherwise the
        // end of the last one was lost.
        if (paragraph && paragraph.depth >= depth) closeParagraph();
        paragraphs.push({ text: "", depth, placeholder });
        inProperties = false;
        inText = false;
        runDepth = 0;
        if (empty) closeParagraph();
        break;
      case "pPr": {
        inProperties = !empty;
        const level = readNumber(attribute("lvl"));
        if (paragraph && level) paragraph.level = level;
        break;
      }
      case "pStyle":
        if (paragraph && inProperties) paragraph.style = attribute("val");
        break;
      case "ilvl":
        if (paragraph && inProperties)
          paragraph.level = readNumber(attribute("val"));
        break;
      case "numId":
        if (paragraph && inProperties) paragraph.numberingId = attribute("val");
        break;
      case "outlineLvl":
        if (paragraph && inProperties)
          paragraph.outlineLevel = readNumber(attribute("val"));
        break;
      case "ph":
        placeholder = attribute("type") ?? "body";
        break;
      case "r":
        if (!empty) runDepth += 1;
        break;
      case "t":
        inText = !empty;
        break;
      case "tab":
      case "ptab":
        if (runDepth > 0) addText("\t");
        break;
      case "br":
      case "cr":
        if (!inProperties) addText("\n");
        break;
      case "noBreakHyphen":
        addText("\u2011");
        break;
      case "sym": {
        // Symbol fonts use private codes, which mean nothing elsewhere.
        const code = parseInt(attribute("char") ?? "", 16);
        if (code > 0 && code < 0xd800) addText(String.fromCharCode(code));
        break;
      }
      case "footnoteReference":
      case "endnoteReference":
        addText(
          reference(
            name === "footnoteReference" ? "footnote" : "endnote",
            attribute("id") ?? "",
          ),
        );
        break;
      case "txbxContent":
        if (!empty) depth += 1;
        break;
      case "tbl":
        if (empty || tables.length >= maxTableDepth) break;
        // A table never starts inside a paragraph, except in a text box.
        if (paragraph && paragraph.depth >= depth) closeParagraph();
        tables.push({ rows: [] });
        break;
      case "tr":
        closeRow();
        break;
      case "tc":
        closeCell();
        // PowerPoint keeps an empty cell for every column that is covered.
        if (attribute("hMerge") === "1") {
          if (!empty) skipping = { name, depth: 1 };
        } else if (tables.length > 0 && !empty) {
          tables[tables.length - 1].cell = {
            lines: [],
            span: Math.min(63, readNumber(attribute("gridSpan")) || 1),
          };
        }
        break;
      case "gridSpan": {
        const cell = tables[tables.length - 1]?.cell;
        if (cell) cell.span = Math.min(63, readNumber(attribute("val")) || 1);
        break;
      }
      case "footnote":
      case "endnote":
      case "comment":
        closeStory();
        // Notes with a type are only the lines above the notes.
        if (attribute("type") && attribute("type") !== "normal") {
          if (!empty) skipping = { name, depth: 1 };
        } else {
          story = { id: attribute("id") ?? "", author: attribute("author") };
        }
        break;
    }
  };

  const close = (name: string) => {
    switch (name) {
      case "p":
        closeParagraph();
        inText = false;
        break;
      case "pPr":
        inProperties = false;
        break;
      case "r":
        runDepth = Math.max(0, runDepth - 1);
        break;
      case "t":
        inText = false;
        break;
      case "txbxContent":
        while (paragraphs[paragraphs.length - 1]?.depth === depth && depth > 0)
          closeParagraph();
        depth = Math.max(0, depth - 1);
        runDepth = Math.max(1, runDepth);
        break;
      case "sp":
      case "graphicFrame":
        placeholder = undefined;
        break;
      case "tc":
        closeCell();
        break;
      case "tr":
        closeRow();
        break;
      case "tbl":
        closeTable();
        break;
      case "footnote":
      case "endnote":
      case "comment":
        closeStory();
        break;
    }
  };

  let count = 0;
  for (const token of scanXml(xml)) {
    count += 1;
    if (count % 5000 === 0) yield;
    if (token.kind === "broken") {
      damaged = true;
      skipping = undefined;
      inText = false;
      continue;
    }
    if (token.kind === "open" && !token.empty) openTags += 1;
    if (token.kind === "close") openTags -= 1;
    if (skipping) {
      if (token.kind === "text" || token.name !== skipping.name) continue;
      if (token.kind === "close") skipping.depth -= 1;
      else if (!token.empty) skipping.depth += 1;
      if (skipping.depth === 0) skipping = undefined;
      continue;
    }
    if (token.kind === "text") {
      if (inText) addText(token.text);
    } else if (token.kind === "open") {
      open(token);
    } else {
      close(token.name);
    }
  }
  closeStory();
  return { stories, damaged: damaged || openTags !== 0 };
}
