/** Page layout of Access files, and the repairs mdb-reader needs to read them. */

export class AccessDatabaseError extends Error {
  constructor(
    message: string,
    readonly code: "file" | "password-needed" | "password-wrong" = "file",
  ) {
    super(message);
  }
}

const headerMaskStart = 0x18;
const headerMaskKey = Uint8Array.of(0xc7, 0xda, 0x39, 0x6b);
export const encodingKeyOffset = 0x3e;
export const encryptionInfoOffset = 0x299;

export function viewOf(data: Uint8Array) {
  return new DataView(data.buffer, data.byteOffset, data.byteLength);
}

/** RC4, which browsers do not offer. Access uses it for its older encryption. */
export function applyRc4(key: Uint8Array, data: Uint8Array) {
  const state = Uint8Array.from({ length: 256 }, (_, index) => index);
  for (let i = 0, j = 0; i < 256; i += 1) {
    j = (j + state[i] + key[i % key.length]) & 0xff;
    [state[i], state[j]] = [state[j], state[i]];
  }
  for (let index = 0, i = 0, j = 0; index < data.length; index += 1) {
    i = (i + 1) & 0xff;
    const a = state[i];
    j = (j + a) & 0xff;
    const b = state[j];
    state[i] = b;
    state[j] = a;
    data[index] ^= state[(a + b) & 0xff];
  }
}

/** Every Access file hides part of its first page behind the same fixed key. */
export function toggleHeaderMask(bytes: Uint8Array) {
  const length = bytes[0x14] === 0 ? 126 : 128;
  applyRc4(
    headerMaskKey,
    bytes.subarray(headerMaskStart, headerMaskStart + length),
  );
}

export function getPageSize(bytes: Uint8Array) {
  return bytes[0x14] === 0 ? 2048 : 4096;
}

const formatNames = [
  "Access 97",
  "Access 2000 to 2003",
  "Access 2007",
  "Access 2010",
  "Access 2013",
  "Access 2016",
  "Access 2019 or later",
];

function startsWith(bytes: Uint8Array, text: string, offset = 0) {
  return [...text].every(
    (character, index) => bytes[offset + index] === character.charCodeAt(0),
  );
}

/** Names the Access version, or explains what the file is instead. */
export function identifyDatabase(bytes: Uint8Array): string {
  if (startsWith(bytes, "MSISAM", 4)) {
    throw new AccessDatabaseError(
      "This is a Microsoft Money file. It is built like an Access database but locked in a different way, so it needs Microsoft Money.",
    );
  }
  if (
    startsWith(bytes, "\0\u0001\0\0Standard ") ||
    startsWith(bytes, "\0\u0001\0\0Jet")
  ) {
    const name = formatNames[bytes[0x14]];
    if (name && bytes.length >= getPageSize(bytes) * 3) return name;
    throw new AccessDatabaseError(
      name
        ? "This database is not complete. Copy or download it again and retry."
        : "This Access version is not supported. In Access, save the database as an .accdb file for Access 2007 or later.",
    );
  }
  if (startsWith(bytes, "PK")) {
    throw new AccessDatabaseError(
      "This is a ZIP archive or a newer Office file, not an Access database. If it is a ZIP, unpack it first and choose the .mdb or .accdb file inside.",
    );
  }
  if (startsWith(bytes, "SQLite format 3")) {
    throw new AccessDatabaseError(
      "This is an SQLite database, not an Access database. A program such as DB Browser for SQLite opens it.",
    );
  }
  if (startsWith(bytes, "\u00d0\u00cf\u0011\u00e0")) {
    throw new AccessDatabaseError(
      "This is not an Access database. It is an older Office file, or an Access project (.adp), which only links to data on a server.",
    );
  }
  if (bytes.length <= 0x10000 && bytes.length % 64 === 0 && bytes.length > 0) {
    throw new AccessDatabaseError(
      "This is not an Access database. If the name ends in .laccdb or .ldb, it is only a lock file. Choose the .accdb or .mdb file with the same name.",
    );
  }
  throw new AccessDatabaseError(
    "This is not an Access database, or its start is damaged. Choose a file that ends in .mdb or .accdb.",
  );
}

/** Access 97 stores text in the code page of the country version. */
export function getCodepage(bytes: Uint8Array): number | undefined {
  if (bytes[0x14] !== 0) return undefined;
  const header = bytes.slice(0, 0x100);
  toggleHeaderMask(header);
  return viewOf(header).getUint16(0x3c, true) || 1252;
}

