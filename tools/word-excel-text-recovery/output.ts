import { createStoredZip } from "@/lib/file-tools/zip";

import type { Block, TableCell } from "./story";

type Row = readonly TableCell[];

const isBlank = (block: Block) =>
  block.kind === "paragraph" && !block.text.trim();

export function createText(blocks: readonly Block[]): string {
  const lines: string[] = [];
  for (const block of blocks) {
    if (block.kind === "table") {
      lines.push(
        "",
        ...block.rows.map((row) =>
          row.map(({ text }) => text.replace(/\s*\n\s*/g, " / ")).join("\t"),
        ),
        "",
      );
    } else if (isBlank(block)) {
      lines.push("");
    } else {
      const text = `${"  ".repeat(block.level ?? 0)}${
        block.marker ? `${block.marker} ` : ""
      }${block.text}`;
      lines.push(...(block.heading ? ["", text, ""] : [text]));
    }
  }
  return `${lines
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()}\n`;
}

/** Escapes text for XML and drops characters that XML does not allow. */
function escapeXml(value: string) {
  return value
    .replace(
      /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\ud800-\udfff]/gu,
      "",
    )
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function createRun(text: string) {
  const content = text
    .split(/(\t|\r\n|\n|\r)/)
    .map((piece) =>
      piece === ""
        ? ""
        : piece === "\t"
          ? "<w:tab/>"
          : /^[\r\n]/.test(piece)
            ? "<w:br/>"
            : `<w:t xml:space="preserve">${escapeXml(piece)}</w:t>`,
    )
    .join("");
  return content ? `<w:r>${content}</w:r>` : "";
}

const indent = 360;

function createParagraph(block: Extract<Block, { kind: "paragraph" }>) {
  const { text, heading, marker, level = 0 } = block;
  const properties = heading
    ? `<w:pStyle w:val="Heading${Math.min(6, heading)}"/>`
    : marker
      ? `<w:tabs><w:tab w:val="left" w:pos="${(level + 2) * indent}"/></w:tabs><w:ind w:left="${(level + 2) * indent}" w:hanging="${indent}"/>`
      : "";
  const label = marker ? `${marker}${heading ? " " : "\t"}` : "";
  return `<w:p>${properties ? `<w:pPr>${properties}</w:pPr>` : ""}${createRun(label + text)}</w:p>`;
}

const plainParagraph = (text: string) =>
  createParagraph({ kind: "paragraph", text });

// Word refuses tables with more columns than this.
const maxWordColumns = 63;
const pageWidth = 9026;

function createTable(rows: readonly Row[]) {
  const widthOf = (row: Row) =>
    row.reduce((total, { span }) => total + span, 0);
  const columns = rows.reduce((most, row) => Math.max(most, widthOf(row)), 0);
  if (columns === 0) return "";
  if (columns > maxWordColumns) {
    return rows
      .map((row) => plainParagraph(row.map(({ text }) => text).join("\t")))
      .join("");
  }
  const width = Math.floor(pageWidth / columns);
  const body = rows
    .map((row) => {
      const missing = columns - widthOf(row);
      const cells = missing > 0 ? [...row, { text: "", span: missing }] : row;
      return `<w:tr>${cells
        .map(
          ({ text, span }) =>
            `<w:tc><w:tcPr><w:tcW w:w="${width * span}" w:type="dxa"/>${
              span > 1 ? `<w:gridSpan w:val="${span}"/>` : ""
            }</w:tcPr>${text.split("\n").map(plainParagraph).join("")}</w:tc>`,
        )
        .join("")}</w:tr>`;
    })
    .join("");
  // The empty paragraph keeps two tables in a row apart, and Word needs one
  // after a table at the end.
  return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="${width * columns}" w:type="dxa"/></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${width}"/>`.repeat(columns)}</w:tblGrid>${body}</w:tbl><w:p/>`;
}

const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const wordNamespace =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const officeTypes =
  "application/vnd.openxmlformats-officedocument.wordprocessingml";
const relationTypes =
  "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

const contentTypes = `${declaration}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${officeTypes}.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${officeTypes}.styles+xml"/></Types>`;

const createRelations = (type: string, target: string) =>
  `${declaration}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${relationTypes}/${type}" Target="${target}"/></Relationships>`;

const headingStyles = [32, 28, 26, 24, 22, 22]
  .map(
    (size, index) =>
      `<w:style w:type="paragraph" w:styleId="Heading${index + 1}"><w:name w:val="heading ${index + 1}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${index}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`,
  )
  .join("");

const borders = ["top", "left", "bottom", "right", "insideH", "insideV"]
  .map(
    (side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`,
  )
  .join("");

const styles = `${declaration}<w:styles ${wordNamespace}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:eastAsia="Calibri" w:hAnsi="Calibri" w:cs="Arial"/><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>${headingStyles}<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:unhideWhenUsed/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style><w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:basedOn w:val="TableNormal"/><w:uiPriority w:val="39"/><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:tblPr><w:tblBorders>${borders}</w:tblBorders></w:tblPr></w:style></w:styles>`;

/** Builds a new, plain Word document. Nothing is copied from the old file. */
export function createDocx(blocks: readonly Block[]): Uint8Array<ArrayBuffer> {
  const body = blocks
    .map((block) =>
      block.kind === "table" ? createTable(block.rows) : createParagraph(block),
    )
    .join("");
  const document = `${declaration}<w:document ${wordNamespace}><w:body>${body || "<w:p/>"}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const encoder = new TextEncoder();
  return createStoredZip(
    (
      [
        ["[Content_Types].xml", contentTypes],
        ["_rels/.rels", createRelations("officeDocument", "word/document.xml")],
        ["word/document.xml", document],
        [
          "word/_rels/document.xml.rels",
          createRelations("styles", "styles.xml"),
        ],
        ["word/styles.xml", styles],
      ] as const
    ).map(([name, content]) => ({ name, data: encoder.encode(content) })),
  );
}
