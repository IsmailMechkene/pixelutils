import {
  parseMatrix,
  parseNumber,
  parseNumbers,
  parsePathData,
  parsePoint,
  PathWriter,
  type Matrix,
  type PathData,
  type Shape,
} from "./values";
import { identity, transformPath } from "../emf-to-png/geometry";
import { resolvePart } from "./package";

const xpsNamespaces = [
  "http://schemas.microsoft.com/xps/2005/06",
  "http://schemas.openxps.org/oxps/v1.0",
];

/** Where names of shared items are looked up, from the inside out. */
export interface Scope {
  readonly entries: ReadonlyMap<string, SharedItem>;
  readonly parent?: Scope;
  /** The part that addresses start from. */
  readonly base: string;
}

export interface SharedItem {
  readonly element: Element;
  readonly scope: Scope;
}

export type PropertyValue = string | SharedItem;

function isXps(element: Element) {
  return (
    element.namespaceURI !== null &&
    xpsNamespaces.includes(element.namespaceURI)
  );
}

function getElements(parent: Element): Element[] {
  const output: Element[] = [];
  for (let node = parent.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === 1) output.push(node as Element);
  }
  return output;
}

/**
 * The child elements of the XPS format. Of alternatives for different
 * programs, the first one that needs nothing else is taken.
 */
export function getChildren(parent: Element, depth = 0): Element[] {
  return getElements(parent).flatMap((element) => {
    if (isXps(element)) return [element];
    if (element.localName !== "AlternateContent" || depth > 8) return [];
    const options = getElements(element);
    const chosen =
      options.find(
        (option) =>
          option.localName === "Choice" &&
          (option.getAttribute("Requires") ?? "")
            .split(/\s+/)
            .filter(Boolean)
            .every((prefix) =>
              xpsNamespaces.includes(option.lookupNamespaceURI(prefix) ?? ""),
            ),
      ) ?? options.find((option) => option.localName === "Fallback");
    return chosen ? getChildren(chosen, depth + 1) : [];
  });
}

/** Whether an element is content, not a setting like "Path.Fill". */
export function isContent(element: Element) {
  return !element.localName.includes(".");
}

function findShared(
  key: string,
  scope: Scope | undefined,
): SharedItem | undefined {
  for (let current = scope; current; current = current.parent) {
    const item = current.entries.get(key);
    if (item) return item;
  }
  return undefined;
}

/** A setting, written as an attribute, as a child or with a shared name. */
export function getProperty(
  { element, scope }: SharedItem,
  name: string,
): PropertyValue | undefined {
  const text = element.getAttribute(name);
  if (text) {
    const key = /^\s*\{StaticResource\s+([^}\s]+)\s*\}/.exec(text)?.[1];
    return key ? findShared(key, scope) : text;
  }
  const property = `${element.localName}.${name}`;
  const holder = getChildren(element).find(
    (child) => child.localName === property,
  );
  const [value] = holder ? getChildren(holder) : [];
  return value && { element: value, scope };
}

export type GetDictionary = (part: string) => Element | undefined;

/** Adds the shared items that an element brings along for its children. */
export function openScope(
  element: Element,
  scope: Scope,
  getDictionary: GetDictionary,
): Scope {
  const holder = getChildren(element).find(
    (child) => child.localName === `${element.localName}.Resources`,
  );
  const [inline] = holder ? getChildren(holder) : [];
  if (!inline) return scope;
  let dictionary: Element | undefined = inline;
  let { base } = scope;
  const source = inline.getAttribute("Source");
  if (source) {
    base = resolvePart(base, source);
    dictionary = getDictionary(base);
  }
  const entries = new Map<string, SharedItem>();
  // Later items may use earlier ones, so all share the new scope.
  const items: Scope = { entries, parent: scope, base };
  for (const child of dictionary ? getChildren(dictionary) : []) {
    const key = Array.from(child.attributes).find(
      (attribute) => attribute.localName === "Key",
    )?.value;
    if (key && !entries.has(key)) {
      entries.set(key, { element: child, scope: items });
    }
  }
  return { entries, parent: scope, base: scope.base };
}

