import { describe, expect, it } from "vitest";

import {
  createPrintRules,
  getFitScale,
  getSafeFormLink,
  isPleaseWaitText,
} from "./logic";

describe("Adobe form helpers", () => {
  it("recognises the placeholder page", () => {
    expect(
      isPleaseWaitText(
        "Please wait... If this message is not eventually replaced with the proper contents of the document",
      ),
    ).toBe(true);
    expect(isPleaseWaitText("Please wait for our reply.")).toBe(false);
  });

  it("only follows web and email links", () => {
    expect(getSafeFormLink("https://example.com/a")).toBe(
      "https://example.com/a",
    );
    expect(getSafeFormLink("mailto:a@example.com")).toBe(
      "mailto:a@example.com",
    );
    expect(getSafeFormLink("javascript:alert(1)")).toBeUndefined();
    expect(getSafeFormLink("page 2")).toBeUndefined();
    expect(getSafeFormLink(undefined)).toBeUndefined();
  });

  it("fits pages to the screen", () => {
    expect(getFitScale(612, 306)).toBe(0.5);
    expect(getFitScale(612, 5000)).toBe(1.5);
    expect(getFitScale(0, 300)).toBe(1);
  });

  it("gives every printed page its own paper size", () => {
    const rules = createPrintRules("form-print", [
      { width: 612, height: 792 },
      { width: 841.8898, height: 595.2756 },
    ]);

    expect(rules).toContain("@page { size: 612pt 792pt; margin: 0; }");
    expect(rules).toContain(
      "@page form-page-2 { size: 841.89pt 595.28pt; margin: 0; }",
    );
    expect(rules).toContain(
      "#form-print > :nth-child(2) { page: form-page-2; }",
    );
    expect(createPrintRules("form-print", [])).toBe("");
  });
});
