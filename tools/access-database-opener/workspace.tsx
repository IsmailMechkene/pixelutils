"use client";

import { useRef, useState, type FormEvent } from "react";

import { useToolAnalytics } from "@/components/analytics/tool-analytics-boundary";
import { FilePicker, ProcessingStatus } from "@/components/file-tools";
import { ActionButton } from "@/components/tool-shell/action-button";
import { ClearButton } from "@/components/tool-shell/clear-button";
import { ToolActions } from "@/components/tool-shell/tool-actions";
import { ToolNotice } from "@/components/tool-shell/tool-notice";
import { IconButton } from "@/components/ui/button";
import { TextField } from "@/components/ui/fields";
import { Select } from "@/components/ui/select";
import { sanitizeFilename } from "@/lib/file-tools/attachments";
import { downloadBlob } from "@/lib/file-tools/download";
import type { FileToolStatus } from "@/lib/file-tools/types";
import { createStoredZip } from "@/lib/file-tools/zip";

import type { CsvSeparator } from "./csv";
import { DataTable, SeparatorField } from "./data-table";
import {
  AccessDatabaseError,
  createCsvName,
  createTableCsv,
  extractAttachments,
  maxDatabaseBytes,
  openDatabase,
  readRows,
  searchRows,
  type AccessDatabase,
  type AccessTable,
  type Cell,
  type TableProblem,
} from "./logic";

const pageSize = 50;
const csvType = "text/csv;charset=utf-8";

/** Thrown to end long work that belongs to a file no longer on screen. */
class Superseded extends Error {}

interface View {
  readonly rows: readonly (readonly Cell[])[];
  readonly offset: number;
  readonly total: number;
  readonly problem?: TableProblem;
  /** Set while the rows are search results. */
  readonly query?: string;
}

function formatCount(count: number, noun: string) {
  return `${count.toLocaleString("en")} ${noun}${count === 1 ? "" : "s"}`;
}

function getPage(
  database: AccessDatabase,
  table: AccessTable,
  offset: number,
): View {
  // One extra row shows whether there is more than the table's own count says.
  const { rows, problem } = readRows(database, table, offset, pageSize + 1);
  return {
    rows: rows.slice(0, pageSize),
    offset,
    problem,
    total:
      problem === "rows"
        ? offset + rows.length
        : Math.max(table.rowCount, offset + rows.length),
  };
}

function describeProblem(problem: TableProblem) {
  return problem === "rows"
    ? "Part of this table is damaged. Only the rows before the damage can be read. In Access, Compact and Repair Database on a copy of the file may bring back more."
    : "Some values in this table are damaged. They appear blank or as zero.";
}

