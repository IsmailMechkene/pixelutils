import { describe, expect, it } from "vitest";

import { cleanNumberText, stepNumber } from "./stepper";

describe("cleanNumberText", () => {
  it("keeps digits, one decimal point, and a leading sign", () => {
    expect(cleanNumberText("12a3", false)).toBe("123");
    expect(cleanNumberText("-4.5.6", true)).toBe("-4.56");
    expect(cleanNumberText("4.5", false)).toBe("4");
    expect(cleanNumberText("\u22127", true)).toBe("-7");
    expect(cleanNumberText("", true)).toBe("");
  });

  it("reads a decimal comma from phone keyboards", () => {
    expect(cleanNumberText("12,5", true)).toBe("12.5");
  });

  it("allows a decimal that is still being typed", () => {
    expect(cleanNumberText("3.", true)).toBe("3.");
  });
});

describe("stepNumber", () => {
  it("steps without floating point noise", () => {
    expect(stepNumber("0.1", 1, { step: 0.2 })).toBe("0.3");
    expect(stepNumber("19.99", 1)).toBe("20.99");
  });

  it("stays inside the limits", () => {
    expect(stepNumber("10", 1, { max: 10 })).toBe("10");
    expect(stepNumber("200", -1, { max: 100 })).toBe("100");
    expect(stepNumber("0", -1, { min: 1 })).toBe("1");
  });

  it("starts at the minimum when the field is empty", () => {
    expect(stepNumber("", 1, { min: 8 })).toBe("8");
    expect(stepNumber("", -1)).toBe("0");
  });
});
