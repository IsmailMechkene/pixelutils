import {
  findBox,
  readBoxes,
  readText,
  rebuildBox,
  viewOf,
  type Bytes,
} from "./boxes";

/**
 * Where every picture and piece of sound of one track is. The lists run in
 * parallel. For packed (uncompressed) sound, one entry is a run of samples.
 */
export interface Samples {
  readonly offsets: number[];
  readonly sizes: number[];
  readonly durations: number[];
  /** How much later than its turn a picture is shown. */
  readonly shifts: number[];
  /** Pictures that can be shown without any earlier one. */
  readonly keys: boolean[];
  /** Which sample description applies, counted from 1. */
  readonly descriptions: number[];
  readonly packed?: PackedSound;
}

export interface PackedSound {
  /** Size of one sample as stated in the file, which QuickTime may set to 1. */
  readonly statedSize: number;
  readonly bytes: number;
  readonly duration: number;
}

export interface Track {
  readonly id: number;
  readonly kind: "video" | "sound" | "other";
  readonly timescale: number;
  /** The complete `trak` box. */
  readonly box: Bytes;
  /** Four letters such as "avc1". */
  readonly codec: string;
  /** The first sample description, a box of its own. */
  readonly description?: Bytes;
  readonly width: number;
  readonly height: number;
  readonly channels: number;
  /** The most common length of a sample, or 0 when it is not stated. */
  readonly usualDuration: number;
  readonly samples: Samples;
  /** False when the lists of samples are missing or cut off. */
  readonly isComplete: boolean;
}

export interface Movie {
  readonly box: Bytes;
  readonly timescale: number;
  readonly tracks: readonly Track[];
  /** The samples are listed in pieces throughout the file. */
  readonly isFragmented: boolean;
  readonly isEncrypted: boolean;
}

export const maxSamples = 20_000_000;

export const createSamples = (packed?: PackedSound): Samples => ({
  offsets: [],
  sizes: [],
  durations: [],
  shifts: [],
  keys: [],
  descriptions: [],
  packed,
});

export function addSample(
  samples: Samples,
  offset: number,
  size: number,
  duration: number,
  shift = 0,
  isKey = true,
  description = 1,
) {
  samples.offsets.push(offset);
  samples.sizes.push(size);
  samples.durations.push(duration);
  samples.shifts.push(shift);
  samples.keys.push(isKey);
  samples.descriptions.push(description);
}

/** Keeps some samples. The one before a gap lasts until the next one. */
export function keepSamples(
  samples: Samples,
  keep: (index: number) => boolean,
): Samples {
  const kept = createSamples(samples.packed);
  let skipped = 0;
  for (let index = 0; index < samples.offsets.length; index += 1) {
    if (!keep(index)) {
      skipped += samples.durations[index];
      continue;
    }
    if (kept.durations.length > 0 && !samples.packed) {
      kept.durations[kept.durations.length - 1] += skipped;
    }
    skipped = 0;
    addSample(
      kept,
      samples.offsets[index],
      samples.sizes[index],
      samples.durations[index],
      samples.shifts[index],
      samples.keys[index],
      samples.descriptions[index],
    );
  }
  return kept;
}

export function sum(values: readonly number[]) {
  let total = 0;
  for (const value of values) total += value;
  return total;
}

export function getSeconds(track: Pick<Track, "samples" | "timescale">) {
  return track.timescale ? sum(track.samples.durations) / track.timescale : 0;
}

const containers = new Set(["moov", "trak", "mdia", "minf", "stbl", "mvex"]);

/** Removes everything a cut-off box no longer holds completely. */
export function trimBox(data: Bytes): Bytes {
  return rebuildBox(data, (type, child) => {
    const [box] = readBoxes(child);
    if (!box) return [];
    if (containers.has(type)) return [trimBox(child)];
    const size = viewOf(child).getUint32(0);
    return size === child.length || size === 1 ? [child] : [];
  });
}

const packedCodecs = new Set([
  "sowt",
  "twos",
  "lpcm",
  "in24",
  "in32",
  "fl32",
  "fl64",
  "ipcm",
  "fpcm",
  "raw ",
  "NONE",
  "alaw",
  "ulaw",
]);

export const isPackedCodec = (codec: string) => packedCodecs.has(codec);

