import { describe, expect, it } from "vitest";

import { getPdfReadProblem, OutdatedBrowserError } from "./errors";

const named = (name: string) => Object.assign(new Error("x"), { name });

describe("PDF read problems", () => {
  it("recognises the errors PDF.js names", () => {
    expect(getPdfReadProblem(named("PasswordException"))).toBe("password");
    expect(getPdfReadProblem(named("InvalidPDFException"))).toBe("invalid");
    expect(getPdfReadProblem(new OutdatedBrowserError())).toBe("outdated");
    expect(getPdfReadProblem(named("TypeError"))).toBe("unknown");
    expect(getPdfReadProblem("text")).toBe("unknown");
  });
});
