export interface TiffPixels {
  readonly type: "pixels";
  readonly width: number;
  readonly height: number;
  readonly dpiX?: number;
  readonly dpiY?: number;
  /** Red, green and blue. */
  readonly data: Uint8Array;
  readonly alpha?: Uint8Array;
}

/** Black and white rows in fax compression, which PDF can hold as they are. */
export interface TiffFax {
  readonly type: "fax";
  readonly width: number;
  readonly height: number;
  readonly dpiX?: number;
  readonly dpiY?: number;
  readonly strips: readonly Uint8Array[];
  readonly rowsPerStrip: number;
  readonly k: number;
  readonly byteAlign: boolean;
  readonly blackIsOne: boolean;
}

const typeSizes: Readonly<Record<number, number>> = {
  1: 1,
  3: 2,
  4: 4,
  5: 8,
};

function readTags(view: DataView, little: boolean) {
  const start = view.getUint32(4, little);
  const count = view.getUint16(start, little);
  const tags = new Map<number, number[]>();
  for (let index = 0; index < count; index += 1) {
    const at = start + 2 + index * 12;
    const type = view.getUint16(at + 2, little);
    const size = typeSizes[type];
    const length = view.getUint32(at + 4, little);
    if (!size || length > 1_000_000) continue;
    const from = size * length <= 4 ? at + 8 : view.getUint32(at + 8, little);
    const values: number[] = [];
    for (let item = 0; item < length; item += 1) {
      const position = from + item * size;
      values.push(
        type === 1
          ? view.getUint8(position)
          : type === 3
            ? view.getUint16(position, little)
            : type === 4
              ? view.getUint32(position, little)
              : view.getUint32(position, little) /
                view.getUint32(position + 4, little),
      );
    }
    tags.set(view.getUint16(at, little), values);
  }
  return tags;
}

function unpackBits(input: Uint8Array, size: number) {
  const output = new Uint8Array(size);
  let from = 0;
  let to = 0;
  while (from < input.length && to < size) {
    const head = input[from];
    from += 1;
    if (head < 128) {
      const part = input.subarray(from, from + Math.min(head + 1, size - to));
      output.set(part, to);
      from += head + 1;
      to += head + 1;
    } else if (head > 128) {
      output.fill(input[from], to, Math.min(size, to + 257 - head));
      from += 1;
      to += 257 - head;
    }
  }
  return output;
}

function unpackLzw(input: Uint8Array, size: number) {
  const output = new Uint8Array(size);
  // Each code stands for a stretch of the output that is already written.
  const starts = new Int32Array(4097);
  const lengths = new Int32Array(4097);
  let next = 258;
  let width = 9;
  let bits = 0;
  let available = 0;
  let to = 0;
  let previous = -1;
  let previousStart = 0;
  let previousLength = 0;
  for (const byte of input) {
    bits = ((bits << 8) | byte) & 0xffffff;
    available += 8;
    if (available < width) continue;
    available -= width;
    const code = (bits >> available) & ((1 << width) - 1);
    if (code === 257) break;
    if (code === 256) {
      next = 258;
      width = 9;
      previous = -1;
      continue;
    }
    const start = to;
    if (code < 256) {
      if (to < size) output[to] = code;
      to += 1;
    } else if (code < next) {
      for (let index = 0; index < lengths[code]; index += 1, to += 1) {
        if (to < size) output[to] = output[starts[code] + index];
      }
    } else if (code === next && previous >= 0) {
      for (let index = 0; index <= previousLength; index += 1, to += 1) {
        if (to < size) {
          output[to] = output[previousStart + (index % previousLength)];
        }
      }
    } else break;
    if (previous >= 0 && next < 4096) {
      starts[next] = previousStart;
      lengths[next] = previousLength + 1;
      next += 1;
    }
    if (to >= size) break;
    previous = code;
    previousStart = start;
    previousLength = to - start;
    if (next >= (1 << width) - 1 && width < 12) width += 1;
  }
  return output;
}

async function inflate(input: Uint8Array<ArrayBuffer>, size: number) {
  const output = new Uint8Array(size);
  const reader = new Blob([input])
    .stream()
    .pipeThrough(new DecompressionStream("deflate"))
    .getReader();
  let to = 0;
  try {
    while (to < size) {
      const { done, value } = await reader.read();
      if (done) break;
      output.set(value.subarray(0, size - to), to);
      to += value.length;
    }
    await reader.cancel();
  } catch {
    // The rows before the damage are kept.
  }
  return output;
}

/** Reads the first picture of a TIFF. Returns nothing for unusual kinds. */
export async function decodeTiff(
  bytes: Uint8Array,
  maxPixels: number,
): Promise<TiffPixels | TiffFax | undefined> {
  try {
    return await decode(bytes, maxPixels);
  } catch (error) {
    // Addresses in a damaged file point outside of it.
    if (error instanceof RangeError) return undefined;
    throw error;
  }
}

