import { fullPage, type PageArea } from "./geometry";

/** A rendered page: one brightness value (0 is black) per pixel. */
export interface GreyImage {
  readonly data: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly pixelsPerMillimetre: number;
}

export interface LabelDetection {
  /** One area for each label, from top to bottom. Empty for a blank page. */
  readonly areas: readonly PageArea[];
  /** False when the result is only the best guess. */
  readonly certain: boolean;
}

/** Pixel edges: right and bottom are not part of the area. */
interface PixelBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

interface Candidate extends PixelBox {
  readonly score: number;
  readonly hasFrame: boolean;
  readonly hasBarcode: boolean;
}

interface Segment {
  /** Position across the line. */
  readonly from: number;
  readonly to: number;
  /** Extent along the line. */
  readonly start: number;
  readonly end: number;
}

// Most labels are 4 x 6 in or 100 x 150 mm, and some up to 100 x 200 mm. A
// shape within these limits is as good as any other.
const labelRatio = [1.35, 2] as const;
const labelArea = [12_500, 21_500] as const;
const minLabelSide = 45;
const maxLabels = 8;
const maxSegments = 400;

const faintInk = 215;
const clearInk = 200;
const barInk = 128;

/** Swaps rows and columns, so that one scan serves both directions. */
function transpose({ data, width, height, ...rest }: GreyImage): GreyImage {
  const turned = new Uint8Array(data.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      turned[x * height + y] = data[y * width + x];
    }
  }
  return { ...rest, data: turned, width: height, height: width };
}

/** Long straight lines, also dashed ones, from left to right. */
function findLines(image: GreyImage): Segment[] {
  const { data, width, height, pixelsPerMillimetre: scale } = image;
  const maxGap = 3 * scale;
  const minLength = minLabelSide * scale;
  const tolerance = 2 * scale;
  const segments: Segment[] = [];
  let open: Segment[] = [];
  for (let y = 0; y < height; y += 1) {
    const found: { start: number; end: number }[] = [];
    let start = -1;
    let last = 0;
    let ink = 0;
    const close = () => {
      const length = last + 1 - start;
      // Lines of text are long too, but have more white than ink.
      if (start >= 0 && length >= minLength && ink >= length * 0.45) {
        found.push({ start, end: last + 1 });
      }
      start = -1;
    };
    for (let x = 0, index = y * width; x < width; x += 1, index += 1) {
      if (data[index] >= faintInk) continue;
      if (start >= 0 && x - last > maxGap) close();
      if (start < 0) {
        start = x;
        ink = 0;
      }
      last = x;
      ink += 1;
    }
    close();
    const next: Segment[] = [];
    const continued = new Set<Segment>();
    for (const line of found) {
      const above = open.find(
        (item) =>
          Math.abs(item.start - line.start) <= tolerance &&
          Math.abs(item.end - line.end) <= tolerance,
      );
      if (above) continued.add(above);
      next.push({
        from: above?.from ?? y,
        to: y + 1,
        start: Math.min(above?.start ?? line.start, line.start),
        end: Math.max(above?.end ?? line.end, line.end),
      });
    }
    segments.push(...open.filter((item) => !continued.has(item)));
    open = next;
  }
  segments.push(...open);
  return segments
    .sort((a, b) => b.end - b.start - (a.end - a.start))
    .slice(0, maxSegments);
}

/** Rectangles made of four long lines. */
function findFrames(
  rows: readonly Segment[],
  columns: readonly Segment[],
  scale: number,
): PixelBox[] {
  const tolerance = 4 * scale;
  const minSide = minLabelSide * scale;
  const ordered = [...rows].sort((a, b) => a.from - b.from);
  const frames: PixelBox[] = [];
  const findSide = (position: number, top: number, bottom: number) =>
    columns.find(
      (line) =>
        line.from <= position + tolerance &&
        line.to >= position - tolerance &&
        line.start <= top + tolerance &&
        line.end >= bottom - tolerance,
    );
  ordered.forEach((top, index) => {
    for (const bottom of ordered.slice(index + 1)) {
      if (
        bottom.to - top.from < minSide ||
        Math.abs(top.start - bottom.start) > tolerance ||
        Math.abs(top.end - bottom.end) > tolerance
      ) {
        continue;
      }
      const left = findSide(top.start, top.from, bottom.to);
      const right = left && findSide(top.end, top.from, bottom.to);
      if (!left || !right) continue;
      frames.push({
        left: Math.min(left.from, top.start),
        right: Math.max(right.to, top.end),
        top: top.from,
        bottom: bottom.to,
      });
    }
  });
  return frames;
}

