import {
  eachParagraph,
  marks,
  type Block,
  type Paragraph,
  type Table,
  type TextRun,
} from "./document";

/** Enough for about 50 pages. More makes scrolling slow on phones. */
const previewBlocks = 1500;

const alignments = {
  left: "",
  center: "text-center",
  right: "text-right",
  justify: "",
} as const;

const headings = {
  1: { tag: "h3", className: "text-xl font-semibold" },
  2: { tag: "h4", className: "text-lg font-semibold" },
  3: { tag: "h5", className: "font-semibold" },
} as const;

function Run({ run }: { run: TextRun }) {
  const className = [
    run.marks & marks.bold ? "font-semibold" : "",
    run.marks & marks.italic ? "italic" : "",
    run.marks & marks.underline ? "underline" : "",
    run.marks & marks.strike ? "line-through" : "",
  ]
    .filter(Boolean)
    .join(" ");
  if (run.note !== undefined || run.marks & marks.superscript) {
    return <sup className={className || undefined}>{run.text}</sup>;
  }
  if (run.marks & marks.subscript) {
    return <sub className={className || undefined}>{run.text}</sub>;
  }
  return className ? <span className={className}>{run.text}</span> : run.text;
}

function ParagraphView({ paragraph }: { paragraph: Paragraph }) {
  const heading = headings[paragraph.heading as keyof typeof headings];
  const Tag = heading?.tag ?? "p";
  const content = paragraph.runs.map((run, index) => (
    <Run key={index} run={run} />
  ));
  return (
    <Tag
      className={`min-h-4 whitespace-pre-wrap wrap-anywhere ${heading?.className ?? ""} ${alignments[paragraph.align]}`}
      dir="auto"
      style={
        paragraph.indent > 0
          ? { paddingInlineStart: `${Math.min(paragraph.indent, 4)}rem` }
          : undefined
      }
    >
      {content}
    </Tag>
  );
}

function TableView({ table }: { table: Table }) {
  return (
    <div
      aria-label="Table from the document"
      className="my-3 overflow-x-auto"
      role="group"
      // Keyboard users need focus to scroll wide tables.
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
    >
      <table className="min-w-full text-sm leading-6">
        <tbody>
          {table.rows.map((row, rowIndex) => (
            <tr className="border-y border-line" key={rowIndex}>
              {row.map((cell, index) => (
                <td
                  className="min-w-20 px-3 py-2 align-top"
                  colSpan={cell.colSpan}
                  key={index}
                  rowSpan={cell.rowSpan}
                >
                  {cell.blocks.map((block, blockIndex) => (
                    <ParagraphView key={blockIndex} paragraph={block} />
                  ))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function BlockList({ blocks }: { blocks: readonly Block[] }) {
  return blocks.map((block, index) =>
    block.kind === "table" ? (
      <TableView key={index} table={block} />
    ) : (
      <ParagraphView key={index} paragraph={block} />
    ),
  );
}

/** The beginning of the text, up to the limit of what a page can show well. */
export function getPreview(blocks: readonly Block[]) {
  let paragraphs = 0;
  let end = 0;
  while (end < blocks.length && paragraphs < previewBlocks) {
    paragraphs += [...eachParagraph(blocks.slice(end, end + 1))].length;
    end += 1;
  }
  return { blocks: blocks.slice(0, end), shortened: end < blocks.length };
}

/** The document as text elements. Nothing from the file becomes HTML code. */
export function DocumentPreview({ blocks }: { blocks: readonly Block[] }) {
  return (
    <div
      aria-label="Text of the document"
      className="mt-3 max-h-160 overflow-auto rounded-control bg-canvas p-4 text-base leading-7"
      role="region"
      // Keyboard users need focus to scroll long text.
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
    >
      <BlockList blocks={blocks} />
    </div>
  );
}