/** How many bytes one sample of all channels takes in uncompressed sound. */
export function getPackedBytes(description: Uint8Array): number {
  if (description.length < 36) return 0;
  const view = viewOf(description);
  const version = view.getUint16(16);
  if (version === 1 && description.length >= 52) return view.getUint32(44);
  if (version === 2 && description.length >= 72) return view.getUint32(64);
  let bits = view.getUint16(26);
  const codec = readText(description, 4, 4);
  if (codec === "alaw" || codec === "ulaw") bits = 8;
  const details = readBoxes(description, 36).find((box) => box.type === "pcmC");
  if (details && details.end - details.body >= 6) {
    bits = description[details.body + 5];
  }
  return (view.getUint16(24) * bits) / 8;
}

/** Rows of a table: `width` numbers each, never more than there are bytes. */
function readTable(box: Uint8Array | undefined, width: number, start = 16) {
  if (!box || box.length < start) return [];
  const view = viewOf(box);
  const count = Math.min(
    view.getUint32(start - 4),
    Math.floor((box.length - start) / (width * 4)),
  );
  return Array.from({ length: count * width }, (_, index) =>
    view.getUint32(start + index * 4),
  );
}

function readSizes(table: Bytes): { stated: number; list?: readonly number[] } {
  const stsz = findBox(table, "stsz");
  if (stsz && stsz.length >= 20) {
    const stated = viewOf(stsz).getUint32(12);
    if (!stated) return { stated, list: readTable(stsz, 1, 20) };
    return { stated };
  }
  const stz2 = findBox(table, "stz2");
  if (!stz2 || stz2.length < 20) return { stated: 0, list: [] };
  const bits = stz2[15];
  const count = Math.min(
    viewOf(stz2).getUint32(16),
    Math.floor(((stz2.length - 20) * 8) / Math.max(bits, 4)),
  );
  return {
    stated: 0,
    list: Array.from({ length: count }, (_, index) => {
      if (bits === 16) return viewOf(stz2).getUint16(20 + index * 2);
      if (bits === 8) return stz2[20 + index];
      const pair = stz2[20 + (index >> 1)];
      return index % 2 ? pair & 15 : pair >> 4;
    }),
  };
}

function readSamples(
  table: Bytes,
  codec: string,
  description?: Bytes,
): Pick<Track, "samples" | "isComplete" | "usualDuration"> {
  const offsets32 = readTable(findBox(table, "stco"), 1);
  const offsets64 = readTable(findBox(table, "co64"), 2);
  const chunks = offsets32.length
    ? offsets32
    : Array.from(
        { length: offsets64.length / 2 },
        (_, index) => offsets64[index * 2] * 2 ** 32 + offsets64[index * 2 + 1],
      );
  const layout = readTable(findBox(table, "stsc"), 3);
  const times = readTable(findBox(table, "stts"), 2);
  const shiftRows = readTable(findBox(table, "ctts"), 2);
  const keyBox = findBox(table, "stss");
  const keyList = readTable(keyBox, 1);
  const { stated, list: sizes } = readSizes(table);
  const hasTables =
    ["stts", "stsc"].every((type) => findBox(table, type)) &&
    Boolean(findBox(table, "stsz") ?? findBox(table, "stz2")) &&
    Boolean(findBox(table, "stco") ?? findBox(table, "co64"));

  const statedBytes = description ? getPackedBytes(description) : 0;
  const packed =
    stated > 0 && times.length === 2 && isPackedCodec(codec)
      ? { statedSize: stated, bytes: statedBytes || stated, duration: times[1] }
      : undefined;
  const samples = createSamples(packed);
  let usualDuration = 0;
  let mostSamples = 0;
  for (let position = 0; position + 1 < times.length; position += 2) {
    if (times[position + 1] > 0 && times[position] > mostSamples) {
      mostSamples = times[position];
      usualDuration = times[position + 1];
    }
  }

  const sizeTable = findBox(table, "stsz");
  const total = sizes
    ? sizes.length
    : sizeTable
      ? viewOf(sizeTable).getUint32(16)
      : 0;
  if (!packed && total > maxSamples)
    return { samples, usualDuration, isComplete: false };

  let index = 0;
  let row = 0;
  let timeRow = 0;
  let timeLeft = times[0] ?? 0;
  let shiftRow = 0;
  let shiftLeft = shiftRows[0] ?? 0;
  let keyRow = 0;
  for (let chunk = 0; chunk < chunks.length && index < total; chunk += 1) {
    while (row + 3 < layout.length && layout[row + 3] <= chunk + 1) row += 3;
    const perChunk = Math.min(layout[row + 1] ?? 0, total - index);
    const descriptionIndex = layout[row + 2] ?? 1;
    let offset = chunks[chunk];
    if (packed) {
      if (perChunk > 0) {
        addSample(
          samples,
          offset,
          perChunk * packed.bytes,
          perChunk * packed.duration,
          0,
          true,
          descriptionIndex,
        );
      }
      index += perChunk;
      continue;
    }
    for (let item = 0; item < perChunk; item += 1) {
      while (timeLeft === 0 && timeRow + 2 < times.length) {
        timeRow += 2;
        timeLeft = times[timeRow];
      }
      while (shiftLeft === 0 && shiftRow + 2 < shiftRows.length) {
        shiftRow += 2;
        shiftLeft = shiftRows[shiftRow];
      }
      while (keyRow < keyList.length && keyList[keyRow] < index + 1) {
        keyRow += 1;
      }
      const size = sizes ? sizes[index] : stated;
      addSample(
        samples,
        offset,
        size,
        times[timeRow + 1] ?? 0,
        // Stored without a sign in old files, but negative in practice.
        shiftLeft > 0 ? shiftRows[shiftRow + 1] | 0 : 0,
        !keyBox || keyList[keyRow] === index + 1,
        descriptionIndex,
      );
      timeLeft = Math.max(0, timeLeft - 1);
      shiftLeft = Math.max(0, shiftLeft - 1);
      offset += size;
      index += 1;
    }
  }
  return { samples, usualDuration, isComplete: hasTables && index >= total };
}

