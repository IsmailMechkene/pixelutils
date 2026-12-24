import { readBytes, type Bytes } from "./boxes";

const windowBytes = 1024 * 1024;

/** Reads a file piece by piece and keeps only the current piece in memory. */
export class FileWindow {
  private data: Bytes = new Uint8Array(0);
  private start = 0;

  constructor(
    private readonly file: Blob,
    private readonly size = windowBytes,
  ) {}

  /** The bytes from `start`. Fewer than `length` only at the end of the file. */
  async read(start: number, length: number): Promise<Bytes> {
    const end = Math.min(start + length, this.file.size);
    if (start < this.start || end > this.start + this.data.length) {
      this.data = await readBytes(
        this.file,
        start,
        Math.min(this.file.size, start + Math.max(length, this.size)),
      );
      this.start = start;
    }
    return this.data.subarray(
      start - this.start,
      Math.max(start, end) - this.start,
    );
  }
}
