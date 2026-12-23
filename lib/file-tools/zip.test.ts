import { describe, expect, it } from "vitest";

import { createStoredZip } from "./zip";

describe("createStoredZip", () => {
  it("writes a standards-compatible stored ZIP structure", () => {
    const zip = createStoredZip([
      { name: "hello.txt", data: new TextEncoder().encode("hello") },
    ]);
    const view = new DataView(zip.buffer);

    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint32(zip.length - 22, true)).toBe(0x06054b50);
    expect(new TextDecoder().decode(zip)).toContain("hello.txt");
  });

  it("writes the standard CRC-32 check value", () => {
    const zip = createStoredZip([
      { name: "check.txt", data: new TextEncoder().encode("123456789") },
    ]);

    expect(new DataView(zip.buffer).getUint32(14, true)).toBe(0xcbf43926);
  });
});
