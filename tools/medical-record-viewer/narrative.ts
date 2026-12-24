/**
 * Turns the readable part of a section into a small tree. Only the elements in
 * this file survive, and only as names that the page maps to its own elements,
 * so nothing in a file can become markup or a script.
 */

import { collapse, getAttribute } from "./xml";

export type NarrativeTag =
  | "paragraph"
  | "block"
  | "list"
  | "ordered-list"
  | "item"
  | "table"
  | "head"
  | "body"
  | "foot"
  | "row"
  | "header-cell"
  | "cell"
  | "caption"
  | "break"
  | "bold"
  | "italic"
  | "underline"
  | "superscript"
  | "subscript";

export interface NarrativeElement {
  readonly tag: NarrativeTag;
  readonly children: readonly NarrativeNode[];
  readonly colSpan?: number;
  readonly rowSpan?: number;
}

export type NarrativeNode = string | NarrativeElement;

/** Deeper content is kept as plain text. */
const maxDepth = 40;

const simpleTags: Readonly<Record<string, NarrativeTag>> = {
  paragraph: "paragraph",
  caption: "caption",
  br: "break",
  sub: "subscript",
  sup: "superscript",
  footnote: "paragraph",
  // Not allowed by the standard, but some systems write them.
  p: "paragraph",
  div: "block",
};

const tableParts: Readonly<Record<string, NarrativeTag>> = {
  thead: "head",
  tbody: "body",
  tfoot: "foot",
};

function getSpan(element: Element, name: string) {
  const value = Number.parseInt(getAttribute(element, name), 10);
  return value > 1 && value <= 100 ? value : undefined;
}

/** Keeps the children of one kind and puts anything else into that kind. */
function readStrict(
  element: Element,
  depth: number,
  tag: NarrativeTag,
  read: (child: Element) => NarrativeNode | undefined,
) {
  const result: NarrativeNode[] = [];
  for (let node = element.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === 1) {
      const child = node as Element;
      const known = read(child);
      if (known) result.push(known);
      else if (child.localName !== "col" && child.localName !== "colgroup") {
        const children = readNodes(child, depth + 1);
        if (children.length > 0) result.push({ tag, children });
      }
    } else if (node.nodeType === 3 || node.nodeType === 4) {
      const text = collapse(node.nodeValue);
      if (text) result.push({ tag, children: [text] });
    }
  }
  return result;
}

function readRow(element: Element, depth: number): NarrativeElement {
  return {
    tag: "row",
    children: readStrict(element, depth, "cell", (child) => {
      const name = child.localName;
      if (name !== "td" && name !== "th") return undefined;
      return {
        tag: name === "th" ? "header-cell" : "cell",
        children: readNodes(child, depth + 1),
        colSpan: getSpan(child, "colspan"),
        rowSpan: getSpan(child, "rowspan"),
      };
    }),
  };
}

function readTable(element: Element, depth: number): NarrativeElement {
  const children: NarrativeElement[] = [];
  let looseRows: NarrativeNode[] = [];
  const closeRows = () => {
    if (looseRows.length > 0)
      children.push({ tag: "body", children: looseRows });
    looseRows = [];
  };
  for (let node = element.firstChild; node; node = node.nextSibling) {
    if (node.nodeType !== 1) continue;
    const child = node as Element;
    const part = tableParts[child.localName];
    if (part) {
      closeRows();
      children.push({
        tag: part,
        children: readStrict(child, depth, "row", (row) =>
          row.localName === "tr" ? readRow(row, depth + 1) : undefined,
        ).map((row) =>
          typeof row !== "string" && row.children.every(isCell)
            ? row
            : {
                tag: "row",
                children: [{ tag: "cell", children: getContent(row) }],
              },
        ),
      });
    } else if (child.localName === "tr") {
      looseRows.push(readRow(child, depth + 1));
    } else if (child.localName === "caption") {
      children.unshift({
        tag: "caption",
        children: readNodes(child, depth + 1),
      });
    }
  }
  closeRows();
  return { tag: "table", children };
}

function getContent(node: NarrativeNode) {
  return typeof node === "string" ? [node] : node.children;
}

function isCell(node: NarrativeNode) {
  return (
    typeof node !== "string" &&
    (node.tag === "cell" || node.tag === "header-cell")
  );
}

