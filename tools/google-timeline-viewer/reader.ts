/** Reads location files and Takeout ZIP files in small steps. */

import {
  listZipEntries,
  ZipError,
  type ZipEntry,
} from "@/lib/file-tools/zip-reader";

import {
  TimelineBuilder,
  TimelineError,
  timelineLists,
  wantedLists,
  type Timeline,
} from "./logic";
import { ElementScanner } from "./scanner";

interface Source {
  readonly name: string;
  readonly size: number;
  readonly open: () => Promise<ReadableStream<Uint8Array>>;
}

export interface OpenedTimeline {
  readonly timeline: Timeline;
  /** A file ended too early or had entries that could not be read. */
  readonly damaged: boolean;
}

const stepMs = 40;
/** Files next to the timeline that hold settings and corrections. */
const otherFiles =
  /(settings|tombstones|timeline edits|encrypted)[^/]*\.json$/i;

function describeZipProblem({ problem }: ZipError, name: string) {
  return problem === "unsupported"
    ? `${name} is locked with a password. Unpack it on your device first and choose the JSON file.`
    : `${name} is damaged or cut off. Download it again.`;
}

async function openEntry(file: File, entry: ZipEntry) {
  if (entry.encrypted || (entry.method !== 0 && entry.method !== 8)) {
    throw new ZipError("unsupported");
  }
  const head = new DataView(
    await file.slice(entry.headerOffset, entry.headerOffset + 30).arrayBuffer(),
  );
  if (head.byteLength < 30) throw new ZipError("damaged");
  const start =
    entry.headerOffset +
    30 +
    head.getUint16(26, true) +
    head.getUint16(28, true);
  const packed = file.slice(start, start + entry.compressedSize).stream();
  return entry.method === 0
    ? packed
    : packed.pipeThrough(new DecompressionStream("deflate-raw"));
}

async function listSources(file: File): Promise<Source[]> {
  const start = new Uint8Array(await file.slice(0, 5).arrayBuffer());
  const signature = String.fromCharCode(...start);
  if (signature.startsWith("%PDF")) {
    throw new TimelineError(`${file.name} is a PDF, not a location export.`);
  }
  if (!signature.startsWith("PK")) {
    return [
      { name: file.name, size: file.size, open: async () => file.stream() },
    ];
  }
  const entries = (await listZipEntries(file)).filter(
    ({ name, size }) =>
      size > 0 && /\.json$/i.test(name) && !otherFiles.test(name),
  );
  if (entries.length === 0) {
    throw new TimelineError(
      `There is no JSON file in ${file.name}. In Google Takeout, choose Location History or Timeline and the format JSON.`,
    );
  }
  return entries.map((entry) => ({
    name: entry.name,
    size: entry.size,
    open: () => openEntry(file, entry),
  }));
}

export async function openTimeline(
  files: readonly File[],
  onProgress: (percent: number) => void,
  isCancelled: () => boolean,
): Promise<OpenedTimeline> {
  const sources: Source[] = [];
  for (const file of files) {
    try {
      sources.push(...(await listSources(file)));
    } catch (error) {
      if (!(error instanceof ZipError)) throw error;
      throw new TimelineError(describeZipProblem(error, file.name));
    }
  }
  // The months of an old Takeout are small and better than its one large file
  // of raw positions, so they come first.
  sources.sort((a, b) => a.size - b.size);

  const builder = new TimelineBuilder(
    (time) => -new Date(time).getTimezoneOffset(),
  );
  const total = sources.reduce((sum, { size }) => sum + size, 0) || 1;
  const lists = new Set<string>();
  let read = 0;
  let damaged = false;
  let looksLikeJson = false;
  let lastPause = performance.now();

  for (const source of sources) {
    const hadItems = builder.hasItems;
    const scanner = new ElementScanner(wantedLists, (list, json) => {
      if (!hadItems || list !== timelineLists.records) builder.add(list, json);
    });
    let done = false;
    let own = 0;
    try {
      const reader = (await source.open()).getReader();
      while (!done) {
        const step = await reader.read();
        if (step.done) break;
        scanner.push(step.value);
        own += step.value.length;
        done =
          (scanner.started && !scanner.looksLikeJson) ||
          (hadItems && scanner.lists.has(timelineLists.records));
        if (performance.now() - lastPause > stepMs) {
          onProgress(Math.min(99, ((read + own) / total) * 100));
          // Lets the page draw and react.
          await new Promise((resolve) => setTimeout(resolve));
          lastPause = performance.now();
          if (isCancelled()) done = true;
        }
      }
      if (done) await reader.cancel().catch(() => undefined);
    } catch (error) {
      if (error instanceof ZipError) {
        throw new TimelineError(describeZipProblem(error, source.name));
      }
      if (error instanceof DOMException) throw error;
      // Unpacking stopped at damaged data. What came before it is kept.
      damaged = true;
    }
    if (isCancelled()) break;
    if (!done && scanner.looksLikeJson && !scanner.isComplete) damaged = true;
    looksLikeJson ||= scanner.looksLikeJson;
    for (const list of scanner.lists) lists.add(list);
    read += source.size;
  }

  const timeline = builder.finish();
  if (!isCancelled() && timeline.days.length === 0) {
    throw new TimelineError(
      getEmptyMessage({ looksLikeJson, damaged, lists, total }),
    );
  }
  return { timeline, damaged: damaged || builder.damaged > 0 };
}

function getEmptyMessage({
  looksLikeJson,
  damaged,
  lists,
  total,
}: {
  looksLikeJson: boolean;
  damaged: boolean;
  lists: ReadonlySet<string>;
  total: number;
}) {
  if (total <= 1) return "This file is empty. Export your Timeline again.";
  if (!looksLikeJson) {
    return "This is not a JSON file. Choose Timeline.json, location-history.json or the ZIP from Google Takeout.";
  }
  if (damaged) {
    return "This file is cut off before the first visit or trip. Export or copy it again.";
  }
  if (lists.has("timelineEdits")) {
    return "This file holds only your corrections. Choose Records.json or the files in the folder Semantic Location History instead.";
  }
  if ([...wantedLists].some((list) => lists.has(list))) {
    return "This export has the right format, but there are no visits, trips or positions in it. Check in Google Maps that your Timeline is not empty.";
  }
  return "This JSON file does not come from Google Maps Timeline. Look for Timeline.json, location-history.json or the ZIP from Google Takeout.";
}
