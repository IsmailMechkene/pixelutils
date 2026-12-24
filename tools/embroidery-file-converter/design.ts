import type { Thread } from "./threads";

/** Files store positions in units of 0.1 mm. */
export const unitsPerMm = 10;

// Far beyond real designs. They keep a crafted file from filling the memory.
const maxNeedlePoints = 3_000_000;
const maxDesignUnits = 20_000;
// What a machine can sew at once, in units.
const longestNormalStitch = 127;
/** A split stitch longer than 30 mm is really a move. */
const longestJoinedStitch = 300;

export class EmbroideryFileError extends Error {}

/** How the thread gets from the needle point before to this one. */
export const link = {
  /** Sewn. */
  sew: 0,
  /** The frame moves without sewing and the thread is not cut. */
  jump: 1,
  /** The thread is cut first. */
  trim: 2,
  /** The first point of a new thread. */
  color: 3,
} as const;

/** Stitches between two thread changes. `end` is not included. */
export interface ThreadBlock extends Thread {
  readonly start: number;
  readonly end: number;
}

/**
 * A design as the places where the needle goes through the fabric. Every
 * format says how to travel in its own way, so travel is not kept literally:
 * each writer adds the moves its machines need. x grows to the right and y
 * grows down, and the middle of the design is at 0, 0.
 */
export interface Design {
  readonly x: Int32Array;
  readonly y: Int32Array;
  readonly links: Uint8Array;
  readonly blocks: readonly ThreadBlock[];
  /** False when the format stores no colors. */
  readonly hasColors: boolean;
  /** Things the visitor should know about this file. */
  readonly notes: readonly string[];
}

interface CollectorOptions {
  /**
   * Formats with short records split a long stitch into jumps and a last
   * stitch in the same direction. Joins those again.
   */
  readonly joinsLongStitches: boolean;
  /** This many jumps in a row cut the thread. */
  readonly jumpsPerTrim?: number;
  /** A jump at least this long cuts the thread. */
  readonly trimDistance?: number;
}

/** Turns the records of a file into needle points. */
export class StitchCollector {
  private readonly x: number[] = [];
  private readonly y: number[] = [];
  private readonly links: number[] = [];
  private readonly blockStarts: { start: number; thread: number }[] = [];
  private readonly notes = new Set<string>();
  private penX = 0;
  private penY = 0;
  private fromX = 0;
  private fromY = 0;
  private lastX = 0;
  private lastY = 0;
  private jumps = 0;
  private trimmed = false;
  private startsHere = false;
  private thread = 0;
  private startedThread = -1;

  constructor(private readonly options: CollectorOptions) {}

  get stitchCount() {
    return this.x.length;
  }

  get threadIndex() {
    return this.thread;
  }

  note(text: string) {
    this.notes.add(text);
  }

  /** Moves the frame. The needle stays up. */
  jump(dx: number, dy: number) {
    if (this.jumps === 0) {
      this.fromX = this.penX;
      this.fromY = this.penY;
    }
    this.jumps += 1;
    this.penX += dx;
    this.penY += dy;
    if (dx !== 0 || dy !== 0) {
      this.lastX = dx;
      this.lastY = dy;
    }
  }

  /** Sets the position before the first stitch. */
  moveOrigin(x: number, y: number) {
    this.penX = x;
    this.penY = y;
  }

  /** Sets a starting position that is itself the first needle point. */
  startAt(x: number, y: number) {
    this.moveOrigin(x, y);
    this.startsHere = true;
  }

  trim() {
    this.trimmed = true;
  }

  changeThread() {
    this.thread += 1;
  }

