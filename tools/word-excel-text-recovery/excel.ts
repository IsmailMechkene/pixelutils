import {
  decodeXml,
  isPartLost,
  readRelations,
  runInSlices,
  type OfficePackage,
} from "./package";
import { formatExcelDate, readDateStyles } from "./number-format";
import { count, type RecoveredSheet, type Recovery } from "./result";
import { getXmlAttribute, scanXml } from "./xml";

const previewRows = 30;
const previewColumns = 30;
const maxColumns = 16_384;
const maxRows = 1_048_576;
const maxCsvCharacters = 300_000_000;

/** Stands in for text that was in a lost part of the file. */
export const lostText = "[lost text]";

/** Excel writes characters that XML forbids, or that look alike, as codes. */
function decodeExcelText(value: string) {
  return value.replace(/_x([0-9A-F]{4})_/gi, (_, hex: string) => {
    const code = parseInt(hex, 16);
    return code === 13 ? "" : String.fromCharCode(code);
  });
}

/** Reads the shared list of texts. Cells refer to it by position. */
export function* readSharedStrings(
  xml: string,
): Generator<undefined, string[]> {
  const strings: string[] = [];
  let text: string | undefined;
  let inText = false;
  let inPhonetic = false;
  let tokens = 0;
  for (const token of scanXml(xml)) {
    tokens += 1;
    if (tokens % 5000 === 0) yield;
    // After a gap every later position would be wrong.
    if (token.kind === "broken") break;
    if (token.kind === "text") {
      if (inText && !inPhonetic && text !== undefined) text += token.text;
    } else if (token.name === "si") {
      if (token.kind === "open") text = "";
      if (token.kind === "close" || token.empty) {
        strings.push(decodeExcelText(text ?? ""));
        text = undefined;
      }
    } else if (token.name === "t") {
      inText = token.kind === "open" && !token.empty;
    } else if (token.name === "rPh") {
      inPhonetic = token.kind === "open" && !token.empty;
    }
  }
  if (text) strings.push(decodeExcelText(text));
  return strings;
}

function readColumn(reference: string | undefined) {
  let column = 0;
  for (const letter of /^[A-Z]{1,3}/.exec(reference ?? "")?.[0] ?? "") {
    column = column * 26 + letter.charCodeAt(0) - 64;
  }
  return column > 0 && column <= maxColumns ? column - 1 : undefined;
}

const quoteCsv = (value: string) =>
  /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

export interface SheetOptions {
  /** Missing when the list of texts is gone. */
  readonly strings?: readonly string[];
  readonly dateStyles: ReturnType<typeof readDateStyles>;
  readonly startsIn1904: boolean;
}

export interface ReadSheet {
  readonly preview: readonly (readonly string[])[];
  readonly csv: readonly string[];
  readonly rowCount: number;
  readonly cells: number;
  /** Cells whose text was in a lost part of the file. */
  readonly lostTexts: number;
  readonly damaged: boolean;
}

