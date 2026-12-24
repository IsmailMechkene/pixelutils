"use client";

import { SegmentedControl } from "@/components/ui/fields";

import type { CsvSeparator } from "./csv";

export interface DataTableColumn {
  readonly name: string;
  /** A short second line, such as the type. */
  readonly detail?: string;
  readonly numeric?: boolean;
}

interface DataTableProps {
  /** Names the scrolling area for screen readers. */
  label: string;
  columns: readonly DataTableColumn[];
  rows: readonly (readonly (string | null)[])[];
}

const maxColumns = 100;
const maxCellLength = 300;

function shorten(text: string) {
  return text.length > maxCellLength
    ? `${text.slice(0, maxCellLength)}…`
    : text;
}

/** Untrusted rows from a file as plain text, in a scrolling box of its own. */
export function DataTable({ label, columns, rows }: DataTableProps) {
  const shown = columns.slice(0, maxColumns);
  return (
    <>
      <div
        aria-label={label}
        className="mt-3 max-h-112 overflow-auto rounded-control bg-canvas"
        role="region"
        // Keyboard users need focus to scroll wide tables.
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
      >
        <table className="min-w-full text-sm">
          <thead>
            <tr>
              {shown.map((column, index) => (
                <th
                  className={`sticky top-0 bg-panel-muted px-3 py-2.5 align-bottom font-medium whitespace-nowrap ${
                    column.numeric ? "text-right" : "text-left"
                  }`}
                  key={index}
                  scope="col"
                >
                  <span className="block" dir="auto">
                    {shorten(column.name)}
                  </span>
                  {column.detail ? (
                    <span className="block font-normal text-ink-muted">
                      {column.detail}
                    </span>
                  ) : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr className="border-t border-line" key={rowIndex}>
                {shown.map((column, index) => (
                  <td
                    className={`px-3 py-2 align-top ${
                      column.numeric
                        ? "text-right whitespace-nowrap tabular-nums"
                        : ""
                    }`}
                    key={index}
                  >
                    <div
                      className="line-clamp-3 w-max max-w-64 wrap-anywhere"
                      dir="auto"
                    >
                      {shorten(row[index] ?? "")}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {columns.length > maxColumns ? (
        <p className="mt-2 text-sm text-ink-muted">
          Showing the first {maxColumns} of{" "}
          {columns.length.toLocaleString("en")} columns. The CSV has all of
          them.
        </p>
      ) : null}
    </>
  );
}

interface SeparatorFieldProps {
  value: CsvSeparator;
  onChange: (value: CsvSeparator) => void;
  disabled?: boolean;
}

export function SeparatorField({
  value,
  onChange,
  disabled,
}: SeparatorFieldProps) {
  return (
    <div>
      <SegmentedControl
        disabled={disabled}
        label="Column separator"
        onChange={onChange}
        options={[
          { value: ",", label: "Comma" },
          { value: ";", label: "Semicolon" },
        ]}
        value={value}
      />
      <p className="field-help">
        Choose semicolon if your spreadsheet writes one and a half as 1,5.
        Numbers then get a decimal comma too.
      </p>
    </div>
  );
}
