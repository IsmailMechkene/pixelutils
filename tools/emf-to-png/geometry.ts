/** a, b, c, d, e, f as in canvas and SVG: x' = ax + cy + e, y' = bx + dy + f. */
export type Matrix = readonly [number, number, number, number, number, number];

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export type PathCommand = "M" | "L" | "C" | "Z";

/** Absolute commands and numbers in one list, as in an SVG path. */
export type PathData = readonly (PathCommand | number)[];

export const identity: Matrix = [1, 0, 0, 1, 0, 0];

/** The matrix that applies `first` and then `second`. */
export function multiply(first: Matrix, second: Matrix): Matrix {
  const [a, b, c, d, e, f] = first;
  const [g, h, i, j, k, l] = second;
  return [
    a * g + b * i,
    a * h + b * j,
    c * g + d * i,
    c * h + d * j,
    e * g + f * i + k,
    e * h + f * j + l,
  ];
}

export function invert(matrix: Matrix): Matrix | undefined {
  const [a, b, c, d, e, f] = matrix;
  const determinant = a * d - b * c;
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-20) {
    return undefined;
  }
  return [
    d / determinant,
    -b / determinant,
    -c / determinant,
    a / determinant,
    (c * f - d * e) / determinant,
    (b * e - a * f) / determinant,
  ];
}

export function transform(matrix: Matrix, x: number, y: number): Point {
  return {
    x: matrix[0] * x + matrix[2] * y + matrix[4],
    y: matrix[1] * x + matrix[3] * y + matrix[5],
  };
}

/** How much the matrix enlarges on average. */
export function getScale(matrix: Matrix): number {
  return Math.sqrt(Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]));
}

/** Whether circles stay circles, so a pen keeps the same width all round. */
export function isUniform(matrix: Matrix): boolean {
  const first = Math.hypot(matrix[0], matrix[1]);
  const second = Math.hypot(matrix[2], matrix[3]);
  const skew = matrix[0] * matrix[2] + matrix[1] * matrix[3];
  const tolerance = 0.05 * Math.max(first, second);
  return (
    Math.abs(first - second) <= tolerance &&
    Math.abs(skew) <= tolerance * Math.max(first, second)
  );
}

export function transformPath(path: PathData, matrix: Matrix): PathData {
  const output: (PathCommand | number)[] = [];
  for (let index = 0; index < path.length; index += 1) {
    const item = path[index];
    if (typeof item === "string") {
      output.push(item);
      continue;
    }
    const point = transform(matrix, item, path[index + 1] as number);
    output.push(point.x, point.y);
    index += 1;
  }
  return output;
}

export function rectPath(
  left: number,
  top: number,
  right: number,
  bottom: number,
): PathData {
  return [
    "M",
    left,
    top,
    "L",
    right,
    top,
    "L",
    right,
    bottom,
    "L",
    left,
    bottom,
    "Z",
  ];
}

/** The smallest box around the points of a path, including control points. */
export function getPathBox(path: PathData): Box | undefined {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (let index = 0; index < path.length; index += 1) {
    const x = path[index];
    if (typeof x === "string") continue;
    const y = path[(index += 1)] as number;
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    if (y > bottom) bottom = y;
  }
  return left <= right && top <= bottom
    ? { x: left, y: top, width: right - left, height: bottom - top }
    : undefined;
}

/**
 * Bezier commands for part of an ellipse. Angles are in radians and grow from
 * the x axis towards the y axis. The first point is not included.
 */
export function arcCurves(
  centerX: number,
  centerY: number,
  radiusX: number,
  radiusY: number,
  start: number,
  sweep: number,
): PathData {
  const output: (PathCommand | number)[] = [];
  const count = Math.max(1, Math.ceil(Math.abs(sweep) / (Math.PI / 2) - 1e-6));
  const step = sweep / count;
  const handle = (4 / 3) * Math.tan(step / 4);
  for (let index = 0; index < count; index += 1) {
    const from = start + step * index;
    const to = from + step;
    output.push(
      "C",
      centerX + radiusX * (Math.cos(from) - handle * Math.sin(from)),
      centerY + radiusY * (Math.sin(from) + handle * Math.cos(from)),
      centerX + radiusX * (Math.cos(to) + handle * Math.sin(to)),
      centerY + radiusY * (Math.sin(to) - handle * Math.cos(to)),
      centerX + radiusX * Math.cos(to),
      centerY + radiusY * Math.sin(to),
    );
  }
  return output;
}

export function ellipsePath(
  left: number,
  top: number,
  right: number,
  bottom: number,
): PathData {
  const centerX = (left + right) / 2;
  const centerY = (top + bottom) / 2;
  const radiusX = (right - left) / 2;
  const radiusY = (bottom - top) / 2;
  return [
    "M",
    centerX + radiusX,
    centerY,
    ...arcCurves(centerX, centerY, radiusX, radiusY, 0, Math.PI * 2),
    "Z",
  ];
}

export function roundedRectPath(
  left: number,
  top: number,
  right: number,
  bottom: number,
  cornerWidth: number,
  cornerHeight: number,
): PathData {
  const x1 = Math.min(left, right);
  const x2 = Math.max(left, right);
  const y1 = Math.min(top, bottom);
  const y2 = Math.max(top, bottom);
  const rx = Math.min(Math.abs(cornerWidth) / 2, (x2 - x1) / 2);
  const ry = Math.min(Math.abs(cornerHeight) / 2, (y2 - y1) / 2);
  const quarter = Math.PI / 2;
  return [
    "M",
    x2 - rx,
    y1,
    ...arcCurves(x2 - rx, y1 + ry, rx, ry, -quarter, quarter),
    "L",
    x2,
    y2 - ry,
    ...arcCurves(x2 - rx, y2 - ry, rx, ry, 0, quarter),
    "L",
    x1 + rx,
    y2,
    ...arcCurves(x1 + rx, y2 - ry, rx, ry, quarter, quarter),
    "L",
    x1,
    y1 + ry,
    ...arcCurves(x1 + rx, y1 + ry, rx, ry, 2 * quarter, quarter),
    "Z",
  ];
}
