import { applyRc4, toggleHeaderMask, typeCodes, viewOf } from "./jet";

/** Builds small Access files for the tests. Not used by the tool itself. */

type Bytes = Uint8Array<ArrayBuffer>;

export interface TestColumn {
  readonly name: string;
  readonly type: number;
  readonly calculated?: boolean;
  readonly scale?: number;
}

export interface TestTable {
  readonly name: string;
  readonly columns: readonly TestColumn[];
  /** Raw bytes per cell. Booleans live in the null mask. */
  readonly rows: readonly (readonly (Uint8Array | boolean | null)[])[];
  readonly hidden?: boolean;
  readonly properties?: Uint8Array;
}

export interface TestDatabase {
  readonly version?: number;
  readonly codepage?: number;
  readonly tables: readonly TestTable[];
  readonly linked?: readonly string[];
}

const fixedSizes: Readonly<Record<number, number>> = {
  [typeCodes.boolean]: 0,
  [typeCodes.byte]: 1,
  [typeCodes.integer]: 2,
  [typeCodes.long]: 4,
  [typeCodes.currency]: 8,
  [typeCodes.single]: 4,
  [typeCodes.double]: 8,
  [typeCodes.date]: 8,
  [typeCodes.guid]: 16,
  [typeCodes.numeric]: 17,
  [typeCodes.complex]: 4,
  [typeCodes.bigint]: 8,
};

export function joinBytes(...parts: readonly (Uint8Array | number[])[]): Bytes {
  return Uint8Array.from(parts.flatMap((part) => [...part]));
}

function numberBytes(length: number, write: (view: DataView) => void): Bytes {
  const bytes = new Uint8Array(length);
  write(viewOf(bytes));
  return bytes;
}

export const cell = {
  long: (value: number) => numberBytes(4, (v) => v.setInt32(0, value, true)),
  integer: (value: number) => numberBytes(2, (v) => v.setInt16(0, value, true)),
  double: (value: number) =>
    numberBytes(8, (v) => v.setFloat64(0, value, true)),
  single: (value: number) =>
    numberBytes(4, (v) => v.setFloat32(0, value, true)),
  big: (value: number) =>
    numberBytes(8, (v) => v.setBigInt64(0, BigInt(value), true)),
  text: (value: string) =>
    numberBytes(value.length * 2, (v) =>
      [...value.split("")].forEach((character, index) =>
        v.setUint16(index * 2, character.charCodeAt(0), true),
      ),
    ),
  /** A long value stored inside the row. */
  inline: (data: Uint8Array) =>
    joinBytes(
      [data.length & 0xff, data.length >> 8, 0, 0x80, 0, 0, 0, 0, 0, 0, 0, 0],
      data,
    ),
  /** The wrapper around the result of a calculated field. */
  calculated: (data: Uint8Array) =>
    joinBytes(new Uint8Array(16), cell.long(data.length), data, [0, 0, 0]),
};

function isFixed(column: TestColumn) {
  return !column.calculated && fixedSizes[column.type] !== undefined;
}

function buildRow(
  columns: readonly TestColumn[],
  row: TestTable["rows"][number],
  old: boolean,
): Bytes {
  const countSize = old ? 1 : 2;
  const fixed: number[] = [];
  const variable: number[] = [];
  const starts: number[] = [];
  const nullMask = new Uint8Array(Math.ceil(columns.length / 8));
  columns.forEach((column, index) => {
    const value = row[index];
    if (value !== null && value !== false)
      nullMask[index >> 3] |= 1 << (index & 7);
    if (isFixed(column)) {
      const size = fixedSizes[column.type];
      fixed.push(
        ...(value instanceof Uint8Array ? value : new Uint8Array(size)),
      );
    }
  });
  const variableStart = countSize + fixed.length;
  columns.forEach((column, index) => {
    if (isFixed(column)) return;
    const value = row[index];
    starts.push(variableStart + variable.length);
    if (value instanceof Uint8Array) variable.push(...value);
  });
  const pack = (value: number) => (old ? [value] : [value & 0xff, value >> 8]);
  const hasVariable = starts.length > 0;
  return joinBytes(
    pack(columns.length),
    fixed,
    variable,
    hasVariable
      ? [variableStart + variable.length, ...starts.toReversed()].flatMap(pack)
      : [],
    hasVariable ? pack(starts.length) : [],
    nullMask,
  );
}

