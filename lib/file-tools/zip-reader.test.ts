import { deflateRawSync } from "node:zlib";

import { describe, expect, it } from "vitest";

import { createStoredZip } from "./zip";
import {
  findLostZipEntries,
  listZipEntries,
  readZipEntry,
  ZipError,
} from "./zip-reader";

const utf8 = (value: string) => new TextEncoder().encode(value);
const text = (value: Uint8Array) => new TextDecoder().decode(value);

/** One deflated entry, with a directory unless it should be missing. */
function deflatedZip(name: string, content: string, large = false) {
  const nameBytes = utf8(name);
  const data = deflateRawSync(utf8(content));
  const extra = Buffer.alloc(large ? 28 : 0);
  if (large) {
    extra.writeUInt16LE(1, 0);
    extra.writeUInt16LE(24, 2);
    extra.writeBigUInt64LE(BigInt(utf8(content).length), 4);
    extra.writeBigUInt64LE(BigInt(data.length), 12);
    extra.writeBigUInt64LE(BigInt(0), 20);
  }
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt16LE(nameBytes.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(large ? 0xffffffff : data.length, 20);
  central.writeUInt32LE(large ? 0xffffffff : utf8(content).length, 24);
  central.writeUInt16LE(nameBytes.length, 28);
  central.writeUInt16LE(extra.length, 30);
  central.writeUInt32LE(large ? 0xffffffff : 0, 42);
  const offset = 30 + nameBytes.length + data.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + nameBytes.length + extra.length, 12);
  end.writeUInt32LE(offset, 16);
  return {
    file: new Uint8Array(
      Buffer.concat([local, nameBytes, data, central, nameBytes, extra, end]),
    ),
    directoryStart: offset,
  };
}

describe("listZipEntries", () => {
  it("lists and reads stored files", async () => {
    const blob = new Blob([
      createStoredZip([
        { name: "a/één.txt", data: utf8("one") },
        { name: "b.txt", data: utf8("two") },
      ]),
    ]);
    const entries = await listZipEntries(blob);
    expect(entries.map(({ name }) => name)).toEqual(["a/één.txt", "b.txt"]);
    expect(text(await readZipEntry(blob, entries[1]))).toBe("two");
  });

  it("unpacks deflated files, with 32 and 64 bit sizes", async () => {
    for (const large of [false, true]) {
      const content = "hello ".repeat(5000);
      const blob = new Blob([deflatedZip("x.xml", content, large).file]);
      const [entry] = await listZipEntries(blob);
      expect(entry.size).toBe(content.length);
      expect(text(await readZipEntry(blob, entry))).toBe(content);
      await expect(
        readZipEntry(blob, entry, { maxBytes: 1000 }),
      ).rejects.toMatchObject({ problem: "too-large" });
    }
  });

  it("tells damaged files from other files", async () => {
    const { file, directoryStart } = deflatedZip("x.xml", "content");
    await expect(
      listZipEntries(new Blob([file.slice(0, directoryStart)])),
    ).rejects.toMatchObject({ problem: "damaged" });
    await expect(
      listZipEntries(new Blob(["not a zip at all"])),
    ).rejects.toMatchObject({ problem: "not-zip" });
    await expect(listZipEntries(new Blob([]))).rejects.toThrow(ZipError);
  });
});

describe("findLostZipEntries", () => {
  it("recovers the readable part of a file that was cut short", async () => {
    const content = Array.from({ length: 20_000 }, (_, i) => `row ${i}\n`);
    const { file, directoryStart } = deflatedZip("x.xml", content.join(""));
    const cut = file.slice(0, Math.floor(directoryStart / 2));
    const [entry] = findLostZipEntries(cut);
    expect(entry.name).toBe("x.xml");
    const partial = text(
      await readZipEntry(new Blob([cut]), entry, { keepPartial: true }),
    );
    expect(partial.startsWith("row 0\nrow 1\n")).toBe(true);
    expect(partial.length).toBeGreaterThan(20_000);
    await expect(readZipEntry(new Blob([cut]), entry)).rejects.toMatchObject({
      problem: "damaged",
    });
  });
});
