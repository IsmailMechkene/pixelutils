/** Writes the recovered document as a small Word file (Office Open XML). */

import { createStoredZip } from "@/lib/file-tools/zip";

import {
  marks,
  type Block,
  type Note,
  type Paragraph,
  type Table,
  type TextRun,
  type WordPerfectDocument,
} from "./document";

const encoder = new TextEncoder();
const wordNamespace =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const officeRelationships =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const contentTypePrefix =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.";
const xmlStart = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
/** Text width of the page in twentieths of a point. */
const pageWidth = 9360;
/** Word opens no table with more columns than this. */
const maxColumns = 63;

function escapeXml(text: string) {
  return (
    text
      // Word refuses files with characters that XML does not allow.
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
      .replace(
        /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g,
        "\ufffd",
      )
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
  );
}

function runToXml(run: TextRun, notes: readonly Note[]) {
  const note = run.note === undefined ? undefined : notes[run.note];
  if (note) {
    // Word reserves the first two numbers for the lines above the notes.
    return `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:${note.kind}Reference w:id="${(run.note ?? 0) + 1}"/></w:r>`;
  }
  // The order of these elements is fixed in the file format.
  const properties = [
    run.marks & marks.bold ? "<w:b/>" : "",
    run.marks & marks.italic ? "<w:i/>" : "",
    run.marks & marks.smallCaps ? "<w:smallCaps/>" : "",
    run.marks & marks.strike ? "<w:strike/>" : "",
    run.size > 0
      ? `<w:sz w:val="${Math.min(Math.max(2, Math.round(run.size * 2)), 3276)}"/>`
      : "",
    run.marks & marks.underline ? '<w:u w:val="single"/>' : "",
    run.marks & marks.superscript
      ? '<w:vertAlign w:val="superscript"/>'
      : run.marks & marks.subscript
        ? '<w:vertAlign w:val="subscript"/>'
        : "",
  ].join("");
  const format = properties ? `<w:rPr>${properties}</w:rPr>` : "";
  if (run.pageNumber) {
    return `<w:fldSimple w:instr=" PAGE "><w:r>${format}<w:t>${escapeXml(run.text)}</w:t></w:r></w:fldSimple>`;
  }
  const content = run.text
    .split("\t")
    .map((part) =>
      part ? `<w:t xml:space="preserve">${escapeXml(part)}</w:t>` : "",
    )
    .join("<w:tab/>");
  return `<w:r>${format}${content}</w:r>`;
}

function paragraphToXml(
  paragraph: Paragraph,
  notes: readonly Note[],
  start = "",
) {
  const properties = [
    paragraph.heading > 0
      ? `<w:pStyle w:val="Heading${paragraph.heading}"/>`
      : "",
    paragraph.pageBreakBefore ? "<w:pageBreakBefore/>" : "",
    paragraph.indent > 0 ? `<w:ind w:left="${paragraph.indent * 720}"/>` : "",
    paragraph.align === "left"
      ? ""
      : `<w:jc w:val="${paragraph.align === "justify" ? "both" : paragraph.align}"/>`,
  ].join("");
  const runs = paragraph.runs.map((run) => runToXml(run, notes)).join("");
  return `<w:p>${properties ? `<w:pPr>${properties}</w:pPr>` : ""}${start}${runs}</w:p>`;
}