// Databases often hold customer records, so nothing is kept in local history.
export default function AccessDatabaseOpenerWorkspace() {
  const analytics = useToolAnalytics();
  const [file, setFile] = useState<File>();
  const [database, setDatabase] = useState<AccessDatabase>();
  const [needsPassword, setNeedsPassword] = useState(false);
  const [password, setPassword] = useState("");
  const [tableIndex, setTableIndex] = useState(0);
  const [view, setView] = useState<View>();
  const [query, setQuery] = useState("");
  const [separator, setSeparator] = useState<CsvSeparator>(",");
  const [status, setStatus] = useState<FileToolStatus>("idle");
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState<number>();
  const latestRequest = useRef(0);

  const table = database?.tables[tableIndex];
  const busy = status === "processing";
  const baseName =
    sanitizeFilename((file?.name ?? "").replace(/\.[^.]*$/, "")) || "database";

  function start(text: string) {
    latestRequest.current += 1;
    setStatus("processing");
    setMessage(text);
    setProgress(undefined);
    return latestRequest.current;
  }

  function finish(nextStatus: FileToolStatus, text: string) {
    setStatus(nextStatus);
    setMessage(text);
    setProgress(undefined);
  }

  function reset(nextFile?: File) {
    latestRequest.current += 1;
    setFile(nextFile);
    setDatabase(undefined);
    setView(undefined);
    setNeedsPassword(false);
    setPassword("");
    setQuery("");
    finish("idle", "");
  }

  function showTable(next: AccessDatabase, index: number) {
    setTableIndex(index);
    setQuery("");
    setView(
      next.tables[index] ? getPage(next, next.tables[index], 0) : undefined,
    );
  }

  async function open(nextFile: File, nextPassword?: string) {
    const request = start(
      nextPassword === undefined
        ? "Opening the database."
        : "Checking the password. This can take several seconds.",
    );
    try {
      const next = await openDatabase(
        new Uint8Array(await nextFile.arrayBuffer()),
        nextPassword,
        (percent) => {
          if (request !== latestRequest.current) throw new Superseded();
          setMessage("Unlocking the database.");
          setProgress(percent);
        },
      );
      if (request !== latestRequest.current) return;
      setDatabase(next);
      setNeedsPassword(false);
      setPassword("");
      showTable(
        next,
        Math.max(
          0,
          next.tables.findIndex(({ rowCount }) => rowCount > 0),
        ),
      );
      finish(
        "success",
        next.tables.length === 0
          ? `Opened (${next.format}), but there are no tables in this file.`
          : `Opened (${next.format}). It has ${formatCount(next.tables.length, "table")}.`,
      );
    } catch (cause) {
      if (request !== latestRequest.current) return;
      const known = cause instanceof AccessDatabaseError ? cause : undefined;
      if (known?.code === "password-needed") {
        setNeedsPassword(true);
        finish("idle", "");
        return;
      }
      finish(
        "error",
        known?.message ??
          "This database could not be read. It may be too large for this device. Try a computer, or save the file to your device again and retry.",
      );
    }
  }

  function chooseFile(files: readonly File[]) {
    reset(files[0]);
    if (files[0]) void open(files[0]);
  }

  function submitPassword(event: FormEvent) {
    event.preventDefault();
    if (file) void open(file, password);
  }

  /** Runs one long job and turns its outcome into a message. */
  async function run(
    text: string,
    job: (onProgress: (percent: number) => void) => Promise<string>,
    failure: string,
  ) {
    const request = start(text);
    try {
      const result = await job((percent) => {
        if (request !== latestRequest.current) throw new Superseded();
        setProgress(percent);
      });
      if (request === latestRequest.current) finish("success", result);
    } catch {
      if (request === latestRequest.current) finish("error", failure);
    }
  }

  function save(blob: Blob, filename: string) {
    downloadBlob(blob, filename);
    analytics?.download("document");
  }

  function search(event: FormEvent) {
    event.preventDefault();
    if (!database || !table) return;
    const text = query.trim();
    if (!text) {
      setView(getPage(database, table, 0));
      return;
    }
    void run(
      `Searching ${table.name}.`,
      async (onProgress) => {
        const found = await searchRows(database, table, text, onProgress);
        setView({
          rows: found.rows,
          offset: 0,
          total: found.rows.length,
          problem: found.problem,
          query: text,
        });
        if (found.rows.length === 0) return "No rows contain this text.";
        return found.limited
          ? `Showing the first ${formatCount(found.rows.length, "matching row")}. Search for something longer to narrow it down.`
          : `Found ${formatCount(found.rows.length, "matching row")}.`;
      },
      "The search stopped because the table could not be read.",
    );
  }

  function downloadTable() {
    if (!database || !table) return;
    const name = createCsvName(table.name);
    void run(
      `Creating ${name}.`,
      async (onProgress) => {
        const csv = await createTableCsv(
          database,
          table,
          separator,
          onProgress,
        );
        save(new Blob(csv.parts, { type: csvType }), name);
        return `Saved ${name} with ${formatCount(csv.rowCount, "row")}.${
          csv.problem ? ` ${describeProblem(csv.problem)}` : ""
        }`;
      },
      "The CSV could not be created. The table may be too large for this device.",
    );
  }

  function downloadAll() {
    if (!database) return;
    const tables = database.tables.filter(({ unreadable }) => !unreadable);
    void run(
      "Creating the CSV files.",
      async (onProgress) => {
        const used = new Set<string>();
        const files = [];
        const partial: string[] = [];
        for (const [index, item] of tables.entries()) {
          const csv = await createTableCsv(
            database,
            item,
            separator,
            (percent) =>
              onProgress(((index + percent / 100) / tables.length) * 100),
          );
          if (csv.problem) partial.push(item.name);
          files.push({
            name: createCsvName(item.name, used),
            data: new Uint8Array(await new Blob(csv.parts).arrayBuffer()),
          });
          onProgress(((index + 1) / tables.length) * 100);
        }
        save(
          new Blob([createStoredZip(files)], { type: "application/zip" }),
          `${baseName}-tables.zip`,
        );
        const left = database.tables.length - tables.length;
        return [
          `Saved ${baseName}-tables.zip with ${formatCount(files.length, "table")}.`,
          partial.length > 0 &&
            `Parts of these tables are damaged: ${partial.join(", ")}.`,
          left > 0 && `${formatCount(left, "table")} could not be read.`,
        ]
          .filter(Boolean)
          .join(" ");
      },
      "The ZIP could not be created. The database may be too large for this device. Download the tables one by one instead.",
    );
  }

  function downloadAttachments() {
    if (!table) return;
    void run(
      "Collecting the attachments.",
      async (onProgress) => {
        const { files, failed } = await extractAttachments(table, onProgress);
        if (files.length === 0) return "No attachment could be read.";
        const name = `${createCsvName(table.name).slice(0, -4)}-attachments.zip`;
        save(
          new Blob([createStoredZip(files)], { type: "application/zip" }),
          name,
        );
        return `Saved ${name} with ${formatCount(files.length, "file")}.${
          failed > 0 ? ` ${formatCount(failed, "file")} could not be read.` : ""
        }`;
      },
      "The attachments could not be saved. They may be too large for this device.",
    );
  }

  const lastRow = view ? view.offset + view.rows.length : 0;

  return (
    <div>
      <FilePicker
        description="A .mdb or .accdb file from Microsoft Access."
        disabled={busy}
        expectedOutput="Every table on screen, and as CSV files for Excel."
        files={file ? [file] : []}
        label="Choose an Access database or drop it here"
        maxSizeBytes={maxDatabaseBytes}
        onFilesChange={chooseFile}
      />

      {needsPassword ? (
        <form
          className="mt-6 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"
          onSubmit={submitPassword}
        >
          <TextField
            disabled={busy}
            label="This database has a password"
            onChange={setPassword}
            type="password"
            value={password}
          />
          <ActionButton
            disabled={busy || !password}
            icon="lock"
            tone="primary"
            type="submit"
          >
            Open database
          </ActionButton>
        </form>
      ) : null}

      <ProcessingStatus
        message={message || undefined}
        progress={progress}
        status={status}
      />

      {database ? (
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6">
          {database.linkedTables.length > 0 ? (
            <ToolNotice title="Some data is in another file">
              This database only links to{" "}
              {database.linkedTables.slice(0, 20).join(", ")}
              {database.linkedTables.length > 20 ? " and others" : ""}. The rows
              are in a second database, often with a name that ends in _be. Open
              that file here to see them.
            </ToolNotice>
          ) : null}

          {table ? (
            <section aria-labelledby="access-table-title">
              <h2
                className="content-title wrap-anywhere"
                id="access-table-title"
              >
                {table.name}
              </h2>
              <div className="mt-3 grid gap-4 sm:grid-cols-2 sm:items-end">
                <Select
                  disabled={busy}
                  id="access-table"
                  label="Table"
                  onChange={(value) => showTable(database, Number(value))}
                  options={database.tables.map((item, index) => ({
                    value: String(index),
                    label: item.name,
                    description: item.unreadable
                      ? "Cannot be read"
                      : formatCount(item.rowCount, "row"),
                  }))}
                  value={String(tableIndex)}
                />
                {table.unreadable ? null : (
                  <form
                    className="flex items-end gap-2"
                    onSubmit={search}
                    role="search"
                  >
                    <TextField
                      className="flex-1"
                      disabled={busy}
                      label="Search in this table"
                      onChange={setQuery}
                      type="search"
                      value={query}
                    />
                    <IconButton
                      className="mb-1"
                      disabled={busy}
                      icon="search"
                      label="Search"
                      type="submit"
                    />
                  </form>
                )}
              </div>

              {table.unreadable ? (
                <div className="mt-4">
                  <ToolNotice title="This table cannot be read" tone="warning">
                    Its structure is damaged. Other tables may still open. In
                    Access, run Compact and Repair Database on a copy of the
                    file.
                  </ToolNotice>
                </div>
              ) : null}
              {view?.problem ? (
                <div className="mt-4">
                  <ToolNotice tone="warning">
                    {describeProblem(view.problem)}
                  </ToolNotice>
                </div>
              ) : null}

              {view && !table.unreadable ? (
                <>
                  <DataTable
                    columns={table.columns.map(({ name, label, numeric }) => ({
                      name,
                      detail: label,
                      numeric,
                    }))}
                    key={`${tableIndex}-${view.offset}-${view.query ?? ""}`}
                    label={`Rows of ${table.name}`}
                    rows={view.rows}
                  />
                  <div className="mt-2 flex min-h-11 items-center justify-between gap-3">
                    <p className="text-sm text-ink-muted" role="status">
                      {view.query
                        ? `Rows with “${view.query}”: ${view.total.toLocaleString("en")}`
                        : view.total === 0
                          ? "This table is empty."
                          : `Rows ${(view.offset + 1).toLocaleString("en")} to ${lastRow.toLocaleString("en")} of ${view.total.toLocaleString("en")}`}
                    </p>
                    {!view.query && view.total > pageSize ? (
                      <div className="flex">
                        <IconButton
                          disabled={busy || view.offset === 0}
                          icon="chevron-left"
                          label="Previous rows"
                          onClick={() =>
                            setView(
                              getPage(
                                database,
                                table,
                                Math.max(0, view.offset - pageSize),
                              ),
                            )
                          }
                          tone="quiet"
                        />
                        <IconButton
                          disabled={busy || lastRow >= view.total}
                          icon="chevron-right"
                          label="Next rows"
                          onClick={() =>
                            setView(getPage(database, table, lastRow))
                          }
                          tone="quiet"
                        />
                      </div>
                    ) : null}
                  </div>
                  {table.columns.some(({ label }) => label === "OLE object") ? (
                    <p className="mt-2 text-sm leading-6 text-ink-muted">
                      Pictures and other objects do not fit in a table of text,
                      so you see their size instead.
                    </p>
                  ) : null}
                </>
              ) : null}
            </section>
          ) : null}

          {database.tables.length > 0 ? (
            <SeparatorField
              disabled={busy}
              onChange={setSeparator}
              value={separator}
            />
          ) : null}
          <ToolActions label="Database actions">
            {table && !table.unreadable ? (
              <ActionButton
                disabled={busy}
                icon="download"
                onClick={downloadTable}
                tone="primary"
              >
                Download table (CSV)
              </ActionButton>
            ) : null}
            {database.tables.length > 1 ? (
              <ActionButton
                disabled={busy}
                icon="download"
                onClick={downloadAll}
              >
                All tables (ZIP)
              </ActionButton>
            ) : null}
            {table && table.attachmentCount > 0 ? (
              <ActionButton
                disabled={busy}
                icon="download"
                onClick={downloadAttachments}
              >
                Attachments (ZIP)
              </ActionButton>
            ) : null}
            <ClearButton onClear={() => reset()} />
          </ToolActions>
        </div>
      ) : null}
    </div>
  );
}
