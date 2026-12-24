import { link, measure, type Design } from "./design";

export interface Drawing {
  /** Canvas pixels for each unit of 0.1 mm. */
  readonly scale: number;
  /** Empty border in canvas pixels. */
  readonly margin: number;
  /** Any CSS color. */
  readonly background: string;
}

export function getDrawingSize(
  design: Design,
  { scale, margin }: Pick<Drawing, "scale" | "margin">,
) {
  const { left, right, top, bottom } = measure(design.x, design.y);
  return {
    width: Math.max(1, Math.round((right - left) * scale + 2 * margin)),
    height: Math.max(1, Math.round((bottom - top) * scale + 2 * margin)),
  };
}

// Common embroidery thread is about 0.4 mm wide.
const threadWidth = 4;
const stitchesPerStroke = 400;
const maxBlockingMs = 12;

function darken(color: string) {
  const value = Number.parseInt(color.slice(1), 16);
  const channels = [value >> 16, (value >> 8) & 255, value & 255];
  return `rgb(${channels.map((channel) => Math.round(channel * 0.62)).join(" ")})`;
}

/**
 * Draws the design on a new canvas, in slices, so that the page keeps
 * responding with 100,000 stitches and more. Gives undefined when aborted.
 */
export async function drawDesign(
  design: Design,
  drawing: Drawing,
  signal?: AbortSignal,
): Promise<HTMLCanvasElement | undefined> {
  const canvas = document.createElement("canvas");
  const { width, height } = getDrawingSize(design, drawing);
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return undefined;
  context.fillStyle = drawing.background;
  context.fillRect(0, 0, width, height);
  context.lineCap = "round";
  context.lineJoin = "round";

  const { left, top } = measure(design.x, design.y);
  const x = (index: number) =>
    (design.x[index]! - left) * drawing.scale + drawing.margin;
  const y = (index: number) =>
    (design.y[index]! - top) * drawing.scale + drawing.margin;
  const fullWidth = Math.max(1, threadWidth * drawing.scale);
  // With enough room, a darker edge lets single stitches stand out.
  const showsThreads = fullWidth >= 3;

  let sliceStart = performance.now();
  for (const block of design.blocks) {
    const edge = darken(block.color);
    for (
      let start = block.start;
      start < block.end;
      start += stitchesPerStroke
    ) {
      const end = Math.min(block.end, start + stitchesPerStroke);
      context.beginPath();
      // A slice goes on where the one before it stopped.
      if (start > block.start) context.moveTo(x(start - 1), y(start - 1));
      for (let index = start; index < end; index += 1) {
        if (design.links[index] === link.sew) {
          context.lineTo(x(index), y(index));
        } else context.moveTo(x(index), y(index));
      }
      context.lineWidth = fullWidth;
      context.strokeStyle = showsThreads ? edge : block.color;
      context.stroke();
      if (showsThreads) {
        context.lineWidth = fullWidth * 0.6;
        context.strokeStyle = block.color;
        context.stroke();
      }
      if (performance.now() - sliceStart < maxBlockingMs) continue;
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (signal?.aborted) return undefined;
      sliceStart = performance.now();
    }
  }
  return signal?.aborted ? undefined : canvas;
}