function parseTrack(box: Bytes): Track | undefined {
  const header = findBox(box, "tkhd");
  const media = findBox(box, "mdia", "mdhd");
  const handler = findBox(box, "mdia", "hdlr");
  const table = findBox(box, "mdia", "minf", "stbl");
  if (!header || header.length < 40 || !media || media.length < 32) {
    return undefined;
  }
  if (!table || !handler || handler.length < 20) return undefined;
  const handlerType = readText(handler, 16, 4);
  const entries = findBox(table, "stsd");
  const entry = entries && readBoxes(entries, 16)[0];
  const description =
    entry && (entries.subarray(entry.start, entry.end) as Bytes);
  const codec = entry?.type ?? "";
  const kind =
    handlerType === "vide"
      ? "video"
      : handlerType === "soun"
        ? "sound"
        : "other";
  const view = description && viewOf(description);
  const isVideo = kind === "video" && view && view.byteLength >= 86;
  return {
    id: viewOf(header).getUint32(header[8] === 1 ? 28 : 20),
    kind,
    timescale: viewOf(media).getUint32(media[8] === 1 ? 28 : 20),
    box,
    codec,
    description,
    width: isVideo ? view.getUint16(32) : 0,
    height: isVideo ? view.getUint16(34) : 0,
    channels:
      kind === "sound" && view && view.byteLength >= 36
        ? view.getUint16(24)
        : 0,
    ...readSamples(table, codec, description),
  };
}

/** Reads a `moov` box. Undefined when no track in it is usable. */
export function parseMovie(box: Bytes): Movie | undefined {
  const header = findBox(box, "mvhd");
  if (!header || header.length < 32) return undefined;
  const tracks = readBoxes(box, 8)
    .filter((child) => child.type === "trak")
    .slice(0, 100)
    .map((child) => parseTrack(box.subarray(child.start, child.end) as Bytes))
    .filter((track) => track !== undefined);
  if (tracks.length === 0) return undefined;
  return {
    box,
    timescale: viewOf(header).getUint32(header[8] === 1 ? 28 : 20) || 1000,
    tracks,
    isFragmented: findBox(box, "mvex") !== undefined,
    isEncrypted: tracks.some((track) => /^enc[avts]$/.test(track.codec)),
  };
}

/** A setup box inside a sample description, such as `avcC`, without header. */
export function findSetup(description: Bytes, type: string) {
  const isSound = !["avcC", "hvcC"].includes(type);
  const version = isSound ? viewOf(description).getUint16(16) : 0;
  const start = !isSound ? 86 : version === 1 ? 52 : version === 2 ? 72 : 36;
  const boxes = readBoxes(description, start);
  const found = boxes.find((box) => box.type === type);
  if (found) return description.subarray(found.body, found.end);
  // QuickTime puts the settings of the sound one level deeper.
  const wave = boxes.find((box) => box.type === "wave");
  const inner =
    wave &&
    readBoxes(description, wave.body, wave.end).find(
      (box) => box.type === type,
    );
  return inner && description.subarray(inner.body, inner.end);
}
