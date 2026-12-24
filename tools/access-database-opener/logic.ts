import type MDBReader from "mdb-reader/browser";
import type { Table } from "mdb-reader/browser";

import {
  createUniqueName,
  isRiskyFilename,
  sanitizeFilename,
  type ExtractedFile,
} from "@/lib/file-tools/attachments";

import { csvStart, formatCsvRow, type CsvSeparator } from "./csv";
import { decryptDatabase } from "./decrypt";
import { inflateZlib } from "./inflate";
import {
  AccessDatabaseError,
  getCodepage,
  identifyDatabase,
  prepareColumns,
  readResultTypes,
  typeCodes,
  viewOf,
  type RawColumn,
} from "./jet";
import { decodeRaw, decodeText, formatValue, type Cell } from "./values";

export { AccessDatabaseError } from "./jet";
export type { Cell } from "./values";

export const maxDatabaseBytes = 1024 * 1024 * 1024;

const typeLabels: Readonly<Record<number, string>> = {
  [typeCodes.boolean]: "Yes/No",
  [typeCodes.byte]: "Number",
  [typeCodes.integer]: "Number",
  [typeCodes.long]: "Number",
  [typeCodes.currency]: "Currency",
  [typeCodes.single]: "Number",
  [typeCodes.double]: "Number",
  [typeCodes.date]: "Date",
  [typeCodes.binary]: "Binary",
  [typeCodes.text]: "Text",
  [typeCodes.ole]: "OLE object",
  [typeCodes.memo]: "Long text",
  [typeCodes.guid]: "GUID",
  [typeCodes.numeric]: "Number",
  [typeCodes.complex]: "Several values",
  [typeCodes.bigint]: "Large number",
  [typeCodes.extendedDate]: "Date",
};

const numericTypes = new Set<number>([
  typeCodes.byte,
  typeCodes.integer,
  typeCodes.long,
  typeCodes.currency,
  typeCodes.single,
  typeCodes.double,
  typeCodes.numeric,
  typeCodes.bigint,
]);

interface Column extends RawColumn {
  /** Name inside mdb-reader, which can differ from the readable name. */
  readonly key: string;
  readonly name: string;
  readonly label: string;
  readonly numeric: boolean;
  /** Fields with several values: the texts for each reference number. */
  readonly values?: ReadonlyMap<number, string>;
}

interface AttachmentSource {
  readonly table: Table;
  readonly rowCount: number;
}

export interface AccessTable {
  readonly name: string;
  readonly rowCount: number;
  readonly columns: readonly Column[];
  readonly attachments: readonly AttachmentSource[];
  readonly attachmentCount: number;
  /** Set when the table is listed but its structure cannot be read. */
  readonly unreadable: boolean;
  readonly source?: Table;
}

export interface AccessDatabase {
  readonly format: string;
  readonly tables: readonly AccessTable[];
  readonly linkedTables: readonly string[];
  readonly codepage?: number;
}

const damaged =
  "This database is damaged or incomplete. Get a fresh copy if you can. If you have Access, make a copy and run Compact and Repair Database on it, then retry.";

interface CatalogEntry {
  readonly key: string;
  readonly page: number;
}

/** Page of every table, hidden ones included. */
function readCatalog(reader: MDBReader): CatalogEntry[] {
  return reader
    .getTable("MSysObjects")
    .getData<{ Id: number; Name: string; Type: number }>({
      columns: ["Id", "Name", "Type"],
      ignoreCorruptValues: true,
    })
    .filter((row) => (row.Type & 0x7f) === 1 && typeof row.Name === "string")
    .map((row) => ({ key: row.Name, page: row.Id & 0xffffff }));
}

function readCalculatedTypes(reader: MDBReader, page: number) {
  const row = reader
    .getTable("MSysObjects")
    .getData({ columns: ["Id", "LvProp"], ignoreCorruptValues: true })
    .find(({ Id }) => (Number(Id) & 0xffffff) === page);
  return row?.LvProp instanceof Uint8Array
    ? readResultTypes(row.LvProp)
    : undefined;
}