async function decode(bytes: Uint8Array, maxPixels: number) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tags = readTags(view, bytes[0] === 0x49);
  const get = (tag: number, fallback = 0) => tags.get(tag)?.[0] ?? fallback;
  const width = get(256);
  const height = get(257);
  if (!width || !height || width * height > maxPixels) return undefined;
  const compression = get(259, 1);
  const photometric = get(262);
  const samples = get(277, 1);
  const depth = get(258, 1);
  const rowsPerStrip = Math.min(get(278, height) || height, height);
  const toDpi = get(296, 2) === 3 ? 2.54 : 1;
  const size = {
    width,
    height,
    dpiX: get(282) * toDpi || undefined,
    dpiY: get(283) * toDpi || undefined,
  };
  const counts = tags.get(279) ?? [];
  const strips = (tags.get(273) ?? []).map((offset, index) =>
    bytes.slice(offset, offset + (counts[index] ?? bytes.length)),
  );
  if (strips.length === 0) return undefined;
  if (compression >= 2 && compression <= 4) {
    if (get(266, 1) !== 1) {
      for (const strip of strips) {
        for (let at = 0; at < strip.length; at += 1) {
          let value = strip[at];
          value = ((value & 0xf0) >> 4) | ((value & 0x0f) << 4);
          value = ((value & 0xcc) >> 2) | ((value & 0x33) << 2);
          strip[at] = ((value & 0xaa) >> 1) | ((value & 0x55) << 1);
        }
      }
    }
    const isTwoDimensional = compression === 3 && (get(292) & 1) === 1;
    const fax: TiffFax = {
      type: "fax",
      ...size,
      strips,
      rowsPerStrip,
      k: compression === 4 ? -1 : isTwoDimensional ? 1 : 0,
      byteAlign: compression === 2 || (get(292) & 4) !== 0,
      blackIsOne: photometric === 1,
    };
    return fax;
  }
  if (
    ![1, 2, 4, 8, 16].includes(depth) ||
    (depth < 8 && samples > 1) ||
    ![0, 1, 2, 3, 5].includes(photometric) ||
    (get(284, 1) !== 1 && samples > 1) ||
    tags.has(322)
  ) {
    return undefined;
  }
  const sampleBytes = depth === 16 ? 2 : 1;
  const stride = Math.ceil((width * samples * depth) / 8);
  const palette = tags.get(320);
  const colors = photometric === 2 ? 3 : photometric === 5 ? 4 : 1;
  if (samples < colors) return undefined;
  // 1 means that the colours are already multiplied with the transparency.
  const extra = get(338, 0);
  const hasAlpha = samples > colors && (extra === 1 || extra === 2);
  const data = new Uint8Array(width * height * 3);
  const alpha = hasAlpha ? new Uint8Array(width * height) : undefined;
  // Of two bytes the higher one is enough.
  const high = depth === 16 && bytes[0] === 0x49 ? 1 : 0;
  for (let index = 0; index < strips.length; index += 1) {
    const top = index * rowsPerStrip;
    const rows = Math.min(rowsPerStrip, height - top);
    if (rows <= 0) break;
    const length = rows * stride;
    let raw: Uint8Array;
    if (compression === 1) raw = strips[index];
    else if (compression === 5) raw = unpackLzw(strips[index], length);
    else if (compression === 8 || compression === 32946) {
      raw = await inflate(strips[index], length);
    } else if (compression === 32773) raw = unpackBits(strips[index], length);
    else return undefined;
    if (get(317, 1) === 2 && depth >= 8) {
      const step = samples * sampleBytes;
      for (let row = 0; row < rows; row += 1) {
        const start = row * stride;
        for (let at = start + step; at < start + stride; at += 1) {
          if (depth === 8) raw[at] = (raw[at] + raw[at - step]) & 255;
          else if (at % 2 === high) {
            const low = at + (high ? -1 : 1);
            const sum =
              raw[at] * 256 + raw[low] + raw[at - step] * 256 + raw[low - step];
            raw[at] = (sum >> 8) & 255;
            raw[low] = sum & 255;
          }
        }
      }
    }
    for (let row = 0; row < rows; row += 1) {
      for (let x = 0; x < width; x += 1) {
        const pixel = (top + row) * width + x;
        const to = pixel * 3;
        const at = row * stride;
        const read = (sample: number) =>
          raw[at + (x * samples + sample) * sampleBytes + high] ?? 0;
        const opacity = alpha ? read(colors) : 255;
        if (alpha) alpha[pixel] = opacity;
        const restore = (value: number) =>
          extra === 1 && opacity > 0
            ? Math.min(255, (value * 255) / opacity)
            : value;
        if (photometric === 2) {
          data[to] = restore(read(0));
          data[to + 1] = restore(read(1));
          data[to + 2] = restore(read(2));
        } else if (photometric === 5) {
          const light = 1 - read(3) / 255;
          for (let ink = 0; ink < 3; ink += 1) {
            data[to + ink] = (255 - read(ink)) * light;
          }
        } else {
          const levels = depth >= 8 ? 255 : (1 << depth) - 1;
          const value =
            depth >= 8
              ? read(0)
              : ((raw[at + ((x * depth) >> 3)] ?? 0) >>
                  (8 - depth - ((x * depth) & 7))) &
                levels;
          if (photometric === 3 && palette) {
            const count = palette.length / 3;
            for (let channel = 0; channel < 3; channel += 1) {
              data[to + channel] = (palette[channel * count + value] ?? 0) >> 8;
            }
          } else {
            const gray = (value * 255) / levels;
            const shown = restore(photometric === 0 ? 255 - gray : gray);
            data.fill(shown, to, to + 3);
          }
        }
      }
    }
  }
  return { type: "pixels" as const, ...size, data, alpha };
}