export const typeCodes = {
  boolean: 1,
  byte: 2,
  integer: 3,
  long: 4,
  currency: 5,
  single: 6,
  double: 7,
  date: 8,
  binary: 9,
  text: 10,
  ole: 11,
  memo: 12,
  guid: 15,
  numeric: 16,
  complex: 18,
  bigint: 19,
  extendedDate: 20,
} as const;

const knownTypes = new Set<number>(Object.values(typeCodes));

export interface RawColumn {
  /** Type code as stored in the file. */
  readonly type: number;
  readonly calculated: boolean;
  /** True when the reader now returns the bytes for us to decode. */
  readonly raw: boolean;
  readonly order: number;
  /** Where the type code sits in the file. */
  readonly typeOffset: number;
}

/**
 * Lists the columns of a table in display order. mdb-reader misreads calculated
 * fields, cannot open tables with multi-value fields or rare types, and expects
 * Western text in Access 97. Marking those columns as binary in our copy of the
 * file makes it return their bytes, which values.ts decodes.
 */
export function prepareColumns(
  bytes: Uint8Array,
  page: number,
  rawText: boolean,
): RawColumn[] {
  const old = bytes[0x14] === 0;
  const pageSize = getPageSize(bytes);
  const view = viewOf(bytes);

  // A long definition continues on further pages, each with 8 bytes of header.
  const pages: number[] = [];
  for (let next = page; next > 0 && !pages.includes(next);) {
    if ((next + 1) * pageSize > bytes.length || bytes[next * pageSize] !== 2) {
      throw new RangeError("The table definition is damaged.");
    }
    pages.push(next);
    next = view.getUint32(next * pageSize + 4, true);
  }
  const locate = (offset: number) => {
    if (offset < pageSize) return page * pageSize + offset;
    const rest = offset - pageSize;
    const part = pages[1 + Math.floor(rest / (pageSize - 8))];
    if (part === undefined) {
      throw new RangeError("The table definition is damaged.");
    }
    return part * pageSize + 8 + (rest % (pageSize - 8));
  };

  const count = view.getUint16(locate(old ? 25 : 45), true);
  const indexCount = view.getUint32(locate(old ? 31 : 51), true);
  const start = (old ? 43 : 63) + indexCount * (old ? 8 : 12);
  const columns: RawColumn[] = [];
  for (let index = 0; index < count; index += 1) {
    const entry = start + index * (old ? 18 : 25);
    const type = bytes[locate(entry)];
    const calculated = !old && (bytes[locate(entry + 16)] & 0xc0) !== 0;
    const isLong = type === typeCodes.memo || type === typeCodes.ole;
    const raw =
      calculated ||
      type === typeCodes.complex ||
      !knownTypes.has(type) ||
      (rawText && (type === typeCodes.text || type === typeCodes.memo));
    if (raw) {
      bytes[locate(entry)] = isLong ? typeCodes.ole : typeCodes.binary;
    }
    columns.push({
      type,
      calculated,
      raw,
      order: bytes[locate(entry + (old ? 1 : 5))],
      typeOffset: locate(entry),
    });
  }
  return columns.sort((a, b) => a.order - b.order);
}

/**
 * Reads the result type of calculated columns from a table's property list. The
 * column definition itself often names a different type than the stored values.
 */
export function readResultTypes(properties: Uint8Array): Map<string, number> {
  const types = new Map<string, number>();
  const view = viewOf(properties);
  const decoder = new TextDecoder("utf-16le");
  let names: string[] = [];
  for (let start = 4; start + 6 <= properties.length;) {
    const length = view.getUint32(start, true);
    const kind = view.getUint16(start + 4, true);
    const end = Math.min(start + length, properties.length);
    if (length < 6) break;
    let offset = start + 6;
    const readName = () => {
      const size = view.getUint16(offset, true);
      offset += 2 + size;
      return decoder.decode(properties.subarray(offset - size, offset));
    };
    if (kind === 0x80) {
      names = [];
      while (offset + 2 <= end) names.push(readName());
    } else if (offset + 4 <= end) {
      const valuesStart = offset + view.getUint32(offset, true);
      offset += 4;
      const column = valuesStart - offset > 2 ? readName() : "";
      for (offset = valuesStart; offset + 9 <= end;) {
        const size = view.getUint16(offset, true);
        if (size < 8) break;
        if (names[view.getUint16(offset + 4, true)] === "ResultType") {
          types.set(column, properties[offset + 8]);
        }
        offset += size;
      }
    }
    start = end;
  }
  return types;
}
