/** An affine transform in the order PDF uses: [a b c d e f]. */
export type Matrix = readonly [number, number, number, number, number, number];

export type QuarterTurn = 0 | 90 | 180 | 270;

export interface Box {
  readonly left: number;
  readonly bottom: number;
  readonly right: number;
  readonly top: number;
}

/** A rectangle in fractions of the page as people see it, from the top left. */
export interface PageArea {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface PageGeometry {
  /** The visible part of the page in the page's own coordinates. */
  readonly box: Box;
  readonly rotation: QuarterTurn;
  /** Size of one page unit in points. Large plans use more than 1. */
  readonly unit: number;
}

export const pointsPerMillimetre = 72 / 25.4;
export const fullPage: PageArea = { x: 0, y: 0, width: 1, height: 1 };

/** Applies `first`, then `second`. */
export function combine(first: Matrix, second: Matrix): Matrix {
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

export function transformPoint(matrix: Matrix, x: number, y: number) {
  const [a, b, c, d, e, f] = matrix;
  return [a * x + c * y + e, b * x + d * y + f] as const;
}

export function transformBox(matrix: Matrix, box: Box): Box {
  const corners = [
    transformPoint(matrix, box.left, box.bottom),
    transformPoint(matrix, box.right, box.bottom),
    transformPoint(matrix, box.left, box.top),
    transformPoint(matrix, box.right, box.top),
  ];
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  return {
    left: Math.min(...xs),
    bottom: Math.min(...ys),
    right: Math.max(...xs),
    top: Math.max(...ys),
  };
}

export function toQuarterTurn(degrees: number): QuarterTurn {
  const turns = Math.round(degrees / 90) % 4;
  return (((turns + 4) % 4) * 90 || 0) as QuarterTurn;
}

/** Turns a box clockwise and moves its bottom left corner to the origin. */
export function turnBox(box: Box, turn: QuarterTurn): Matrix {
  switch (turn) {
    case 90:
      return [0, -1, 1, 0, -box.bottom, box.right];
    case 180:
      return [-1, 0, 0, -1, box.right, box.top];
    case 270:
      return [0, 1, -1, 0, box.top, -box.left];
    default:
      return [1, 0, 0, 1, -box.left, -box.bottom];
  }
}

/** From page coordinates to the page as shown, in points, y pointing up. */
export function getDisplayMatrix({ box, rotation, unit }: PageGeometry) {
  return combine(turnBox(box, rotation), [unit, 0, 0, unit, 0, 0]);
}

/** The size of the page as shown, in points. */
export function getDisplaySize({ box, rotation, unit }: PageGeometry) {
  const width = (box.right - box.left) * unit;
  const height = (box.top - box.bottom) * unit;
  return rotation % 180 === 0
    ? { width, height }
    : { width: height, height: width };
}

/** The same area in points, measured from the bottom left. */
export function areaToBox(
  area: PageArea,
  size: { readonly width: number; readonly height: number },
): Box {
  return {
    left: area.x * size.width,
    right: (area.x + area.width) * size.width,
    top: (1 - area.y) * size.height,
    bottom: (1 - area.y - area.height) * size.height,
  };
}