export function buildDatabase({
  version = 1,
  codepage = 1252,
  tables,
  linked = [],
}: TestDatabase): Bytes {
  const old = version === 0;
  const pageSize = old ? 2048 : 4096;
  const pages: Bytes[] = [0, 1, 2].map(() => new Uint8Array(pageSize));

  const addPage = () => pages.push(new Uint8Array(pageSize)) - 1;
  const encodeName = (name: string) =>
    old ? Uint8Array.from(name, (c) => c.charCodeAt(0)) : cell.text(name);

  const addDataPage = (owner: number, rows: readonly Uint8Array[]) => {
    const page = addPage();
    const view = viewOf(pages[page]);
    pages[page][0] = 1;
    view.setUint32(4, owner, true);
    const countOffset = old ? 8 : 12;
    view.setUint16(countOffset, rows.length, true);
    let end = pageSize;
    rows.forEach((row, index) => {
      end -= row.length;
      pages[page].set(row, end);
      view.setUint16(countOffset + 2 + index * 2, end, true);
    });
    return page;
  };

  const writeTable = (page: number, table: TestTable) => {
    const rows = table.rows.map((row) => buildRow(table.columns, row, old));
    const dataPages: number[] = [];
    for (let first = 0; first < rows.length;) {
      let count = 0;
      let used = 20;
      while (
        first + count < rows.length &&
        used + rows[first + count].length + 2 < pageSize
      ) {
        used += rows[first + count].length + 2;
        count += 1;
      }
      dataPages.push(addDataPage(page, rows.slice(first, first + count)));
      first += count;
    }
    const map = new Uint8Array(5 + Math.max(64, Math.ceil(pages.length / 8)));
    for (const index of dataPages) map[5 + (index >> 3)] |= 1 << (index & 7);
    const mapPage = addDataPage(0, [map]);

    const definition = pages[page];
    const view = viewOf(definition);
    definition[0] = 2;
    view.setUint32(old ? 12 : 16, rows.length, true);
    const variableCount = table.columns.filter((c) => !isFixed(c)).length;
    view.setUint16(old ? 23 : 43, variableCount, true);
    view.setUint16(old ? 25 : 45, table.columns.length, true);
    view.setUint32(old ? 35 : 55, mapPage << 8, true);
    let offset = old ? 43 : 63;
    let fixedOffset = 0;
    let variableIndex = 0;
    table.columns.forEach((column, index) => {
      const fixed = isFixed(column);
      const size = fixed ? fixedSizes[column.type] : 510;
      definition[offset] = column.type;
      definition[offset + (old ? 1 : 5)] = index;
      definition[offset + (old ? 3 : 7)] = fixed ? 0 : variableIndex++;
      if (!old) {
        if (column.type === typeCodes.complex) definition[offset + 9] = 1;
        else definition[offset + 12] = column.scale ?? 0;
        definition[offset + 16] = column.calculated ? 0xc0 : 0;
      }
      definition[offset + (old ? 13 : 15)] = fixed ? 3 : 2;
      view.setUint16(offset + (old ? 14 : 21), fixed ? fixedOffset : 0, true);
      view.setUint16(offset + (old ? 16 : 23), size, true);
      if (fixed) fixedOffset += size;
      offset += old ? 18 : 25;
    });
    for (const { name } of table.columns) {
      const bytes = encodeName(name);
      if (old) definition[offset] = bytes.length;
      else view.setUint16(offset, bytes.length, true);
      offset += old ? 1 : 2;
      definition.set(bytes, offset);
      offset += bytes.length;
    }
  };

  const catalog: TestTable["rows"][number][] = tables.map((table) => {
    const page = addPage();
    writeTable(page, table);
    return [
      cell.long(page),
      encodeName(table.name),
      cell.integer(1),
      cell.long(table.hidden ? 2 : 0),
      table.properties ? cell.inline(table.properties) : null,
    ];
  });
  // The catalogue lists itself too.
  catalog.push([
    cell.long(2),
    encodeName("MSysObjects"),
    cell.integer(1),
    cell.long(2),
    null,
  ]);
  for (const name of linked) {
    catalog.push([
      cell.long(0),
      encodeName(name),
      cell.integer(6),
      cell.long(0),
      null,
    ]);
  }
  writeTable(2, {
    name: "MSysObjects",
    columns: [
      { name: "Id", type: typeCodes.long },
      { name: "Name", type: typeCodes.text },
      { name: "Type", type: typeCodes.integer },
      { name: "Flags", type: typeCodes.long },
      { name: "LvProp", type: typeCodes.ole },
    ],
    rows: catalog,
  });

  const header = pages[0];
  header[1] = 1;
  const engine = version >= 2 ? "Standard ACE DB" : "Standard Jet DB";
  header.set(new TextEncoder().encode(engine), 4);
  header[0x14] = version;
  viewOf(header).setUint16(0x3c, codepage, true);
  toggleHeaderMask(header);
  return joinPages(pages);
}

function joinPages(pages: readonly Uint8Array[]): Bytes {
  const output = new Uint8Array(pages.length * pages[0].length);
  pages.forEach((page, index) => output.set(page, index * page.length));
  return output;
}

/** Encrypts every page after the first, as the older .mdb format does. */
export function encryptPages(
  database: Uint8Array,
  key: Uint8Array,
  encrypt: (page: Uint8Array, pageKey: Uint8Array) => Uint8Array,
): Bytes {
  const output = database.slice() as Bytes;
  const pageSize = output[0x14] === 0 ? 2048 : 4096;
  toggleHeaderMask(output);
  output.set(key, 0x3e);
  toggleHeaderMask(output);
  for (let index = 1; index * pageSize < output.length; index += 1) {
    const page = output.subarray(index * pageSize, (index + 1) * pageSize);
    const pageKey = cell.long(index).map((byte, i) => byte ^ key[i]);
    page.set(encrypt(page, pageKey));
  }
  return output;
}

export function encryptWithRc4(page: Uint8Array, pageKey: Uint8Array) {
  const output = page.slice();
  applyRc4(pageKey, output);
  return output;
}