export function* readSheet(
  xml: string,
  { strings, dateStyles, startsIn1904 }: SheetOptions,
): Generator<undefined, ReadSheet> {
  const csv: string[] = [];
  const preview: string[][] = [];
  let characters = 0;
  let rowIndex = -1;
  let writtenRows = 0;
  let row: string[] | undefined;
  let nextColumn = 0;
  let cells = 0;
  let lostTexts = 0;
  let damaged = false;
  let finished = false;
  let cell:
    | {
        column: number;
        type: string;
        style: number;
        value: string;
        formula: string;
      }
    | undefined;
  let target: "value" | "formula" | undefined;
  let inPhonetic = false;

  const formatCell = ({
    type,
    style,
    value,
    formula,
  }: NonNullable<typeof cell>) => {
    // Some programs save formulas without their results.
    if (value === "") return formula ? `=${formula}` : "";
    switch (type) {
      case "s": {
        const text = strings?.[Number(value)];
        if (text === undefined) lostTexts += 1;
        return text ?? lostText;
      }
      case "b":
        return value === "1" || value === "true" ? "TRUE" : "FALSE";
      case "str":
      case "inlineStr":
        return decodeExcelText(value);
      case "e":
      case "d":
        return value;
    }
    const number = Number(value);
    if (!Number.isFinite(number)) return value;
    const parts = dateStyles[style];
    // Excel shows 15 digits, and the file can hold rounding noise after them.
    return (
      (parts && formatExcelDate(number, parts, startsIn1904)) ??
      String(Number(number.toPrecision(15)))
    );
  };
  const closeCell = () => {
    if (!cell || !row) return;
    const text = formatCell(cell);
    if (text !== "") {
      while (row.length < cell.column) row.push("");
      row[cell.column] = text;
      cells += 1;
    }
    cell = undefined;
  };
  const closeRow = () => {
    if (!row) return;
    if (row.length > 0) {
      for (; writtenRows < rowIndex; writtenRows += 1) {
        csv.push("\r\n");
        if (preview.length < previewRows) preview.push([]);
      }
      const line = `${row.map(quoteCsv).join(",")}\r\n`;
      csv.push(line);
      characters += line.length;
      writtenRows += 1;
      if (preview.length < previewRows) {
        preview.push(row.slice(0, previewColumns));
      }
    }
    row = undefined;
  };

  let tokens = 0;
  for (const token of scanXml(xml)) {
    tokens += 1;
    if (tokens % 5000 === 0) yield;
    if (characters > maxCsvCharacters) {
      damaged = true;
      break;
    }
    if (token.kind === "broken") {
      // Numbers after a damaged place look fine and can still be wrong.
      damaged = true;
      break;
    }
    if (token.kind === "text") {
      if (cell && target && !inPhonetic) cell[target] += token.text;
      continue;
    }
    const { name } = token;
    if (token.kind === "close") {
      if (name === "c") closeCell();
      else if (name === "row") closeRow();
      else if (name === "v" || name === "t" || name === "f") target = undefined;
      else if (name === "rPh") inPhonetic = false;
      else if (name === "sheetData") {
        finished = true;
        break;
      }
      continue;
    }
    const attribute = (key: string) => getXmlAttribute(token.attributes, key);
    if (name === "sheetData" && token.empty) {
      finished = true;
      break;
    }
    if (name === "row") {
      cell = undefined;
      closeRow();
      const stated = Number(attribute("r")) - 1;
      rowIndex =
        stated > rowIndex && stated < maxRows
          ? stated
          : Math.min(rowIndex + 1, maxRows);
      row = [];
      nextColumn = 0;
      if (token.empty) closeRow();
    } else if (name === "c" && row) {
      const column = readColumn(attribute("r")) ?? nextColumn;
      // Cells always go from left to right.
      if (column < nextColumn || column >= maxColumns) {
        cell = undefined;
        continue;
      }
      nextColumn = column + 1;
      if (token.empty) continue;
      cell = {
        column,
        type: attribute("t") ?? "n",
        style: Number(attribute("s")) || 0,
        value: "",
        formula: "",
      };
    } else if (name === "v" || name === "t") {
      target = token.empty ? undefined : "value";
    } else if (name === "f") {
      target = token.empty ? undefined : "formula";
    } else if (name === "rPh") {
      inPhonetic = !token.empty;
    }
  }
  // A last cell without its end may hold only half a number.
  closeRow();
  return {
    preview,
    csv,
    rowCount: writtenRows,
    cells,
    lostTexts,
    damaged: damaged || !finished,
  };
}

interface SheetSource {
  readonly name: string;
  readonly path: string;
}

const sheetPattern = /^xl\/worksheets\/[^/]+\.xml$/i;

