export type CsvSeparator = "," | ";";

const numberPattern = /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;

/**
 * Spreadsheets run text that starts with = + - or @ as a formula. Every leading
 * = gets an apostrophe. For the others that would spoil phone numbers, notes and
 * negative amounts, so it is added only when the text calls a function or
 * another program, which is what an attack needs.
 */
export function neutralizeFormula(value: string): string {
  const isFormula =
    /^[\t\r]*=/.test(value) ||
    (/^[\t\r]*[+\-@]/.test(value) && /[a-z][\w.]*\s*\(|\|/i.test(value));
  return isFormula ? `'${value}` : value;
}

/**
 * One CSV line. `numeric` marks the columns that hold numbers. With semicolons
 * they get a decimal comma, as spreadsheets in those countries expect.
 */
export function formatCsvRow(
  cells: readonly (string | null)[],
  separator: CsvSeparator,
  numeric?: readonly boolean[],
): string {
  const line = cells
    .map((cell, index) => {
      if (cell === null) return "";
      if (numeric?.[index] && numberPattern.test(cell)) {
        return separator === ";" ? cell.replace(".", ",") : cell;
      }
      const text = neutralizeFormula(cell);
      return text === "" || /[",;\r\n]|^\s|\s$/.test(text)
        ? `"${text.replace(/"/g, '""')}"`
        : text;
    })
    .join(separator);
  // Many programs skip blank lines, which would lose an empty record.
  return `${line || '""'}\r\n`;
}

/** Without this mark Excel shows accented letters wrong. */
export const csvStart = "\ufeff";