  stitch(dx: number, dy: number) {
    const moved =
      this.jumps > 0 && (this.penX !== this.fromX || this.penY !== this.fromY);
    const sews = dx !== 0 || dy !== 0;
    const continues =
      this.options.joinsLongStitches &&
      moved &&
      sews &&
      this.continuesJump(dx, dy);
    // Some programs land a jump on the first needle point and store the next
    // point straight after it, without a stitch for the landing itself.
    if (moved && sews && !continues) this.push(this.getLink(true, false));
    // A first move longer than any normal stitch only leads to the design.
    else if (this.startsHere && sews && !this.jumps) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) <= longestNormalStitch) {
        this.push(link.color);
      }
    }
    this.startsHere = false;
    this.penX += dx;
    this.penY += dy;
    this.push(this.getLink(moved, continues));
  }

  private continuesJump(dx: number, dy: number) {
    const length = Math.hypot(this.lastX, this.lastY);
    return (
      this.lastX * dx + this.lastY * dy > 0 &&
      Math.abs(this.lastX * dy - this.lastY * dx) <= 1.5 * length
    );
  }

  private getLink(moved: boolean, continues: boolean) {
    if (this.startedThread !== this.thread) return link.color;
    if (this.trimmed) return link.trim;
    if (this.jumps === 0) return link.sew;
    const { jumpsPerTrim = Infinity, trimDistance = Infinity } = this.options;
    const distance = Math.max(
      Math.abs(this.penX - this.fromX),
      Math.abs(this.penY - this.fromY),
    );
    // Nobody sews a stitch this long, so it only moves to another place.
    const isStitch = continues && distance <= longestJoinedStitch;
    if (this.jumps >= jumpsPerTrim || (distance >= trimDistance && !isStitch)) {
      return link.trim;
    }
    return isStitch || !moved ? link.sew : link.jump;
  }

  private push(kind: number) {
    if (this.x.length >= maxNeedlePoints) {
      throw new EmbroideryFileError(
        "This file holds more stitches than this tool can handle.",
      );
    }
    if (kind === link.color) {
      this.blockStarts.push({ start: this.x.length, thread: this.thread });
      this.startedThread = this.thread;
    }
    this.x.push(this.penX);
    this.y.push(this.penY);
    this.links.push(kind);
    this.jumps = 0;
    this.trimmed = false;
  }

  /** `getThread` receives the number of thread changes before the block. */
  finish(getThread: ((index: number) => Thread) | undefined): Design {
    const count = this.x.length;
    if (count < 2) {
      throw new EmbroideryFileError(
        "This file contains no stitches. It may be empty or damaged. Export or download it again.",
      );
    }
    const x = Int32Array.from(this.x);
    const y = Int32Array.from(this.y);
    const { left, right, top, bottom } = measure(x, y);
    if (right - left > maxDesignUnits || bottom - top > maxDesignUnits) {
      throw new EmbroideryFileError(
        "The stitches in this file run far outside any hoop, so it is damaged or not an embroidery file. Export or download it again.",
      );
    }
    const centerX = Math.round((left + right) / 2);
    const centerY = Math.round((top + bottom) / 2);
    for (let index = 0; index < count; index += 1) {
      x[index]! -= centerX;
      y[index]! -= centerY;
    }
    return {
      x,
      y,
      links: Uint8Array.from(this.links),
      blocks: this.blockStarts.map(({ start, thread }, index) => ({
        ...(getThread?.(thread) ?? getPreviewThread(index)),
        start,
        end: this.blockStarts[index + 1]?.start ?? count,
      })),
      hasColors: getThread !== undefined,
      notes: [...this.notes],
    };
  }
}

// Clearly different colors for formats that store none.
const previewColors =
  "d62839 1d4e89 2a9d4e f2a541 7b2d8b 22a7b8 e76f91 6b4226 8fb339 3d3d3d".split(
    " ",
  );

function getPreviewThread(index: number): Thread {
  return { color: `#${previewColors[index % previewColors.length]}`, name: "" };
}

export function measure(x: Int32Array, y: Int32Array) {
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (let index = 0; index < x.length; index += 1) {
    const pointX = x[index]!;
    const pointY = y[index]!;
    if (pointX < left) left = pointX;
    if (pointX > right) right = pointX;
    if (pointY < top) top = pointY;
    if (pointY > bottom) bottom = pointY;
  }
  return { left, right, top, bottom };
}

export interface DesignSummary {
  /** In units of 0.1 mm. */
  readonly width: number;
  readonly height: number;
  readonly stitches: number;
  readonly colorChanges: number;
  readonly trims: number;
  /** Moves without sewing inside one color, with or without a cut. */
  readonly jumps: number;
}

export function summarize(design: Design): DesignSummary {
  const { left, right, top, bottom } = measure(design.x, design.y);
  let trims = 0;
  let jumps = 0;
  design.links.forEach((kind) => {
    if (kind === link.trim) trims += 1;
    if (kind === link.trim || kind === link.jump) jumps += 1;
  });
  return {
    width: right - left,
    height: bottom - top,
    stitches: design.x.length,
    colorChanges: design.blocks.length - 1,
    trims,
    jumps,
  };
}

export function recolor(design: Design, colors: readonly string[]): Design {
  return {
    ...design,
    blocks: design.blocks.map((block, index) => ({
      ...block,
      color: colors[index] ?? block.color,
    })),
  };
}

// The sewing fields of common hoops in mm. The frame around them is larger.
const hoops = [
  { size: [100, 100], inches: "4 x 4" },
  { size: [130, 180], inches: "5 x 7" },
  { size: [160, 260], inches: "6 x 10" },
  { size: [200, 200], inches: "8 x 8" },
  { size: [200, 300], inches: "8 x 12" },
] as const;

export interface HoopFit {
  readonly label: string;
  readonly fit: "yes" | "turned" | "no";
}

export function checkHoops(width: number, height: number): HoopFit[] {
  return hoops.map(({ size: [short, long], inches }) => {
    const fits = (across: number, down: number) =>
      width <= across * unitsPerMm && height <= down * unitsPerMm;
    return {
      label: `${short} x ${long} mm (${inches} in)`,
      fit: fits(short, long) ? "yes" : fits(long, short) ? "turned" : "no",
    };
  });
}