function tableToXml(table: Table, notes: readonly Note[]) {
  /** Columns taken by a taller cell from a row above, with its width. */
  let covered = new Map<number, { rows: number; colSpan: number }>();
  let columns = 1;
  const rows = table.rows.map((row) => {
    const next = new Map<number, { rows: number; colSpan: number }>();
    const cells: string[] = [];
    let column = 0;

    function addCell(colSpan: number, merge: string, content: string) {
      const span = colSpan > 1 ? `<w:gridSpan w:val="${colSpan}"/>` : "";
      cells.push(
        `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/>${span}${merge}</w:tcPr>${content}</w:tc>`,
      );
      column += colSpan;
    }
    function addCovered() {
      for (;;) {
        const above = covered.get(column);
        if (!above || column + above.colSpan > maxColumns) return;
        if (above.rows > 1) {
          next.set(column, { ...above, rows: above.rows - 1 });
        }
        addCell(above.colSpan, "<w:vMerge/>", "<w:p/>");
      }
    }

    for (const cell of row) {
      addCovered();
      const colSpan = Math.min(cell.colSpan, maxColumns - column);
      if (colSpan < 1) break;
      if (cell.rowSpan > 1) {
        next.set(column, { rows: cell.rowSpan - 1, colSpan });
      }
      addCell(
        colSpan,
        cell.rowSpan > 1 ? '<w:vMerge w:val="restart"/>' : "",
        cell.blocks.map((block) => paragraphToXml(block, notes)).join("") ||
          "<w:p/>",
      );
    }
    addCovered();
    covered = next;
    columns = Math.max(columns, column);
    return `<w:tr>${cells.join("")}</w:tr>`;
  });

  const borders = ["top", "left", "bottom", "right", "insideH", "insideV"]
    .map(
      (side) =>
        `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`,
    )
    .join("");
  const grid = `<w:gridCol w:w="${Math.floor(pageWidth / columns)}"/>`.repeat(
    columns,
  );
  return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${borders}</w:tblBorders></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows.join("")}</w:tbl>`;
}

function blocksToXml(
  blocks: readonly Block[],
  notes: readonly Note[],
  start = "",
) {
  const parts: string[] = [];
  let first = start;
  blocks.forEach((block, index) => {
    if (block.kind === "paragraph") {
      parts.push(paragraphToXml(block, notes, first));
      first = "";
      return;
    }
    if (first) parts.push(`<w:p>${first}</w:p>`);
    first = "";
    parts.push(tableToXml(block, notes));
    // Word joins tables that touch and needs a paragraph after the last one.
    if (blocks[index + 1]?.kind !== "paragraph") parts.push("<w:p/>");
  });
  return parts.join("") || `<w:p>${start}</w:p>`;
}

function notesToXml(kind: Note["kind"], notes: readonly Note[]) {
  const own = notes
    .map((note, index) => {
      if (note.kind !== kind) return "";
      // A note inside a note is not possible in Word, so its mark stays text.
      const content = blocksToXml(
        note.blocks,
        [],
        `<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:${kind}Ref/></w:r><w:r><w:t xml:space="preserve"> </w:t></w:r>`,
      );
      return `<w:${kind} w:id="${index + 1}">${content}</w:${kind}>`;
    })
    .join("");
  const separators = [
    ["separator", -1],
    ["continuationSeparator", 0],
  ]
    .map(
      ([name, id]) =>
        `<w:${kind} w:type="${name}" w:id="${id}"><w:p><w:r><w:${name}/></w:r></w:p></w:${kind}>`,
    )
    .join("");
  return `<w:${kind}s ${wordNamespace}>${separators}${own}</w:${kind}s>`;
}

function getStyles() {
  const headings = [32, 28, 24]
    .map(
      (size, index) =>
        `<w:style w:type="paragraph" w:styleId="Heading${index + 1}"><w:name w:val="heading ${index + 1}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="${index}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr></w:style>`,
    )
    .join("");
  return `<w:styles ${wordNamespace}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${headings}</w:styles>`;
}

/**
 * Builds a .docx file. Only the first header and the first footer fit, because
 * WordPerfect changes them in the middle of a text and Word per section.
 */
export function createDocx(content: WordPerfectDocument): Uint8Array {
  const { blocks, notes, pageTexts } = content;
  const parts: { name: string; type: string; xml: string }[] = [
    { name: "styles", type: "styles", xml: getStyles() },
  ];
  for (const kind of ["footnote", "endnote"] as const) {
    if (!notes.some((note) => note.kind === kind)) continue;
    parts.push({
      name: `${kind}s`,
      type: `${kind}s`,
      xml: notesToXml(kind, notes),
    });
  }
  let references = "";
  for (const kind of ["header", "footer"] as const) {
    const first = pageTexts.find((item) => item.kind === kind);
    if (!first) continue;
    const tag = kind === "header" ? "hdr" : "ftr";
    parts.push({
      name: kind,
      type: kind,
      xml: `<w:${tag} ${wordNamespace}>${blocksToXml(first.blocks, [])}</w:${tag}>`,
    });
    references += `<w:${kind}Reference w:type="default" r:id="${kind}"/>`;
  }

  const body = blocksToXml(blocks, notes);
  const document = `<w:document ${wordNamespace} xmlns:r="${officeRelationships}"><w:body>${body}<w:sectPr>${references}<w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;

  const packageRelationships =
    'xmlns="http://schemas.openxmlformats.org/package/2006/relationships"';
  const files: Record<string, string> = {
    "[Content_Types].xml": `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${contentTypePrefix}document.main+xml"/>${parts
      .map(
        ({ name, type }) =>
          `<Override PartName="/word/${name}.xml" ContentType="${contentTypePrefix}${type}+xml"/>`,
      )
      .join("")}</Types>`,
    "_rels/.rels": `<Relationships ${packageRelationships}><Relationship Id="document" Type="${officeRelationships}/officeDocument" Target="word/document.xml"/></Relationships>`,
    "word/_rels/document.xml.rels": `<Relationships ${packageRelationships}>${parts
      .map(
        ({ name, type }) =>
          `<Relationship Id="${name}" Type="${officeRelationships}/${type}" Target="${name}.xml"/>`,
      )
      .join("")}</Relationships>`,
    "word/document.xml": document,
  };
  for (const { name, xml } of parts) files[`word/${name}.xml`] = xml;

  return createStoredZip(
    Object.entries(files).map(([name, xml]) => ({
      name,
      data: encoder.encode(xmlStart + xml),
    })),
  );
}

/** True when the Word file leaves out some of the headers or footers. */
export function hasMorePageTexts({ pageTexts }: WordPerfectDocument) {
  return (["header", "footer"] as const).some(
    (kind) => pageTexts.filter((item) => item.kind === kind).length > 1,
  );
}
