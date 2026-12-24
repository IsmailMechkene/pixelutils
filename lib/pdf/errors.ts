export type PdfReadProblem = "password" | "invalid" | "outdated" | "unknown";

export const outdatedBrowserMessage =
  "This browser is too old to open PDF files here. Update it, or use another browser.";

export class OutdatedBrowserError extends Error {
  constructor() {
    super(outdatedBrowserMessage);
    this.name = "OutdatedBrowserError";
  }
}

/** Sorts the errors that happen while PDF.js opens a document. */
export function getPdfReadProblem(error: unknown): PdfReadProblem {
  const name = error instanceof Error ? error.name : "";
  if (name === "PasswordException") return "password";
  if (name === "InvalidPDFException") return "invalid";
  if (name === "OutdatedBrowserError") return "outdated";
  return "unknown";
}
