import { readBoxes, readBytes, viewOf, type Box, type Bytes } from "./boxes";
import {
  addSample,
  createSamples,
  maxSamples,
  type Movie,
  type Samples,
} from "./movie";

/**
 * Some recorders save a video in many small pieces, each with its own list of
 * samples (`moof`). Gathering those lists makes one ordinary index of them.
 */

interface Defaults {
  description: number;
  duration: number;
  size: number;
  flags: number;
}

function readDefaults(movie: Movie) {
  const defaults = new Map<number, Defaults>();
  const extra = readBoxes(movie.box, 8).find((box) => box.type === "mvex");
  if (!extra) return defaults;
  for (const box of readBoxes(movie.box, extra.body, extra.end)) {
    if (box.type !== "trex" || box.end - box.body < 24) continue;
    const view = viewOf(movie.box.subarray(box.body, box.end));
    defaults.set(view.getUint32(4), {
      description: view.getUint32(8),
      duration: view.getUint32(12),
      size: view.getUint32(16),
      flags: view.getUint32(20),
    });
  }
  return defaults;
}

const maxFragmentIndexBytes = 64 * 1024 * 1024;

export interface FragmentResult {
  readonly samples: ReadonlyMap<number, Samples>;
  /** Pieces whose list could be read. */
  readonly count: number;
}

export async function readFragments(
  file: Blob,
  boxes: readonly Box[],
  movie: Movie,
): Promise<FragmentResult> {
  const defaults = readDefaults(movie);
  const samples = new Map<number, Samples>();
  const clocks = new Map<number, number>();
  let count = 0;
  let total = 0;

  for (const box of boxes) {
    if (box.type !== "moof") continue;
    // A piece without its complete list ends what can be read.
    if (
      box.statedEnd > box.end ||
      box.end - box.start > maxFragmentIndexBytes
    ) {
      break;
    }
    const data = await readBytes(file, box.start, box.end);
    count += 1;
    for (const child of readBoxes(data, box.body - box.start)) {
      if (child.type !== "traf") continue;
      const parts = readBoxes(data, child.body, child.end);
      const header = parts.find((part) => part.type === "tfhd");
      if (!header || header.end - header.body < 8) continue;
      const fields = fieldReader(data, header);
      const flags = fields.next() & 0xffffff;
      const trackId = fields.next();
      const track = movie.tracks.find((item) => item.id === trackId);
      if (!track) continue;
      const base = flags & 1 ? fields.nextLong() : box.start;
      const usual = defaults.get(trackId);
      const description = (flags & 2 ? fields.next() : usual?.description) || 1;
      const duration = flags & 8 ? fields.next() : (usual?.duration ?? 0);
      const size = flags & 16 ? fields.next() : (usual?.size ?? 0);
      const sampleFlags = flags & 32 ? fields.next() : (usual?.flags ?? 0);

      let list = samples.get(trackId);
      if (!list) {
        list = createSamples();
        samples.set(trackId, list);
      }
      const clock = parts.find((part) => part.type === "tfdt");
      if (clock && clock.end - clock.body >= 8) {
        const time = fieldReader(data, clock);
        const isLong = time.next() >>> 24 === 1;
        const now = isLong ? time.nextLong() : time.next();
        const expected = clocks.get(trackId);
        // A pause in the recording: the last picture stays until it is over.
        if (expected !== undefined && now > expected && list.sizes.length) {
          list.durations[list.durations.length - 1] += now - expected;
        }
        clocks.set(trackId, now);
      }

      let offset = base;
      for (const part of parts) {
        if (part.type !== "trun" || part.end - part.body < 8) continue;
        const run = fieldReader(data, part);
        const versionAndFlags = run.next();
        const has = (flag: number) => (versionAndFlags & flag) !== 0;
        const rows = run.next();
        if (has(1)) offset = base + (run.next() | 0);
        const firstFlags = has(4) ? run.next() : undefined;
        const width =
          4 * [0x100, 0x200, 0x400, 0x800].filter((flag) => has(flag)).length;
        if (rows * width > part.end - run.position) break;
        total += rows;
        if (total > maxSamples) return { samples, count };
        for (let index = 0; index < rows; index += 1) {
          const time = has(0x100) ? run.next() : duration;
          const bytes = has(0x200) ? run.next() : size;
          const own = has(0x400) ? run.next() : undefined;
          const shift = has(0x800) ? run.next() | 0 : 0;
          const rowFlags =
            (index === 0 ? firstFlags : undefined) ?? own ?? sampleFlags;
          addSample(
            list,
            offset,
            bytes,
            time,
            shift,
            (rowFlags & 0x10000) === 0,
            description,
          );
          offset += bytes;
          clocks.set(trackId, (clocks.get(trackId) ?? 0) + time);
        }
      }
    }
  }
  return { samples, count };
}

function fieldReader(data: Bytes, box: Box) {
  const view = viewOf(data);
  return {
    position: box.body,
    next() {
      if (this.position + 4 > box.end) return 0;
      this.position += 4;
      return view.getUint32(this.position - 4);
    },
    nextLong() {
      return this.next() * 2 ** 32 + this.next();
    },
  };
}
