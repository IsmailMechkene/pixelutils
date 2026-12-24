import type { ReactNode } from "react";

import type { EntryRow } from "./entries";
import { getCell, getUsedColumns, type RecordSection } from "./logic";
import type { NarrativeElement, NarrativeNode } from "./narrative";

/** More rows than this make a phone slow. The downloads contain all of them. */
const maxShownRows = 1000;

function ScrollRegion({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div
      aria-label={label}
      className="mt-3 overflow-x-auto rounded-control bg-canvas print:overflow-visible"
      role="region"
      // Keyboard users need focus to scroll wide tables.
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
    >
      {children}
    </div>
  );
}

const cellClass = "min-w-24 px-3 py-2 align-top wrap-anywhere";

interface NodeContext {
  /** Names the scrolling area of a table. */
  readonly label: string;
  readonly inTable: boolean;
  readonly inHead: boolean;
}

function renderTable(element: NarrativeElement, context: NodeContext) {
  let budget = maxShownRows;
  let shortened = false;
  const children = element.children.map((child) => {
    if (typeof child === "string" || child.tag === "caption") return child;
    const rows = child.children.slice(0, budget);
    if (rows.length < child.children.length) shortened = true;
    budget -= rows.length;
    return { ...child, children: rows };
  });
  const table = (
    <table className="min-w-full text-sm leading-6">
      {renderNodes(children, { ...context, inTable: true })}
    </table>
  );
  // A table inside a cell scrolls together with the outer one.
  if (context.inTable) return table;
  return (
    <>
      <ScrollRegion label={context.label}>{table}</ScrollRegion>
      {shortened ? <ShortenedNote /> : null}
    </>
  );
}

function ShortenedNote() {
  return (
    <p className="mt-2 text-sm text-ink-muted">
      The page shows the first {maxShownRows.toLocaleString("en")} rows. The
      text download has all of them.
    </p>
  );
}

function renderElement(
  element: NarrativeElement,
  context: NodeContext,
): ReactNode {
  const children = () => renderNodes(element.children, context);
  switch (element.tag) {
    case "break":
      return <br />;
    case "bold":
      return <strong className="font-semibold">{children()}</strong>;
    case "italic":
      return <em>{children()}</em>;
    case "underline":
      return <span className="underline">{children()}</span>;
    case "superscript":
      return <sup>{children()}</sup>;
    case "subscript":
      return <sub>{children()}</sub>;
    case "paragraph":
      return <div className="mt-2 first:mt-0">{children()}</div>;
    case "block":
      return <div>{children()}</div>;
    case "list":
      return <ul className="mt-2 list-disc pl-5">{children()}</ul>;
    case "ordered-list":
      return <ol className="mt-2 list-decimal pl-5">{children()}</ol>;
    case "item":
      return <li className="mt-1">{children()}</li>;
    case "table":
      return renderTable(element, context);
    case "caption":
      return (
        <caption className="px-3 py-2 text-left font-medium">
          {children()}
        </caption>
      );
    case "head":
      return (
        <thead>
          {renderNodes(element.children, { ...context, inHead: true })}
        </thead>
      );
    case "body":
      return (
        <tbody>
          {renderNodes(element.children, { ...context, inHead: false })}
        </tbody>
      );
    case "foot":
      return <tfoot>{children()}</tfoot>;
    case "row":
      return <tr className="border-b border-line">{children()}</tr>;
    case "header-cell":
      return (
        <th
          className={`${cellClass} text-left font-medium`}
          colSpan={element.colSpan}
          rowSpan={element.rowSpan}
          scope={context.inHead ? "col" : "row"}
        >
          {children()}
        </th>
      );
    case "cell":
      return (
        <td
          className={cellClass}
          colSpan={element.colSpan}
          rowSpan={element.rowSpan}
        >
          {children()}
        </td>
      );
  }
}

function renderNodes(
  nodes: readonly NarrativeNode[],
  context: NodeContext,
): ReactNode[] {
  return nodes.map((node, index) =>
    typeof node === "string" ? (
      node
    ) : (
      <Node context={context} element={node} key={index} />
    ),
  );
}

function Node({
  element,
  context,
}: {
  element: NarrativeElement;
  context: NodeContext;
}) {
  return renderElement(element, context);
}

function EntryTable({
  label,
  rows,
}: {
  label: string;
  rows: readonly EntryRow[];
}) {
  const columns = getUsedColumns(rows);
  return (
    <>
      <ScrollRegion label={label}>
        <table className="min-w-full text-sm leading-6">
          <thead>
            <tr className="border-b border-line">
              {columns.map(({ key, label: heading }) => (
                <th
                  className={`${cellClass} text-left font-medium`}
                  key={key}
                  scope="col"
                >
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, maxShownRows).map((row, index) => (
              <tr className="border-b border-line" key={index}>
                {columns.map(({ key }) => (
                  <td className={cellClass} key={key}>
                    {getCell(row, key)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
      {rows.length > maxShownRows ? <ShortenedNote /> : null}
    </>
  );
}

/** One section: the text of the clinic, or a table of its coded entries. */
export function SectionView({ section }: { section: RecordSection }) {
  const { title, level, narrative, rows } = section;
  const Heading = level === 1 ? "h3" : "h4";
  return (
    <section>
      <Heading
        className={`font-semibold wrap-anywhere ${level === 1 ? "text-lg" : ""}`}
      >
        {title}
      </Heading>
      <div className="mt-2 text-base leading-7 wrap-anywhere">
        {narrative.length > 0 ? (
          renderNodes(narrative, {
            label: `Table in ${title}`,
            inTable: false,
            inHead: false,
          })
        ) : rows.length > 0 ? (
          <EntryTable label={`Table in ${title}`} rows={rows} />
        ) : (
          <p className="text-ink-muted">
            Nothing was recorded in this section.
          </p>
        )}
      </div>
    </section>
  );
}