export async function recoverExcel(source: OfficePackage): Promise<Recovery> {
  const lost: string[] = [];
  const readText = async (name: string) => {
    const part = await source.read(name);
    return part && { text: decodeXml(part.data), intact: part.intact };
  };

  const workbook = await readText("xl/workbook.xml");
  const relations = readRelations(
    (await readText("xl/_rels/workbook.xml.rels"))?.text ?? "",
    "xl/workbook.xml",
  );
  let startsIn1904 = false;
  const sheets: SheetSource[] = [];
  for (const token of scanXml(workbook?.text ?? "")) {
    if (token.kind !== "open") continue;
    const attribute = (key: string) => getXmlAttribute(token.attributes, key);
    if (token.name === "workbookPr") {
      startsIn1904 = /^(1|true)$/.test(attribute("date1904") ?? "");
    } else if (token.name === "sheet") {
      const path = relations.get(attribute("id") ?? "");
      // Without the list of relations, files are normally numbered in order.
      const guess = `xl/worksheets/sheet${sheets.length + 1}.xml`;
      if (path && !path.includes("/worksheets/")) continue;
      sheets.push({
        name: attribute("name") || `Sheet ${sheets.length + 1}`,
        path: path ?? guess,
      });
    }
  }
  const known = new Set(sheets.map(({ path }) => path));
  const unnamed = source.names
    .filter((name) => sheetPattern.test(name) && !known.has(name))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  if (unnamed.length > 0) {
    lost.push("Some sheet names. Those sheets are named after their files.");
  } else if (workbook && !workbook.intact) {
    lost.push("Part of the list of sheets. Some sheet names can be wrong.");
  }
  sheets.push(
    ...unnamed.map((path) => ({
      name: path.replace(/^.*\//, "").replace(/\.xml$/i, ""),
      path,
    })),
  );

  const stringsPart = await readText("xl/sharedStrings.xml");
  const strings =
    stringsPart && (await runInSlices(readSharedStrings(stringsPart.text)));
  const stylesPart = await readText("xl/styles.xml");
  const dateStyles = readDateStyles(stylesPart?.text ?? "");

  const recovered: RecoveredSheet[] = [];
  let rows = 0;
  let cells = 0;
  let lostTexts = 0;
  for (const { name, path } of sheets) {
    const part = await readText(path);
    if (!part) {
      lost.push(`The sheet "${name}". This part of the file is missing.`);
      continue;
    }
    const sheet = await runInSlices(
      readSheet(part.text, { strings, dateStyles, startsIn1904 }),
    );
    if (!part.intact || sheet.damaged) {
      lost.push(
        `Part of the sheet "${name}". It stops at the damaged place after row ${sheet.rowCount}, and what came after it is gone.`,
      );
    }
    if (sheet.cells === 0) continue;
    rows += sheet.rowCount;
    cells += sheet.cells;
    lostTexts += sheet.lostTexts;
    recovered.push({
      name,
      preview: sheet.preview,
      rowCount: sheet.rowCount,
      // The mark at the start makes Excel read accents correctly.
      csv: new Uint8Array(
        await new Blob(["\ufeff", ...sheet.csv]).arrayBuffer(),
      ),
    });
  }
  if (lostTexts > 0) {
    lost.push(
      strings
        ? `The text of ${count(lostTexts, "cell")}, marked with ${lostText}. Excel keeps most text in a separate list, and part of that list is damaged. Numbers and dates are not affected.`
        : `The text of ${count(lostTexts, "cell")}, marked with ${lostText}. Excel keeps most text in a separate list, and that list is missing from this file, so it cannot be recovered. Numbers and dates are not affected.`,
    );
  }
  if (lostTexts === 0 && stringsPart?.intact === false) {
    lost.push(
      "Part of the list that holds the text of all cells. Check the text, because some of it can be wrong.",
    );
  }
  if (cells > 0 && isPartLost(source, "xl/styles.xml", stylesPart)) {
    lost.push(
      "Some number formats. Dates can appear as day numbers such as 45292, which Excel turns back into dates when you format the column as a date.",
    );
  }
  return {
    blocks: [],
    sheets: recovered,
    found:
      cells > 0
        ? [
            `${count(recovered.length, "sheet")} with ${count(rows, "row")} and ${count(cells, "filled cell")}`,
          ]
        : [],
    lost,
  };
}
