/**
 * Reads one stream from an OLE compound file, the container that WordPerfect 7
 * and later can put around a document.
 */

const signature = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const lastRegularSector = 0xfffffffa;
const maxDirectoryEntries = 20_000;

export function isCompoundFile(data: Uint8Array) {
  return signature.every((value, index) => data[index] === value);
}

export function readCompoundStream(
  data: Uint8Array,
  name: string,
): Uint8Array | undefined {
  if (data.length < 512) return undefined;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const sectorShift = view.getUint16(30, true);
  const miniShift = view.getUint16(32, true);
  if (sectorShift < 7 || sectorShift > 16 || miniShift > sectorShift) {
    return undefined;
  }
  const sectorSize = 2 ** sectorShift;
  const maxSectors = Math.ceil(data.length / sectorSize);
  const getSector = (sector: number) => {
    const start = (sector + 1) * sectorSize;
    return data.subarray(start, start + sectorSize);
  };
  const readNumbers = (bytes: Uint8Array) => {
    const numbers = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
    return Array.from({ length: bytes.length >> 2 }, (_, index) =>
      numbers.getUint32(index * 4, true),
    );
  };

  /** Joins the sectors of a chain. A damaged chain ends early. */
  function readChain(
    first: number,
    table: readonly number[],
    readSector: (sector: number) => Uint8Array,
  ) {
    const parts: Uint8Array[] = [];
    let total = 0;
    const seen = new Set<number>();
    for (
      let sector = first;
      sector < lastRegularSector && !seen.has(sector);
      sector = table[sector] ?? lastRegularSector
    ) {
      seen.add(sector);
      const part = readSector(sector);
      if (part.length === 0) break;
      parts.push(part);
      total += part.length;
    }
    const output = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) {
      output.set(part, offset);
      offset += part.length;
    }
    return output;
  }

  // The first 109 sectors of the allocation table are listed in the header.
  const tableSectors = readNumbers(data.subarray(76, 512));
  let extra = view.getUint32(68, true);
  for (
    let count = 0;
    extra < lastRegularSector && count < maxSectors;
    count++
  ) {
    const numbers = readNumbers(getSector(extra));
    if (numbers.length === 0) break;
    extra = numbers.pop() ?? lastRegularSector;
    tableSectors.push(...numbers);
  }
  const table = tableSectors
    .filter((sector) => sector < maxSectors)
    .slice(0, maxSectors)
    .flatMap((sector) => readNumbers(getSector(sector)));

  const directory = readChain(view.getUint32(48, true), table, getSector);
  const entries = new DataView(directory.buffer);
  let miniStream: Uint8Array | undefined;
  const count = Math.min(directory.length >> 7, maxDirectoryEntries);
  for (let index = 0; index < count; index += 1) {
    const at = index * 128;
    const nameLength = entries.getUint16(at + 64, true);
    const entryName = new TextDecoder("utf-16le").decode(
      directory.subarray(at, at + Math.max(0, Math.min(nameLength, 64) - 2)),
    );
    const first = entries.getUint32(at + 116, true);
    const size = entries.getUint32(at + 120, true);
    if (directory[at + 66] === 5) {
      miniStream = readChain(first, table, getSector);
    } else if (directory[at + 66] === 2 && entryName === name) {
      if (size >= view.getUint32(56, true) || !miniStream) {
        return readChain(first, table, getSector).subarray(0, size);
      }
      const miniTable = readNumbers(
        readChain(view.getUint32(60, true), table, getSector),
      );
      const source = miniStream;
      return readChain(first, miniTable, (sector) =>
        source.subarray(sector << miniShift, (sector + 1) << miniShift),
      ).subarray(0, size);
    }
  }
  return undefined;
}