export function getMatrix(value: PropertyValue | undefined): Matrix {
  if (!value) return identity;
  const text =
    typeof value === "string" ? value : value.element.getAttribute("Matrix");
  return parseMatrix(text) ?? identity;
}

export interface Geometry extends Shape {
  /** Lines to draw, when they differ from the filled area. */
  readonly strokePath?: PathData;
}

const isFalse = (text: string | null) => /^\s*false\s*$/i.test(text ?? "");
const isTrue = (text: string | null) => /^\s*true\s*$/i.test(text ?? "");

function addSegment(writer: PathWriter, segment: Element) {
  if (segment.localName === "ArcSegment") {
    const to = parsePoint(segment.getAttribute("Point"));
    const size = parsePoint(segment.getAttribute("Size"));
    if (!to || !size) return;
    writer.arc(
      size.x,
      size.y,
      parseNumber(segment.getAttribute("RotationAngle"), 0),
      isTrue(segment.getAttribute("IsLargeArc")),
      segment.getAttribute("SweepDirection") === "Clockwise",
      to,
    );
    return;
  }
  const values = parseNumbers(segment.getAttribute("Points"));
  const points = Array.from({ length: values.length >> 1 }, (_, index) => ({
    x: values[index * 2],
    y: values[index * 2 + 1],
  }));
  if (segment.localName === "PolyLineSegment") {
    for (const point of points) writer.line(point);
  } else if (segment.localName === "PolyBezierSegment") {
    for (let index = 0; index + 2 < points.length; index += 3) {
      writer.curve(points[index], points[index + 1], points[index + 2]);
    }
  } else if (segment.localName === "PolyQuadraticBezierSegment") {
    for (let index = 0; index + 1 < points.length; index += 2) {
      writer.quadratic(points[index], points[index + 1]);
    }
  }
}

/** Reads an area in its short form or as a tree of figures. */
export function parseGeometry(value: PropertyValue): Geometry {
  if (typeof value === "string") return parsePathData(value);
  const { element } = value;
  const matrix = getMatrix(getProperty(value, "Transform"));
  const evenOdd = element.getAttribute("FillRule") !== "NonZero";
  const figures = element.getAttribute("Figures");
  if (figures) {
    return {
      path: transformPath(parsePathData(figures).path, matrix),
      evenOdd,
    };
  }
  const fill = new PathWriter();
  const stroke = new PathWriter();
  let differs = false;
  for (const figure of getChildren(element)) {
    if (figure.localName !== "PathFigure") continue;
    const start = parsePoint(figure.getAttribute("StartPoint"));
    if (!start) continue;
    const isFilled = !isFalse(figure.getAttribute("IsFilled"));
    const isClosed = isTrue(figure.getAttribute("IsClosed"));
    const segments = getChildren(figure);
    const hasGaps = segments.some((segment) =>
      isFalse(segment.getAttribute("IsStroked")),
    );
    differs ||= !isFilled || hasGaps;
    if (isFilled) {
      fill.move(start);
      for (const segment of segments) addSegment(fill, segment);
      if (isClosed) fill.close();
    }
    stroke.move(start);
    for (const segment of segments) {
      if (isFalse(segment.getAttribute("IsStroked"))) {
        const hidden = new PathWriter();
        hidden.move(stroke.current);
        addSegment(hidden, segment);
        stroke.move(hidden.current);
      } else addSegment(stroke, segment);
    }
    if (isClosed && hasGaps) stroke.line(start);
    else if (isClosed) stroke.close();
  }
  return {
    path: transformPath(fill.path, matrix),
    evenOdd,
    strokePath: differs ? transformPath(stroke.path, matrix) : undefined,
  };
}
