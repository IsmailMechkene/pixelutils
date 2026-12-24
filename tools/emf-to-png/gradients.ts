import type { Clip, Color, DrawingBuilder } from "./drawing";
import type { Point } from "./geometry";

export interface ColoredPoint extends Point {
  readonly color: Color;
}

export function mixColors(first: Color, second: Color, share: number): Color {
  const mix = (a: number, b: number) => a + (b - a) * share;
  return {
    r: mix(first.r, second.r),
    g: mix(first.g, second.g),
    b: mix(first.b, second.b),
    a: mix(first.a, second.a),
  };
}

const middle = (a: ColoredPoint, b: ColoredPoint): ColoredPoint => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
  color: mixColors(a.color, b.color, 0.5),
});

function getDifference(a: Color, b: Color) {
  return Math.max(
    Math.abs(a.r - b.r),
    Math.abs(a.g - b.g),
    Math.abs(a.b - b.b),
    Math.abs(a.a - b.a) * 255,
  );
}

/**
 * A triangle whose corners have different colours. It is split into smaller
 * ones until each has nearly one colour.
 */
export function drawTriangle(
  builder: DrawingBuilder,
  clip: Clip,
  a: ColoredPoint,
  b: ColoredPoint,
  c: ColoredPoint,
  depth = 5,
) {
  const difference = Math.max(
    getDifference(a.color, b.color),
    getDifference(b.color, c.color),
    getDifference(a.color, c.color),
  );
  if (depth > 0 && difference > 8) {
    const ab = middle(a, b);
    const bc = middle(b, c);
    const ca = middle(c, a);
    drawTriangle(builder, clip, a, ab, ca, depth - 1);
    drawTriangle(builder, clip, ab, b, bc, depth - 1);
    drawTriangle(builder, clip, ca, bc, c, depth - 1);
    drawTriangle(builder, clip, ab, bc, ca, depth - 1);
    return;
  }
  const paint = {
    type: "solid",
    color: mixColors(mixColors(a.color, b.color, 0.5), c.color, 1 / 3),
  } as const;
  builder.add({
    type: "path",
    path: ["M", a.x, a.y, "L", b.x, b.y, "L", c.x, c.y, "Z"],
    fill: paint,
    evenOdd: false,
    // A hairline of the same colour hides the seams between neighbours.
    stroke:
      paint.color.a === 1
        ? {
            paint,
            width: 0,
            dash: [],
            cap: "butt",
            join: "round",
            miterLimit: 10,
          }
        : undefined,
    clip,
    blend: "normal",
  });
}
