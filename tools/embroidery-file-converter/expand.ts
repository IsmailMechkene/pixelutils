import { EmbroideryFileError } from "./design";

// HUS files pack their stitches with the LZ77 and Huffman scheme of the ARJ and
// LHA archivers of that time. Bits are read from the highest to the lowest.

const damaged = () =>
  new EmbroideryFileError(
    "The stitches in this HUS file are damaged and could not be unpacked. Export or download the file again.",
  );

class BitReader {
  private position = 0;

  constructor(private readonly bytes: Uint8Array) {}

  /** Bits past the end count as 0, as the format's own programs do. */
  peek(count: number) {
    const start = this.position >> 3;
    const value =
      ((this.bytes[start] ?? 0) << 16) |
      ((this.bytes[start + 1] ?? 0) << 8) |
      (this.bytes[start + 2] ?? 0);
    return (value >> (24 - (this.position & 7) - count)) & ((1 << count) - 1);
  }

  skip(count: number) {
    this.position += count;
  }

  read(count: number) {
    const value = count === 0 ? 0 : this.peek(count);
    this.skip(count);
    return value;
  }

  get ended() {
    return this.position >= this.bytes.length * 8;
  }
}

type SymbolReader = () => number;

function createSymbolReader(
  bits: BitReader,
  lengths: readonly number[],
): SymbolReader {
  const width = Math.max(...lengths);
  if (width < 1 || width > 16) throw damaged();
  const table = new Uint16Array(1 << width);
  let filled = 0;
  for (let length = 1; length <= width; length += 1) {
    lengths.forEach((candidate, symbol) => {
      if (candidate !== length) return;
      const size = 1 << (width - length);
      if (filled + size > table.length) throw damaged();
      table.fill(symbol, filled, filled + size);
      filled += size;
    });
  }
  return () => {
    const index = bits.peek(width);
    if (index >= filled) throw damaged();
    const symbol = table[index]!;
    bits.skip(lengths[symbol]!);
    return symbol;
  };
}

function readCodeLength(bits: BitReader) {
  let length = bits.read(3);
  if (length === 7) while (length <= 16 && bits.read(1) === 1) length += 1;
  return length;
}

/** `gapAt` marks the place where the format may leave out up to three zeros. */
function readShortTable(bits: BitReader, gapAt?: number): SymbolReader {
  const count = bits.read(5);
  if (count === 0) {
    const only = bits.read(5);
    return () => only;
  }
  const lengths = new Array<number>(count).fill(0);
  for (let index = 0; index < count; index += 1) {
    if (index === gapAt) index += bits.read(2);
    if (index < count) lengths[index] = readCodeLength(bits);
  }
  return createSymbolReader(bits, lengths);
}

function readTokenTable(bits: BitReader): SymbolReader {
  const readLength = readShortTable(bits, 3);
  const count = bits.read(9);
  if (count === 0) {
    const only = bits.read(9);
    return () => only;
  }
  const lengths = new Array<number>(count).fill(0);
  let index = 0;
  while (index < count) {
    const code = readLength();
    if (code === 0) index += 1;
    else if (code === 1) index += 3 + bits.read(4);
    else if (code === 2) index += 20 + bits.read(9);
    else {
      lengths[index] = code - 2;
      index += 1;
    }
  }
  return createSymbolReader(bits, lengths);
}

const endToken = 510;

/** Unpacks at most `size` bytes. */
export function expand(source: Uint8Array, size: number) {
  const output = new Uint8Array(size);
  const bits = new BitReader(source);
  let length = 0;
  while (length < size && !bits.ended) {
    let tokens = bits.read(16);
    const readToken = readTokenTable(bits);
    const readDistance = readShortTable(bits);
    for (; tokens > 0 && length < size && !bits.ended; tokens -= 1) {
      const token = readToken();
      if (token === endToken) return output.subarray(0, length);
      if (token < 256) {
        output[length] = token;
        length += 1;
        continue;
      }
      const slot = readDistance();
      if (slot > 16) throw damaged();
      const distance =
        slot === 0 ? 1 : (1 << (slot - 1)) + bits.read(slot - 1) + 1;
      if (distance > length) throw damaged();
      const end = Math.min(size, length + token - 253);
      for (; length < end; length += 1)
        output[length] = output[length - distance]!;
    }
  }
  return output.subarray(0, length);
}
