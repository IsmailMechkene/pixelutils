/**
 * Unpacks deflate data and keeps everything up to the first error. Browsers
 * can unpack too, but they throw away finished output when an error follows,
 * and in a small document that is all of it.
 */

export interface Inflated {
  readonly data: Uint8Array<ArrayBuffer>;
  /** False when the data stopped early or made no sense. */
  readonly complete: boolean;
  /** Packed bytes that were read. */
  readonly consumed: number;
}

const maxBits = 15;
const sliceBytes = 512 * 1024;

const lengthBase = [
  3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67,
  83, 99, 115, 131, 163, 195, 227, 258,
];
const distanceBase = [
  1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769,
  1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
];
const lengthExtra = (symbol: number) =>
  symbol < 8 || symbol === 28 ? 0 : (symbol >> 2) - 1;
const distanceExtra = (symbol: number) => (symbol < 4 ? 0 : (symbol >> 1) - 1);
const codeLengthOrder = [
  16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15,
];

/** Maps the next 15 bits to a symbol (times 16) plus its code length. */
function createTable(lengths: Uint8Array) {
  const counts = new Uint16Array(maxBits + 1);
  for (const length of lengths) counts[length] += 1;
  counts[0] = 0;
  const next = new Uint32Array(maxBits + 2);
  for (let bits = 1; bits <= maxBits; bits += 1) {
    next[bits + 1] = (next[bits] + counts[bits]) << 1;
    if (next[bits] + counts[bits] > 1 << bits) return undefined;
  }
  const table = new Uint16Array(1 << maxBits);
  lengths.forEach((length, symbol) => {
    if (length === 0) return;
    let code = next[length]++;
    let reversed = 0;
    for (let bit = 0; bit < length; bit += 1) {
      reversed = (reversed << 1) | (code & 1);
      code >>= 1;
    }
    for (let at = reversed; at < table.length; at += 1 << length) {
      table[at] = symbol * 16 + length;
    }
  });
  return table;
}

type Table = NonNullable<ReturnType<typeof createTable>>;

const fixedLengths = Uint8Array.from({ length: 288 }, (_, symbol) =>
  symbol < 144 ? 8 : symbol < 256 ? 9 : symbol < 280 ? 7 : 8,
);

/** Pauses between slices of work, so that a caller can let the page breathe. */
export function* inflate(
  input: Uint8Array,
  maxBytes: number,
): Generator<undefined, Inflated> {
  let output = new Uint8Array(
    Math.min(maxBytes, Math.max(4096, input.length * 4)),
  );
  let size = 0;
  let position = 0;
  let bits = 0;
  let bitCount = 0;
  let nextPause = sliceBytes;

  const fill = (count: number) => {
    while (bitCount < count) {
      // Zeros past the end keep the decoder simple. `failed` notices them.
      bits |= (input[position] ?? 0) << bitCount;
      position += 1;
      bitCount += 8;
    }
  };
  const take = (count: number) => {
    if (count === 0) return 0;
    fill(count);
    const value = bits & ((1 << count) - 1);
    bits >>>= count;
    bitCount -= count;
    return value;
  };
  const decode = (table: Table) => {
    fill(maxBits);
    const entry = table[bits & ((1 << maxBits) - 1)];
    bits >>>= entry & 15;
    bitCount -= entry & 15;
    return entry === 0 ? -1 : entry >> 4;
  };
  const ranOut = () => position - (bitCount >> 3) > input.length;
  const reserve = (count: number) => {
    if (size + count > maxBytes) return false;
    if (size + count > output.length) {
      const larger = new Uint8Array(
        Math.min(maxBytes, Math.max(output.length * 2, size + count)),
      );
      larger.set(output.subarray(0, size));
      output = larger;
    }
    return true;
  };
  const finish = (complete: boolean): Inflated => ({
    data: output.slice(0, size),
    complete,
    consumed: Math.min(input.length, position - (bitCount >> 3)),
  });

  const readTables = (): readonly [Table, Table] | undefined => {
    const literalCount = take(5) + 257;
    const distanceCount = take(5) + 1;
    const codeCount = take(4) + 4;
    const codeLengths = new Uint8Array(19);
    for (let index = 0; index < codeCount; index += 1) {
      codeLengths[codeLengthOrder[index]] = take(3);
    }
    const codeTable = createTable(codeLengths);
    if (!codeTable || literalCount > 286) return undefined;
    const lengths = new Uint8Array(literalCount + distanceCount);
    for (let index = 0; index < lengths.length;) {
      const symbol = decode(codeTable);
      if (symbol < 0) return undefined;
      if (symbol < 16) {
        lengths[index] = symbol;
        index += 1;
        continue;
      }
      if (symbol === 16 && index === 0) return undefined;
      const value = symbol === 16 ? lengths[index - 1] : 0;
      const repeat =
        symbol === 16
          ? 3 + take(2)
          : symbol === 17
            ? 3 + take(3)
            : 11 + take(7);
      if (index + repeat > lengths.length) return undefined;
      lengths.fill(value, index, index + repeat);
      index += repeat;
    }
    const literals = createTable(lengths.subarray(0, literalCount));
    const distances = createTable(lengths.subarray(literalCount));
    return literals && distances ? [literals, distances] : undefined;
  };

  for (let last = 0; !last;) {
    last = take(1);
    const type = take(2);
    if (ranOut() || type === 3) return finish(false);
    if (type === 0) {
      take(bitCount & 7);
      const length = take(16);
      const check = take(16);
      if (ranOut() || (length ^ check) !== 0xffff) return finish(false);
      // The bytes that were read ahead belong to the copy.
      position -= bitCount >> 3;
      bits = 0;
      bitCount = 0;
      const chunk = input.subarray(position, position + length);
      if (!reserve(chunk.length)) return finish(false);
      output.set(chunk, size);
      size += chunk.length;
      position += chunk.length;
      if (chunk.length < length) return finish(false);
      continue;
    }

    const tables =
      type === 1
        ? ([
            createTable(fixedLengths)!,
            createTable(new Uint8Array(30).fill(5))!,
          ] as const)
        : readTables();
    if (!tables) return finish(false);
    const [literals, distances] = tables;
    for (;;) {
      const symbol = decode(literals);
      if (symbol < 0 || ranOut()) return finish(false);
      if (symbol === 256) break;
      if (symbol < 256) {
        if (size === output.length && !reserve(1)) return finish(false);
        output[size] = symbol;
        size += 1;
      } else {
        const lengthSymbol = symbol - 257;
        if (lengthSymbol > 28) return finish(false);
        const length =
          lengthBase[lengthSymbol] + take(lengthExtra(lengthSymbol));
        const distanceSymbol = decode(distances);
        if (distanceSymbol < 0 || distanceSymbol > 29) return finish(false);
        const distance =
          distanceBase[distanceSymbol] + take(distanceExtra(distanceSymbol));
        if (ranOut() || distance > size || !reserve(length)) {
          return finish(false);
        }
        for (let end = size + length; size < end; size += 1) {
          output[size] = output[size - distance];
        }
      }
      if (size >= nextPause) {
        nextPause = size + sliceBytes;
        yield;
      }
    }
  }
  return finish(true);
}

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return value;
});

export function crc32(data: Uint8Array) {
  let crc = 0xffffffff;
  for (let index = 0; index < data.length; index += 1) {
    crc = (crc >>> 8) ^ crcTable[(crc ^ data[index]) & 0xff];
  }
  return (crc ^ 0xffffffff) >>> 0;
}