/** Reads the texts behind attachment and multi-value fields. */
function readSeveralValues(
  bytes: Uint8Array,
  reader: MDBReader,
  catalog: readonly CatalogEntry[],
  tablePage: number,
) {
  const fields = new Map<
    string,
    { values: Map<number, string>; attachments?: AttachmentSource }
  >();
  const definitions = reader.getTable("MSysComplexColumns").getData<{
    ColumnName: string;
    ConceptualTableID: number;
    FlatTableID: number;
  }>();
  for (const definition of definitions) {
    if (definition.ConceptualTableID !== tablePage) continue;
    const entry = catalog.find(({ page }) => page === definition.FlatTableID);
    if (!entry) continue;
    prepareColumns(bytes, entry.page, false);
    const table = reader.getTable(entry.key);
    const columns = table.getColumns();
    const hasFiles = columns.some(({ name }) => name === "FileData");
    const valueName = hasFiles ? "FileName" : "value";
    const valueColumn = columns.find(
      ({ name }) => name.toLowerCase() === valueName.toLowerCase(),
    );
    const reference = columns.find(
      ({ name, type, autoLong }) =>
        type === "long" &&
        !autoLong &&
        name !== valueColumn?.name &&
        !name.startsWith("File"),
    );
    if (!valueColumn || !reference) continue;
    const code =
      typeCodes[valueColumn.type as keyof typeof typeCodes] ?? typeCodes.text;
    const values = new Map<number, string>();
    for (const row of table.getData({
      columns: [valueColumn.name, reference.name],
    })) {
      const id = Number(row[reference.name]);
      const text = formatValue(row[valueColumn.name], code) ?? "";
      const previous = values.get(id);
      values.set(id, previous === undefined ? text : `${previous}; ${text}`);
    }
    fields.set(definition.ColumnName, {
      values,
      attachments: hasFiles ? { table, rowCount: table.rowCount } : undefined,
    });
  }
  return fields;
}

function openTable(
  bytes: Uint8Array,
  reader: MDBReader,
  catalog: readonly CatalogEntry[],
  key: string,
  codepage: number | undefined,
): AccessTable {
  const readable = (text: string) => restoreText(text, codepage);
  const name = readable(key);
  try {
    const page = catalog.find((entry) => entry.key === key)?.page ?? 0;
    const raw = prepareColumns(
      bytes,
      page,
      codepage !== undefined && codepage !== 1252,
    );
    const keys = reader.getTable(key).getColumnNames();
    const resultTypes = raw.some(({ calculated }) => calculated)
      ? readCalculatedTypes(reader, page)
      : undefined;
    raw.forEach(({ calculated, typeOffset }, index) => {
      // Long text is stored elsewhere, so mdb-reader must follow the link.
      if (calculated && resultTypes?.get(keys[index]) === typeCodes.memo) {
        bytes[typeOffset] = typeCodes.ole;
      }
    });
    const source = reader.getTable(key);
    const several = raw.some(({ type }) => type === typeCodes.complex)
      ? readSeveralValues(bytes, reader, catalog, page)
      : undefined;
    const columns = raw.map((column, index): Column => {
      const type =
        (column.calculated && resultTypes?.get(keys[index])) || column.type;
      const attachments = several?.get(keys[index])?.attachments;
      return {
        ...column,
        type,
        key: keys[index],
        name: readable(keys[index]),
        label: attachments
          ? "Attachments"
          : (typeLabels[type] ?? "Unknown type"),
        numeric: numericTypes.has(type),
        values: several?.get(keys[index])?.values,
      };
    });
    const attachments = [...(several?.values() ?? [])].flatMap(
      (field) => field.attachments ?? [],
    );
    return {
      name,
      rowCount: source.rowCount,
      // Access keeps the history of long text in a hidden field of its own.
      columns: columns.filter(
        ({ type, name: columnName }) =>
          type !== typeCodes.complex ||
          !columnName.startsWith("VersionHistory_"),
      ),
      attachments,
      attachmentCount: attachments.reduce(
        (total, { rowCount }) => total + rowCount,
        0,
      ),
      unreadable: false,
      source,
    };
  } catch {
    return {
      name,
      rowCount: 0,
      columns: [],
      attachments: [],
      attachmentCount: 0,
      unreadable: true,
    };
  }
}

