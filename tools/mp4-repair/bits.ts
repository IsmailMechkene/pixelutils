/** Reads single bits. Reading past the end gives zeros and sets `overrun`. */
export class BitReader {
  overrun = false;

  constructor(
    private readonly data: Uint8Array,
    /** Position in bits. */
    public position = 0,
  ) {}

  bit(): number {
    const index = this.position >> 3;
    if (index >= this.data.length) {
      this.overrun = true;
      return 0;
    }
    const value = (this.data[index] >> (7 - (this.position & 7))) & 1;
    this.position += 1;
    return value;
  }

  bits(count: number): number {
    let value = 0;
    for (let index = 0; index < count; index += 1) {
      value = value * 2 + this.bit();
    }
    return value;
  }

  skip(count: number) {
    this.position += count;
    if (this.position > this.data.length * 8) this.overrun = true;
  }

  /** The variable-length number that H.264 and H.265 use in their headers. */
  unsigned(): number {
    let zeros = 0;
    while (!this.overrun && this.bit() === 0) {
      zeros += 1;
      if (zeros > 32) {
        this.overrun = true;
        return 0;
      }
    }
    return 2 ** zeros - 1 + this.bits(zeros);
  }

  signed(): number {
    const value = this.unsigned();
    return value % 2 === 1 ? (value + 1) / 2 : -value / 2;
  }
}
