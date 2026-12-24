import { createCipheriv, createHash } from "node:crypto";
import { deflateSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { formatCsvRow, neutralizeFormula } from "./csv";
import { typeCodes } from "./jet";
import {
  createCsvName,
  createTableCsv,
  extractAttachments,
  openDatabase,
  readRows,
  searchRows,
  type AccessDatabase,
} from "./logic";
import {
  buildDatabase,
  cell,
  encryptPages,
  encryptWithRc4,
  joinBytes,
  type TestTable,
} from "./test-database";
import { formatAccessDate, formatSingle } from "./values";

const encoder = new TextEncoder();

const customers: TestTable = {
  name: "Customers",
  columns: [
    { name: "ID", type: typeCodes.long },
    { name: "Name", type: typeCodes.text },
    { name: "Balance", type: typeCodes.currency },
    { name: "Active", type: typeCodes.boolean },
    { name: "Since", type: typeCodes.date },
    { name: "Notes", type: typeCodes.memo },
    { name: "Photo", type: typeCodes.ole },
    { name: "Key", type: typeCodes.guid },
  ],
  rows: [
    [
      cell.long(1),
      cell.text("Zoë, Łódź"),
      cell.big(-125_000),
      true,
      cell.double(45_000.5),
      cell.inline(cell.text('Said "hi"\nand left')),
      cell.inline(new Uint8Array(2048)),
      Uint8Array.from({ length: 16 }, (_, index) => index),
    ],
    [cell.long(-2), new Uint8Array(0), null, false, null, null, null, null],
  ],
};

function open(database: Uint8Array<ArrayBuffer>, password?: string) {
  return openDatabase(database, password);
}

async function toCsv(database: AccessDatabase, index = 0) {
  const { parts } = await createTableCsv(database, database.tables[index], ",");
  return parts.join("").replace("\ufeff", "").split("\r\n");
}

describe("reading tables", () => {
  it("lists tables and converts every common type", async () => {
    const database = await open(buildDatabase({ tables: [customers] }));
    expect(database.format).toBe("Access 2000 to 2003");
    expect(
      database.tables.map(({ name, rowCount }) => [name, rowCount]),
    ).toEqual([["Customers", 2]]);
    const { rows } = readRows(database, database.tables[0], 0, 10);
    expect(rows).toEqual([
      [
        "1",
        "Zoë, Łódź",
        "-12.50",
        "TRUE",
        "2023-03-15 12:00:00",
        'Said "hi"\nand left',
        "[Binary data, 2 KB]",
        "03020100-0504-0706-0809-0a0b0c0d0e0f",
      ],
      ["-2", "", null, "FALSE", null, null, null, null],
    ]);
  });

  it("writes CSV that keeps empty text and empty fields apart", async () => {
    const database = await open(
      buildDatabase({ version: 3, tables: [customers] }),
    );
    expect(await toCsv(database)).toEqual([
      "ID,Name,Balance,Active,Since,Notes,Photo,Key",
      '1,"Zoë, Łódź",-12.50,TRUE,2023-03-15 12:00:00,"Said ""hi""\nand left","[Binary data, 2 KB]",03020100-0504-0706-0809-0a0b0c0d0e0f',
      '-2,"",,FALSE,,,,',
      "",
    ]);
  });

  it("pages and searches through tables that fill many pages", async () => {
    const rows = Array.from({ length: 5000 }, (_, index) => [
      cell.long(index),
      cell.text(`Person ${index}`),
    ]);
    const database = await open(
      buildDatabase({
        tables: [
          { ...customers, columns: customers.columns.slice(0, 2), rows },
        ],
      }),
    );
    const [table] = database.tables;
    expect(readRows(database, table, 4990, 50).rows).toHaveLength(10);
    expect(readRows(database, table, 4990, 50).rows[0]).toEqual([
      "4990",
      "Person 4990",
    ]);
    const csv = await createTableCsv(database, table, ",");
    expect(csv.rowCount).toBe(5000);
    expect(await searchRows(database, table, "PERSON 499")).toMatchObject({
      limited: false,
      rows: { length: 11 },
    });
    expect(await searchRows(database, table, "person")).toMatchObject({
      limited: true,
      rows: { length: 500 },
    });
  });

  it("names linked tables, whose data is in another file", async () => {
    const database = await open(
      buildDatabase({ tables: [], linked: ["Orders"] }),
    );
    expect(database.tables).toEqual([]);
    expect(database.linkedTables).toEqual(["Orders"]);
  });

  it("uses the code page of Access 97 files", async () => {
    const encode = (text: string) =>
      Uint8Array.from(text, (character) => {
        const code = character.charCodeAt(0);
        return code > 0x400 ? code - 0x350 : code;
      });
    const asBytes = (text: string) => String.fromCharCode(...encode(text));
    const database = await open(
      buildDatabase({
        version: 0,
        codepage: 1251,
        tables: [
          {
            name: asBytes("Люди"),
            columns: [
              { name: asBytes("Имя"), type: typeCodes.text },
              { name: "Age", type: typeCodes.integer },
              { name: "Info", type: typeCodes.memo },
            ],
            rows: [
              [encode("Анна"), cell.integer(41), cell.inline(encode("Привет"))],
            ],
          },
        ],
      }),
    );
    expect(database.format).toBe("Access 97");
    expect(database.tables[0].name).toBe("Люди");
    expect(await toCsv(database)).toEqual([
      "Имя,Age,Info",
      "Анна,41,Привет",
      "",
    ]);
  });
});

describe("fields of newer versions", () => {
  function propertyList(column: string, type: number) {
    const name = cell.text("ResultType");
    const names = joinBytes(cell.integer(name.length), name);
    const target = cell.text(column);
    const targetBlock = joinBytes(
      cell.long(6 + target.length),
      cell.integer(target.length),
      target,
    );
    const value = joinBytes(cell.integer(9), [0, 2, 0, 0, 1, 0, type]);
    const block = (kind: number, ...parts: Uint8Array[]) => {
      const body = joinBytes(...parts);
      return joinBytes(cell.long(body.length + 6), cell.integer(kind), body);
    };
    return joinBytes(
      encoder.encode("MR2\0"),
      block(0x80, names),
      block(1, targetBlock, value),
    );
  }

  it("reads calculated fields with the type of their result", async () => {
    const database = await open(
      buildDatabase({
        version: 3,
        tables: [
          {
            name: "Pay",
            columns: [
              { name: "Full", type: typeCodes.text, calculated: true },
              { name: "Month", type: typeCodes.double, calculated: true },
              { name: "Exact", type: typeCodes.numeric, calculated: true },
            ],
            rows: [
              [
                cell.calculated(cell.text("Ada Lovelace")),
                cell.calculated(cell.big(833_333_333)),
                cell.calculated(
                  joinBytes(
                    [14, 0, 2, 0x80],
                    cell.long(0),
                    cell.long(12345),
                    cell.long(0),
                  ),
                ),
              ],
              [null, cell.calculated(new Uint8Array(0)), null],
            ],
            properties: propertyList("Month", typeCodes.currency),
          },
        ],
      }),
    );
    expect(readRows(database, database.tables[0], 0, 5).rows).toEqual([
      ["Ada Lovelace", "83333.3333", "-123.45"],
      [null, null, null],
    ]);
  });

  const page = (database: Uint8Array, name: string) => {
    // Table definitions follow the catalogue in the order they were added.
    const text = cell.text(name);
    for (let at = 0; at < database.length; at += 4096) {
      if (database[at] !== 2) continue;
      const part = Buffer.from(database.subarray(at, at + 4096));
      if (part.includes(Buffer.from(text))) return at / 4096;
    }
    throw new Error("Table not found");
  };

  function severalValues(secondColumn: TestTable["rows"]) {
    const build = (main: number, tags: number, files: number) =>
      buildDatabase({
        version: 3,
        tables: [
          {
            name: "Tasks",
            columns: [
              { name: "TaskMarker", type: typeCodes.text },
              { name: "Tags", type: typeCodes.complex },
              { name: "Files", type: typeCodes.complex },
            ],
            rows: [
              [cell.text("One"), cell.long(7), cell.long(9)],
              [cell.text("Two"), cell.long(8), cell.long(10)],
            ],
          },
          {
            name: "MSysComplexColumns",
            hidden: true,
            columns: [
              { name: "ColumnName", type: typeCodes.text },
              { name: "ConceptualTableID", type: typeCodes.long },
              { name: "FlatTableID", type: typeCodes.long },
            ],
            rows: [
              [cell.text("Tags"), cell.long(main), cell.long(tags)],
              [cell.text("Files"), cell.long(main), cell.long(files)],
            ],
          },
          {
            name: "f_Tags",
            hidden: true,
            columns: [
              { name: "value", type: typeCodes.text },
              { name: "Tasks_Tags", type: typeCodes.long },
            ],
            rows: [
              [cell.text("red"), cell.long(7)],
              [cell.text("blue"), cell.long(7)],
            ],
          },
          {
            name: "f_Files",
            hidden: true,
            columns: [
              { name: "FileData", type: typeCodes.ole },
              { name: "FileName", type: typeCodes.text },
              { name: "Tasks_Files", type: typeCodes.long },
            ],
            rows: secondColumn,
          },
        ],
      });
    const draft = build(0, 0, 0);
    return build(
      page(draft, "TaskMarker"),
      page(draft, "Tasks_Tags"),
      page(draft, "Tasks_Files"),
    );
  }

  it("joins multi-value fields and saves attachments", async () => {
    const content = joinBytes(cell.long(6), [0, 0], encoder.encode("hello"));
    const attachment = joinBytes(
      cell.long(1),
      cell.long(content.length),
      deflateSync(content),
    );
    const database = await open(
      severalValues([
        [cell.inline(attachment), cell.text("a.txt"), cell.long(10)],
        [cell.inline(attachment), cell.text("a.txt"), cell.long(10)],
        [cell.inline(cell.long(3)), cell.text("bad.txt"), cell.long(10)],
      ]),
    );
    const table = database.tables[0];
    expect(database.tables).toHaveLength(1);
    expect(table.attachmentCount).toBe(3);
    expect(readRows(database, table, 0, 5).rows).toEqual([
      ["One", "red; blue", null],
      ["Two", null, "a.txt; a.txt; bad.txt"],
    ]);
    const { files, failed } = await extractAttachments(table);
    expect(failed).toBe(1);
    expect(files.map(({ name }) => name)).toEqual(["a.txt", "a (2).txt"]);
    expect(new TextDecoder().decode(files[0].data)).toBe("hello");
  });
});

describe("passwords", () => {
  const key = Uint8Array.of(9, 8, 7, 6);

  it("opens old encrypted files without a password", async () => {
    const plain = buildDatabase({ tables: [customers] });
    const database = await open(encryptPages(plain, key, encryptWithRc4));
    expect((await toCsv(database))[2]).toBe('-2,"",,FALSE,,,,');
  });

  function encryptAgile(plain: Uint8Array, password: string) {
    const hash = (...parts: Uint8Array[]) =>
      createHash("sha512").update(Buffer.concat(parts)).digest();
    const encrypt = (secret: Uint8Array, iv: Uint8Array, data: Uint8Array) => {
      const cipher = createCipheriv("aes-256-cbc", secret, iv);
      cipher.setAutoPadding(false);
      return Buffer.concat([cipher.update(data), cipher.final()]);
    };
    const salt = new Uint8Array(16).fill(5);
    const dataSalt = new Uint8Array(16).fill(6);
    const secret = new Uint8Array(32).fill(7);
    const verifier = new Uint8Array(16).fill(8);
    let spun = hash(salt, cell.text(password));
    for (let index = 0; index < 3; index += 1)
      spun = hash(cell.long(index), spun);
    const wrap = (block: number[], data: Uint8Array) =>
      encrypt(
        hash(spun, Uint8Array.from(block)).subarray(0, 32),
        salt,
        data,
      ).toString("base64");
    const cipher =
      'saltSize="16" blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512"';
    const xml = `<encryption><keyData ${cipher} saltValue="${Buffer.from(dataSalt).toString("base64")}"/><keyEncryptors><keyEncryptor><p:encryptedKey spinCount="3" ${cipher} saltValue="${Buffer.from(salt).toString("base64")}" encryptedVerifierHashInput="${wrap([254, 167, 210, 118, 59, 75, 158, 121], verifier)}" encryptedVerifierHashValue="${wrap([215, 170, 15, 109, 48, 97, 52, 78], hash(verifier))}" encryptedKeyValue="${wrap([20, 110, 11, 231, 171, 172, 208, 214], secret)}"/></keyEncryptor></keyEncryptors></encryption>`;
    const output = encryptPages(plain, key, (data, pageKey) =>
      encrypt(secret, hash(dataSalt, pageKey).subarray(0, 16), data),
    );
    const info = joinBytes([4, 0, 4, 0, 0x40, 0, 0, 0], encoder.encode(xml));
    output.set(joinBytes(cell.integer(info.length), info), 0x299);
    return output;
  }

  it("asks for a password, checks it, and unlocks the file", async () => {
    const locked = encryptAgile(
      buildDatabase({ version: 3, tables: [customers] }),
      "Пароль1",
    );
    await expect(open(locked.slice())).rejects.toMatchObject({
      code: "password-needed",
    });
    await expect(open(locked.slice(), "wrong")).rejects.toMatchObject({
      code: "password-wrong",
    });
    const database = await open(locked.slice(), "Пароль1");
    expect((await toCsv(database))[2]).toBe('-2,"",,FALSE,,,,');
  });

  it("explains encryption it does not know", async () => {
    const locked = encryptPages(
      buildDatabase({ version: 3, tables: [customers] }),
      key,
      (data) => data,
    );
    locked.set([8, 0, 4, 0, 3, 0], 0x299);
    await expect(open(locked, "x")).rejects.toThrow("kind of encryption");
  });
});

describe("files that cannot be opened", () => {
  const start = (text: string, length = 5000) => {
    const bytes = new Uint8Array(length);
    bytes.set(Uint8Array.from(text, (character) => character.charCodeAt(0)));
    return bytes;
  };

  it.each([
    ["Microsoft Money", start("\0\u0001\0\0MSISAM Database")],
    ["ZIP archive", start("PK\u0003\u0004")],
    ["SQLite", start("SQLite format 3\0")],
    ["older Office file", start("\u00d0\u00cf\u0011\u00e0")],
    ["lock file", start("PC-01", 128)],
    ["not an Access database", start("hello")],
    ["not an Access database", new Uint8Array(0)],
    ["not complete", start("\0\u0001\0\0Standard Jet DB\0\u0001")],
    ["not supported", start("\0\u0001\0\0Standard ACE DB\0\u0009", 20_000)],
  ])("says what is wrong: %s", async (text, bytes) => {
    await expect(open(bytes)).rejects.toThrow(text);
  });

  it("reports a database whose catalogue is damaged", async () => {
    const bytes = buildDatabase({ tables: [customers] });
    bytes.fill(0xff, 2 * 4096, 3 * 4096);
    await expect(open(bytes)).rejects.toThrow("damaged or incomplete");
  });

  it("keeps other tables when the structure of one is damaged", async () => {
    const other = { ...customers, name: "Other" };
    const bytes = buildDatabase({ tables: [customers, other] });
    bytes[3 * 4096] = 9;
    const database = await open(bytes);
    expect(database.tables.map(({ unreadable }) => unreadable)).toEqual([
      true,
      false,
    ]);
    expect(readRows(database, database.tables[0], 0, 5)).toEqual({
      rows: [],
      problem: "rows",
    });
  });

  it("gives the rows before a damaged page", async () => {
    const rows = Array.from({ length: 600 }, (_, index) => [
      cell.long(index),
      cell.text("x".repeat(20)),
    ]);
    const bytes = buildDatabase({
      tables: [{ ...customers, columns: customers.columns.slice(0, 2), rows }],
    });
    bytes[6 * 4096] = 9;
    const database = await open(bytes);
    const csv = await createTableCsv(database, database.tables[0], ",");
    expect(csv.problem).toBe("rows");
    expect(csv.rowCount).toBeGreaterThan(50);
    expect(csv.rowCount).toBeLessThan(600);
  });
});

describe("values", () => {
  it("formats dates the way Access counts them", () => {
    expect(formatAccessDate(0.75)).toBe("18:00:00");
    expect(formatAccessDate(1)).toBe("1899-12-31");
    expect(formatAccessDate(-1.25)).toBe("1899-12-29 06:00:00");
    expect(formatAccessDate(2.999999999)).toBe("1900-01-02");
    expect(formatAccessDate(Number.NaN)).toBeNull();
  });

  it("shortens single precision numbers", () => {
    expect(formatSingle(Math.fround(0.1))).toBe("0.1");
    expect(formatSingle(Math.fround(2583.2092))).toBe("2583.2092");
  });
});

describe("CSV", () => {
  it("stops formulas but leaves ordinary text alone", () => {
    for (const text of [
      "=1+1",
      "\t=1",
      '+HYPERLINK("http://example.com")',
      "-2+3+cmd|' /C calc'!A0",
      "@SUM(A1)",
    ]) {
      expect(neutralizeFormula(text)).toBe(`'${text}`);
    }
    for (const text of [
      "-5",
      "-12.50",
      "+1 (555) 010-9999",
      "- call back",
      "@handle",
      "a=b",
    ]) {
      expect(neutralizeFormula(text)).toBe(text);
    }
  });

  it("writes decimal commas only in number columns", () => {
    expect(formatCsvRow(["1.5", "1.5", "a;b"], ";", [true, false])).toBe(
      '1,5;1.5;"a;b"\r\n',
    );
    expect(formatCsvRow([null], ",")).toBe('""\r\n');
  });

  it("makes safe and unique file names", () => {
    const used = new Set<string>();
    expect(createCsvName("Income/Costs", used)).toBe("Income_Costs.csv");
    expect(createCsvName("Income\\Costs", used)).toBe("Income_Costs (2).csv");
    expect(createCsvName("...")).toBe("table.csv");
  });
});