/** mdb-reader decodes names in Access 97 files as Western European text. */
function restoreText(text: string, codepage: number | undefined) {
  if (codepage === undefined || codepage === 1252) return text;
  return decodeText(encodeWindows1252(text), codepage);
}

function encodeWindows1252(text: string) {
  const decoder = new TextDecoder("windows-1252");
  const special = new Map<string, number>();
  for (let byte = 0x80; byte < 0xa0; byte += 1) {
    special.set(decoder.decode(Uint8Array.of(byte)), byte);
  }
  return Uint8Array.from(text, (character) => {
    const code = character.charCodeAt(0);
    return special.get(character) ?? (code < 256 ? code : 0x3f);
  });
}

/** Opens a database. The bytes are changed on the way, so pass your own copy. */
export async function openDatabase(
  bytes: Uint8Array<ArrayBuffer>,
  password?: string,
  onProgress?: (percent: number) => void,
): Promise<AccessDatabase> {
  const format = identifyDatabase(bytes);
  await decryptDatabase(bytes, password, onProgress);
  try {
    const codepage = getCodepage(bytes);
    const [{ default: Reader }, { Buffer }] = await Promise.all([
      import("mdb-reader/browser"),
      import("buffer"),
    ]);
    const reader = new Reader(
      Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    );
    const catalog = readCatalog(reader);
    return {
      format,
      codepage,
      tables: reader
        .getTableNames()
        .map((key) => openTable(bytes, reader, catalog, key, codepage))
        .sort((a, b) => a.name.localeCompare(b.name)),
      linkedTables: reader
        .getTableNames({
          normalTables: false,
          systemTables: false,
          linkedTables: true,
        })
        .map((name) => restoreText(name, codepage)),
    };
  } catch {
    throw new AccessDatabaseError(damaged);
  }
}

export type TableProblem = "values" | "rows";

export interface RowBatch {
  readonly rows: readonly (readonly Cell[])[];
  /** "values": some cells are blank or zero. "rows": the rest is missing. */
  readonly problem?: TableProblem;
}

function readStrictly(
  database: AccessDatabase,
  table: AccessTable,
  offset: number,
  limit: number,
  ignoreCorruptValues: boolean,
) {
  const rows = table.source!.getData({
    columns: table.columns.map(({ key }) => key),
    rowOffset: offset,
    rowLimit: limit,
    ignoreCorruptValues,
  });
  return rows.map((row) =>
    table.columns.map((column): Cell => {
      const value = row[column.key];
      if (!column.raw) return formatValue(value, column.type);
      if (!(value instanceof Uint8Array)) return null;
      if (column.type === typeCodes.complex) {
        if (value.length < 4) return null;
        return column.values?.get(viewOf(value).getInt32(0, true)) ?? null;
      }
      return decodeRaw(value, column, database.codepage);
    }),
  );
}

/** Reads part of a table. A damaged table gives the rows before the damage. */
export function readRows(
  database: AccessDatabase,
  table: AccessTable,
  offset: number,
  limit: number,
): RowBatch {
  if (!table.source) return { rows: [], problem: "rows" };
  try {
    return { rows: readStrictly(database, table, offset, limit, false) };
  } catch {
    // Something in this batch is damaged. Find out how much still works.
  }
  let readable: Cell[][] = [];
  let low = 0;
  let high = limit;
  for (let size = limit; low < high; size = Math.ceil((low + high) / 2)) {
    try {
      readable = readStrictly(database, table, offset, size, true);
      if (size === limit) return { rows: readable, problem: "values" };
      low = size;
    } catch {
      high = size - 1;
    }
  }
  return { rows: readable, problem: "rows" };
}

export function pause() {
  return new Promise<void>((resolve) => setTimeout(resolve));
}

/** All rows in batches, with a pause in between so the page keeps working. */
export async function* iterateRows(
  database: AccessDatabase,
  table: AccessTable,
): AsyncGenerator<RowBatch & { offset: number }> {
  // Finding a later batch means passing all earlier pages again, so large
  // tables get larger batches.
  const size = Math.min(
    20_000,
    Math.max(2_000, Math.ceil(table.rowCount / 100)),
  );
  for (let offset = 0; ; offset += size) {
    const batch = readRows(database, table, offset, size);
    yield { ...batch, offset };
    if (batch.rows.length < size || batch.problem === "rows") return;
    await pause();
  }
}

