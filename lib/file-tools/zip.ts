export type BinaryFile = {
  readonly name: string;
  readonly data: Uint8Array;
};

const encoder = new TextEncoder();

function writeUint16(view: DataView, offset: number, value: number) {
  view.setUint16(offset, value, true);
}

function writeUint32(view: DataView, offset: number, value: number) {
  view.setUint32(offset, value, true);
}

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return value;
});

function crc32(data: Uint8Array) {
  let crc = 0xffffffff;
  for (const value of data) {
    crc = (crc >>> 8) ^ crcTable[(crc ^ value) & 0xff];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Builds an uncompressed ZIP with UTF-8 names. Names must already be safe. */
export function createStoredZip(files: readonly BinaryFile[]) {
  const prepared = files.map((file) => ({
    ...file,
    nameBytes: encoder.encode(file.name),
    checksum: crc32(file.data),
  }));
  const localBytes = prepared.reduce(
    (total, file) => total + 30 + file.nameBytes.length + file.data.length,
    0,
  );
  const centralBytes = prepared.reduce(
    (total, file) => total + 46 + file.nameBytes.length,
    0,
  );
  const output = new Uint8Array(localBytes + centralBytes + 22);
  const view = new DataView(output.buffer);
  let offset = 0;
  const localOffsets: number[] = [];
  for (const file of prepared) {
    localOffsets.push(offset);
    writeUint32(view, offset, 0x04034b50);
    writeUint16(view, offset + 4, 20);
    writeUint16(view, offset + 6, 0x0800);
    writeUint16(view, offset + 8, 0);
    writeUint32(view, offset + 14, file.checksum);
    writeUint32(view, offset + 18, file.data.length);
    writeUint32(view, offset + 22, file.data.length);
    writeUint16(view, offset + 26, file.nameBytes.length);
    writeUint16(view, offset + 28, 0);
    output.set(file.nameBytes, offset + 30);
    output.set(file.data, offset + 30 + file.nameBytes.length);
    offset += 30 + file.nameBytes.length + file.data.length;
  }
  const centralOffset = offset;
  prepared.forEach((file, index) => {
    writeUint32(view, offset, 0x02014b50);
    writeUint16(view, offset + 4, 20);
    writeUint16(view, offset + 6, 20);
    writeUint16(view, offset + 8, 0x0800);
    writeUint16(view, offset + 10, 0);
    writeUint32(view, offset + 16, file.checksum);
    writeUint32(view, offset + 20, file.data.length);
    writeUint32(view, offset + 24, file.data.length);
    writeUint16(view, offset + 28, file.nameBytes.length);
    writeUint16(view, offset + 30, 0);
    writeUint16(view, offset + 32, 0);
    writeUint16(view, offset + 34, 0);
    writeUint16(view, offset + 36, 0);
    writeUint32(view, offset + 38, 0);
    writeUint32(view, offset + 42, localOffsets[index]);
    output.set(file.nameBytes, offset + 46);
    offset += 46 + file.nameBytes.length;
  });
  writeUint32(view, offset, 0x06054b50);
  writeUint16(view, offset + 4, 0);
  writeUint16(view, offset + 6, 0);
  writeUint16(view, offset + 8, files.length);
  writeUint16(view, offset + 10, files.length);
  writeUint32(view, offset + 12, centralBytes);
  writeUint32(view, offset + 16, centralOffset);
  writeUint16(view, offset + 20, 0);
  return output;
}