/** Centres of bar codes whose bars stand upright in this image. */
function findBarcodes(image: GreyImage) {
  const { data, width, height, pixelsPerMillimetre: scale } = image;
  const barHeight = Math.round(6 * scale);
  const step = Math.round(3 * scale);
  const minWidth = 20 * scale;
  const maxQuiet = 4 * scale;
  const spots: { readonly x: number; readonly y: number }[] = [];
  const dark = new Uint16Array(width);
  for (let top = 0; top + barHeight <= height; top += step) {
    dark.fill(0);
    for (let y = top; y < top + barHeight; y += 1) {
      for (let x = 0, index = y * width; x < width; x += 1, index += 1) {
        if (data[index] < barInk) dark[x] += 1;
      }
    }
    let start = -1;
    let changes = 0;
    let lastDark = 0;
    let mixed = 0;
    let previous = false;
    const close = () => {
      const length = lastDark - start;
      if (
        start >= 0 &&
        changes >= 30 &&
        length >= minWidth &&
        // Lines of text look like very wide bars from the side.
        length <= changes * 1.4 * scale
      ) {
        spots.push({ x: (start + lastDark) / 2, y: top + barHeight / 2 });
      }
      start = -1;
      changes = 0;
      previous = false;
    };
    for (let x = 0; x < width; x += 1) {
      const share = dark[x] / barHeight;
      if (share > 0.1 && share < 0.9) {
        // Text and pictures: the column is neither a bar nor a gap.
        mixed += 1;
        if (mixed > 2) close();
        continue;
      }
      mixed = 0;
      const isBar = share >= 0.9;
      if (isBar) {
        if (start < 0) start = x;
        lastDark = x;
      } else if (start >= 0 && x - lastDark > maxQuiet) {
        close();
      }
      if (start >= 0 && isBar !== previous) changes += 1;
      previous = isBar;
    }
    close();
  }
  return spots;
}

/** Marks every square millimetre with ink, without lines across the page. */
function createInkGrid(
  image: GreyImage,
  rows: readonly Segment[],
  columns: readonly Segment[],
) {
  const { data, width, height, pixelsPerMillimetre: scale } = image;
  const isDivider = (line: Segment, length: number) =>
    line.end - line.start >= length * 0.85 &&
    line.to - line.from <= 1.5 * scale;
  const skippedRows = new Uint8Array(height);
  const skippedColumns = new Uint8Array(width);
  for (const line of rows) {
    if (isDivider(line, width)) skippedRows.fill(1, line.from, line.to);
  }
  for (const line of columns) {
    if (isDivider(line, height)) skippedColumns.fill(1, line.from, line.to);
  }
  const gridWidth = Math.ceil(width / scale);
  const gridHeight = Math.ceil(height / scale);
  const cells = new Uint8Array(gridWidth * gridHeight);
  for (let y = 0; y < height; y += 1) {
    if (skippedRows[y]) continue;
    const row = Math.floor(y / scale) * gridWidth;
    for (let x = 0, index = y * width; x < width; x += 1, index += 1) {
      if (data[index] < clearInk && !skippedColumns[x]) {
        cells[row + Math.floor(x / scale)] = 1;
      }
    }
  }
  return { cells, width: gridWidth, height: gridHeight };
}

type InkGrid = ReturnType<typeof createInkGrid>;

function growCells({ cells, width, height }: InkGrid, radius: number) {
  const pass = (source: Uint8Array, horizontal: boolean) => {
    const result = new Uint8Array(source.length);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (!source[y * width + x]) continue;
        const position = horizontal ? x : y;
        const limit = (horizontal ? width : height) - 1;
        const to = Math.min(limit, position + radius);
        for (let at = Math.max(0, position - radius); at <= to; at += 1) {
          result[horizontal ? y * width + at : at * width + x] = 1;
        }
      }
    }
    return result;
  };
  return pass(pass(cells, true), false);
}

/** Joins boxes until all of them are more than `gap` apart. */
function joinBoxes(boxes: readonly PixelBox[], gap: number): PixelBox[] {
  let result = [...boxes];
  for (let changed = true; changed;) {
    changed = false;
    const next: PixelBox[] = [];
    for (const box of result) {
      const index = next.findIndex(
        (other) =>
          box.left - gap <= other.right &&
          other.left <= box.right + gap &&
          box.top - gap <= other.bottom &&
          other.top <= box.bottom + gap,
      );
      if (index < 0) {
        next.push(box);
        continue;
      }
      const other = next[index];
      next[index] = {
        left: Math.min(box.left, other.left),
        top: Math.min(box.top, other.top),
        right: Math.max(box.right, other.right),
        bottom: Math.max(box.bottom, other.bottom),
      };
      changed = true;
    }
    result = next;
  }
  return result;
}