const maxMatches = 500;

/** Finds rows with the text in any column, without regard to case. */
export async function searchRows(
  database: AccessDatabase,
  table: AccessTable,
  query: string,
  onProgress?: (percent: number) => void,
) {
  const needle = query.toLowerCase();
  const rows: (readonly Cell[])[] = [];
  let problem: TableProblem | undefined;
  for await (const batch of iterateRows(database, table)) {
    problem = batch.problem ?? problem;
    for (const row of batch.rows) {
      if (!row.some((cell) => cell?.toLowerCase().includes(needle))) continue;
      if (rows.length === maxMatches) return { rows, problem, limited: true };
      rows.push(row);
    }
    onProgress?.(
      ((batch.offset + batch.rows.length) / Math.max(1, table.rowCount)) * 100,
    );
  }
  return { rows, problem, limited: false };
}

export interface TableCsv {
  readonly parts: string[];
  readonly rowCount: number;
  readonly problem?: TableProblem;
}

export async function createTableCsv(
  database: AccessDatabase,
  table: AccessTable,
  separator: CsvSeparator,
  onProgress?: (percent: number) => void,
): Promise<TableCsv> {
  const numeric = table.columns.map((column) => column.numeric);
  const parts = [
    csvStart +
      formatCsvRow(
        table.columns.map(({ name }) => name),
        separator,
      ),
  ];
  let rowCount = 0;
  let problem: TableProblem | undefined;
  for await (const batch of iterateRows(database, table)) {
    parts.push(
      batch.rows.map((row) => formatCsvRow(row, separator, numeric)).join(""),
    );
    rowCount += batch.rows.length;
    problem = batch.problem ?? problem;
    onProgress?.((rowCount / Math.max(1, table.rowCount)) * 100);
  }
  return { parts, rowCount, problem };
}

/** Table names may hold slashes, which file names cannot. */
export function createCsvName(tableName: string, used = new Set<string>()) {
  const safe = sanitizeFilename(tableName.replace(/[\\/]/g, "_")) || "table";
  return createUniqueName(`${safe}.csv`, used);
}

const maxAttachmentBytes = 500 * 1024 * 1024;

/** Attachments sit behind a small header and are usually compressed. */
async function unpackAttachment(data: Uint8Array, maxLength: number) {
  const view = viewOf(data);
  const isCompressed = view.getUint32(0, true) === 1;
  const content = isCompressed
    ? await inflateZlib(data.slice(8), maxLength)
    : data.slice(8);
  const start = viewOf(content).getUint32(0, true);
  if (start < 4 || start > content.length) throw new RangeError();
  return content.slice(start, view.getUint32(4, true));
}

/** Takes the attached files out of a table. Damaged ones are left out. */
export async function extractAttachments(
  table: AccessTable,
  onProgress?: (percent: number) => void,
): Promise<{ files: ExtractedFile[]; failed: number }> {
  const files: ExtractedFile[] = [];
  const used = new Set<string>();
  let total = 0;
  let failed = 0;
  for (const { table: source, rowCount } of table.attachments) {
    for (let offset = 0; offset < rowCount; offset += 1) {
      const [row] = source.getData({
        columns: ["FileName", "FileData"],
        rowOffset: offset,
        rowLimit: 1,
        ignoreCorruptValues: true,
      });
      if (!row) break;
      try {
        const data = await unpackAttachment(
          row.FileData as Uint8Array,
          maxAttachmentBytes - total,
        );
        total += data.length;
        const name = sanitizeFilename(String(row.FileName ?? "")) || "file";
        files.push({
          name: createUniqueName(name, used),
          data,
          mimeType: "application/octet-stream",
          risky: isRiskyFilename(name),
        });
      } catch {
        failed += 1;
      }
      onProgress?.(
        ((files.length + failed) / Math.max(1, table.attachmentCount)) * 100,
      );
      await pause();
    }
  }
  return { files, failed };
}
