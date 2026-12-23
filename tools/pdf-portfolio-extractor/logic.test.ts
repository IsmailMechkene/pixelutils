import { describe, expect, it } from "vitest";

import { collectAttachments, getAttachmentsZipName } from "./logic";

const attachment = (filename: string, content: string | undefined) => ({
  filename,
  load: async () =>
    content === undefined ? undefined : new TextEncoder().encode(content),
});

describe("PDF attachments", () => {
  it("names, types, and flags the files", async () => {
    const { files, skipped } = await collectAttachments([
      attachment("Invoices/March.PDF", "a"),
      attachment("setup.exe", "b"),
      attachment("", "c"),
    ]);

    expect(skipped).toBe(0);
    expect(
      files.map(({ name, mimeType, risky }) => [name, mimeType, risky]),
    ).toEqual([
      ["March.PDF", "application/pdf", false],
      ["setup.exe", "application/octet-stream", true],
      ["attachment-3", "application/octet-stream", false],
    ]);
  });

  it("keeps different files that share a name and drops exact repeats", async () => {
    const { files } = await collectAttachments([
      attachment("a.txt", "one"),
      attachment("a.txt", "two"),
      attachment("a.txt", "one"),
      attachment("b.txt", "one"),
    ]);

    expect(files.map((file) => file.name)).toEqual([
      "a.txt",
      "a (2).txt",
      "b.txt",
    ]);
  });

  it("counts missing, failing, and oversized files", async () => {
    const { files, skipped } = await collectAttachments(
      [
        attachment("missing.txt", undefined),
        {
          filename: "broken.txt",
          load: () => Promise.reject(new Error("damaged")),
        },
        attachment("big.txt", "x".repeat(11)),
        attachment("fits.txt", "x".repeat(10)),
      ],
      10,
    );

    expect(files.map((file) => file.name)).toEqual(["fits.txt"]);
    expect(skipped).toBe(3);
  });

  it("names the ZIP after the PDF", () => {
    expect(getAttachmentsZipName("Tender 2026.pdf")).toBe(
      "Tender 2026-attachments.zip",
    );
    expect(getAttachmentsZipName(".pdf")).toBe("pdf-attachments.zip");
  });
});