/** Groups of ink with no more than `gap` millimetres of white inside. */
function findBlocks(grid: InkGrid, gap: number, scale: number): PixelBox[] {
  const { cells, width, height } = grid;
  const grown = growCells(grid, Math.round(gap / 2));
  const blocks: PixelBox[] = [];
  const stack: number[] = [];
  for (let first = 0; first < grown.length; first += 1) {
    if (!grown[first]) continue;
    let left = width;
    let top = height;
    let right = -1;
    let bottom = -1;
    grown[first] = 0;
    stack.push(first);
    while (stack.length > 0) {
      const cell = stack.pop() as number;
      const x = cell % width;
      const y = (cell - x) / width;
      if (cells[cell]) {
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = Math.max(bottom, y);
      }
      const neighbours = [
        x > 0 ? cell - 1 : -1,
        x < width - 1 ? cell + 1 : -1,
        cell - width,
        y < height - 1 ? cell + width : -1,
      ];
      for (const next of neighbours) {
        if (next >= 0 && grown[next]) {
          grown[next] = 0;
          stack.push(next);
        }
      }
    }
    if (right >= 0) {
      blocks.push({
        left: left * scale,
        top: top * scale,
        right: (right + 1) * scale,
        bottom: (bottom + 1) * scale,
      });
    }
  }
  return blocks;
}

/** How far a value is outside its limits, on a scale that fits proportions. */
function getExcess(value: number, [low, high]: readonly [number, number]) {
  return Math.max(0, Math.log(low / value), Math.log(value / high));
}

function scoreShape(box: PixelBox, scale: number) {
  const width = (box.right - box.left) / scale;
  const height = (box.bottom - box.top) / scale;
  if (Math.min(width, height) < minLabelSide) return 0;
  const ratio = Math.max(width, height) / Math.min(width, height);
  const shape = Math.exp(-1.5 * getExcess(ratio, labelRatio));
  const size = Math.exp(-0.6 * getExcess(width * height, labelArea));
  return shape * size;
}

function overlaps(a: PixelBox, b: PixelBox) {
  return (
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
  );
}

function toArea(
  box: PixelBox,
  { width, height, pixelsPerMillimetre }: GreyImage,
  padding: number,
): PageArea {
  const extra = padding * pixelsPerMillimetre;
  const left = Math.max(0, box.left - extra) / width;
  const top = Math.max(0, box.top - extra) / height;
  return {
    x: left,
    y: top,
    width: Math.min(1, (box.right + extra) / width) - left,
    height: Math.min(1, (box.bottom + extra) / height) - top,
  };
}

/**
 * Finds the shipping labels on a page. Frames and separate blocks of ink are
 * compared by size, shape, and whether they contain a bar code.
 */
export function detectLabels(image: GreyImage): LabelDetection {
  const { width, height, pixelsPerMillimetre: scale } = image;
  const turned = transpose(image);
  const rows = findLines(image);
  const columns = findLines(turned);
  const grid = createInkGrid(image, rows, columns);
  let blocks = findBlocks(grid, 3, scale);
  const [everything] = joinBoxes(blocks, width + height);
  if (!everything) return { areas: [], certain: false };

  // The page is a label already, so nothing around it can be cut off.
  const pageSides = [width / scale, height / scale].sort((a, b) => a - b);
  if (pageSides[0] <= 125 && pageSides[1] <= 185) {
    return { areas: [fullPage], certain: true };
  }

  const barcodes = [
    ...findBarcodes(image),
    ...findBarcodes(turned).map(({ x, y }) => ({ x: y, y: x })),
  ];
  const candidates: Candidate[] = [];
  const add = (box: PixelBox, bonus: number, hasFrame = false) => {
    const hasBarcode = barcodes.some(
      ({ x, y }) =>
        x > box.left && x < box.right && y > box.top && y < box.bottom,
    );
    const score = scoreShape(box, scale) * bonus * (hasBarcode ? 1.6 : 1);
    if (score > 0) candidates.push({ ...box, score, hasFrame, hasBarcode });
  };
  for (const frame of findFrames(rows, columns, scale)) {
    add(frame, 1.15, true);
  }
  for (const gap of [3, 5, 8, 12]) {
    // Wider gaps come later and win a tie: rather too much than cut off.
    blocks = joinBoxes(blocks, gap * scale);
    for (const block of blocks) add(block, 1 + gap / 100);
  }
  candidates.sort((a, b) => b.score - a.score);

  const [best] = candidates;
  const areaOf = (box: PixelBox) =>
    (box.right - box.left) * (box.bottom - box.top);
  if (!best || best.score < 0.6) {
    return { areas: [toArea(everything, image, 2)], certain: false };
  }
  const chosen: Candidate[] = [];
  for (const candidate of candidates) {
    const ratio = areaOf(candidate) / areaOf(best);
    if (
      chosen.length < maxLabels &&
      candidate.score >= best.score * 0.6 &&
      candidate.hasBarcode === best.hasBarcode &&
      ratio > 0.55 &&
      ratio < 1.8 &&
      !chosen.some((other) => overlaps(other, candidate))
    ) {
      chosen.push(candidate);
    }
  }
  // Without a bar code, a second block is probably the instructions.
  const labels = best.hasBarcode ? chosen : chosen.slice(0, 1);
  return {
    areas: labels
      .sort((a, b) => a.top - b.top || a.left - b.left)
      .map((label) => toArea(label, image, 1.5)),
    // Plain text can have the shape of a label, too.
    certain: best.score >= 0.75 && (best.hasBarcode || best.hasFrame),
  };
}
