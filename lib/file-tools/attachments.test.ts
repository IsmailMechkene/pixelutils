import { describe, expect, it } from "vitest";

import {
  createUniqueName,
  isRiskyFilename,
  sanitizeFilename,
} from "./attachments";

describe("extracted file names", () => {
  it("removes paths, control characters, and direction overrides", () => {
    expect(sanitizeFilename("../../etc/passwd")).toBe("passwd");
    expect(sanitizeFilename("C:\\Temp\\a:b.txt")).toBe("a_b.txt");
    expect(sanitizeFilename("report\u202efdp.exe")).toBe("reportfdp.exe");
    expect(sanitizeFilename("..")).toBe("");
    expect(sanitizeFilename(`${"a".repeat(300)}.pdf`)).toMatch(/^a{176}\.pdf$/);
  });

  it("flags files that can run programs", () => {
    expect(isRiskyFilename("invoice.pdf.EXE")).toBe(true);
    expect(isRiskyFilename("invoice.pdf")).toBe(false);
  });

  it("numbers repeated names without looking at letter case", () => {
    const used = new Set<string>();

    expect(createUniqueName("a.pdf", used)).toBe("a.pdf");
    expect(createUniqueName("A.pdf", used)).toBe("A (2).pdf");
    expect(createUniqueName("a.pdf", used)).toBe("a (3).pdf");
  });
});
