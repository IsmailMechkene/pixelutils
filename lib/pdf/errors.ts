export type PdfReadProblem = "password" | "invalid" | "unknown";

/** Sorts the errors PDF.js throws while it opens a document. */
export function getPdfReadProblem(error: unknown): PdfReadProblem {
  const name = error instanceof Error ? error.name : "";
  if (name === "PasswordException") return "password";
  if (name === "InvalidPDFException") return "invalid";
  return "unknown";
}