function readStyled(element: Element, depth: number): NarrativeNode[] {
  let children = readNodes(element, depth + 1);
  const style = getAttribute(element, "styleCode").toLowerCase();
  if (children.length === 0) return children;
  if (style.includes("underline")) children = [{ tag: "underline", children }];
  if (style.includes("italic")) children = [{ tag: "italic", children }];
  if (/\bbold/.test(style)) children = [{ tag: "bold", children }];
  // Some systems mark boxes on lines of their own with names such as "xdiv".
  if (/div\b/.test(style)) children = [{ tag: "block", children }];
  return children;
}

function readElement(element: Element, depth: number): NarrativeNode[] {
  if (depth > maxDepth) return [collapse(element.textContent)].filter(Boolean);
  const name = element.localName;
  const tag = simpleTags[name];
  if (tag) return [{ tag, children: readNodes(element, depth + 1) }];
  switch (name) {
    case "list": {
      const captions: NarrativeNode[] = [];
      const items = readStrict(element, depth, "item", (child) =>
        child.localName === "item" || child.localName === "caption"
          ? {
              tag: child.localName,
              children: readNodes(child, depth + 1),
            }
          : undefined,
      ).filter((item) => {
        const isCaption = typeof item !== "string" && item.tag === "caption";
        if (isCaption) captions.push({ ...item, tag: "paragraph" });
        return !isCaption;
      });
      const ordered = getAttribute(element, "listType") === "ordered";
      return items.length === 0
        ? captions
        : [
            ...captions,
            { tag: ordered ? "ordered-list" : "list", children: items },
          ];
    }
    case "table":
      return [readTable(element, depth)];
    case "content":
      return readStyled(element, depth);
    case "linkHtml": {
      // Shown as text, because a link could lead anywhere.
      const text = collapse(element.textContent);
      const address = getAttribute(element, "href");
      const showAddress = /^https?:/i.test(address) && address !== text;
      return [showAddress ? `${text} (${address})`.trim() : text];
    }
    case "renderMultiMedia":
      return ["[Picture]"];
    case "script":
    case "style":
      return [];
    default:
      return readNodes(element, depth + 1);
  }
}

function readNodes(element: Element, depth: number): NarrativeNode[] {
  const result: NarrativeNode[] = [];
  for (let node = element.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === 1) {
      result.push(...readElement(node as Element, depth));
    } else if (node.nodeType === 3 || node.nodeType === 4) {
      const text = (node.nodeValue ?? "").replace(/\s+/g, " ");
      // Line breaks between elements are only there to indent the file.
      if (text !== " " || result.length > 0) result.push(text);
    }
  }
  while (result.at(-1) === " ") result.pop();
  return result;
}

export function readNarrative(element: Element): NarrativeNode[] {
  let hasElements = false;
  for (let node = element.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === 1) hasElements = true;
  }
  if (hasElements) return readNodes(element, 0);
  // Plain notes often use real line ends, which matter here.
  return (element.textContent ?? "")
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .trim()
    .split(/\n{2,}/)
    .filter(Boolean)
    .map((part) => ({
      tag: "paragraph" as const,
      children: part
        .split("\n")
        .flatMap((line, index): NarrativeNode[] =>
          index === 0 ? [line] : [{ tag: "break", children: [] }, line],
        ),
    }));
}

/** The narrative as plain text, with tabs between the cells of a table. */
export function narrativeToText(nodes: readonly NarrativeNode[]): string {
  return nodes
    .map((node, index) => {
      if (typeof node === "string") return node;
      const text = narrativeToText(node.children);
      switch (node.tag) {
        case "break":
          return "\n";
        case "paragraph":
        case "block":
        case "caption":
        case "table":
        case "list":
        case "ordered-list":
        case "row":
          return `\n${text}\n`;
        case "item":
          return `\n- ${text.trim()}\n`;
        case "cell":
        case "header-cell":
          return `${index > 0 ? "\t" : ""}${text.trim().replace(/\s*\n\s*/g, "; ")}`;
        default:
          return text;
      }
    })
    .join("")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}/g, "\n");
}

export function hasNarrativeText(nodes: readonly NarrativeNode[]): boolean {
  return nodes.some((node) =>
    typeof node === "string"
      ? node.trim() !== ""
      : hasNarrativeText(node.children),
  );
}
