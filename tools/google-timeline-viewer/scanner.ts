/**
 * Finds the entries of the large lists in a location file without reading the
 * whole file as one JSON text, because exports can have hundreds of megabytes.
 */

const quote = 0x22;
const backslash = 0x5c;
const openBrace = 0x7b;
const closeBrace = 0x7d;
const openBracket = 0x5b;
const closeBracket = 0x5d;

/** One entry never gets near this. It protects memory against odd files. */
const maxElementBytes = 64 * 1024 * 1024;

export class ElementScanner {
  private readonly decoder = new TextDecoder();
  private depth = 0;
  private inString = false;
  private escaped = false;
  /** Depth of the list that is being read, or 0. */
  private listDepth = 0;
  private listName = "";
  private rootIsList = false;
  private capturing = false;
  private parts: Uint8Array[] = [];
  private partBytes = 0;
  private readingKey = false;
  private key = "";
  /** Set by the first character that is not a space. */
  started = false;
  looksLikeJson = false;
  /** Names of the lists that were found, "" for a file that is one list. */
  readonly lists = new Set<string>();

  constructor(
    /** Lists to read. Everything else is passed over quickly. */
    private readonly wanted: ReadonlySet<string>,
    private readonly onElement: (list: string, json: string) => void,
  ) {}

  /** False when the file ended in the middle of its content. */
  get isComplete() {
    return this.started && this.depth === 0;
  }

  push(chunk: Uint8Array) {
    let start = 0;
    for (let index = 0; index < chunk.length; index += 1) {
      const byte = chunk[index];
      if (this.inString) {
        if (this.escaped) this.escaped = false;
        else if (byte === backslash) this.escaped = true;
        else if (byte === quote) {
          this.inString = false;
          this.readingKey = false;
        } else if (this.readingKey && this.key.length < 100) {
          this.key += String.fromCharCode(byte);
        }
        continue;
      }
      if (byte === quote) {
        this.inString = true;
        if (this.depth === 1 && !this.rootIsList) {
          this.readingKey = true;
          this.key = "";
        }
        continue;
      }
      if (byte === openBrace || byte === openBracket) {
        if (this.depth === 0) {
          this.started = true;
          this.looksLikeJson = true;
        }
        this.depth += 1;
        if (byte === openBracket && this.listDepth === 0) {
          if (this.depth === 1) {
            this.rootIsList = true;
            this.openList("");
          } else if (this.depth === 2 && !this.rootIsList) {
            this.openList(this.key);
          }
        } else if (
          byte === openBrace &&
          this.listDepth > 0 &&
          this.depth === this.listDepth + 1
        ) {
          this.capturing = true;
          start = index;
        }
      } else if (byte === closeBrace || byte === closeBracket) {
        if (this.capturing && this.depth === this.listDepth + 1) {
          this.addPart(chunk.subarray(start, index + 1));
          this.finishElement();
        }
        if (this.depth === this.listDepth) this.listDepth = 0;
        this.depth = Math.max(0, this.depth - 1);
      } else if (!this.started && byte > 0x20 && byte < 0x80) {
        this.started = true;
        return;
      }
    }
    if (this.capturing) this.addPart(chunk.slice(start));
  }

  private openList(name: string) {
    this.lists.add(name);
    if (!this.wanted.has(name)) return;
    this.listDepth = this.depth;
    this.listName = name;
  }

  private addPart(part: Uint8Array) {
    this.partBytes += part.length;
    if (this.partBytes <= maxElementBytes) this.parts.push(part);
    else this.parts = [];
  }

  private finishElement() {
    this.capturing = false;
    const { parts, partBytes } = this;
    this.parts = [];
    this.partBytes = 0;
    if (partBytes > maxElementBytes) return;
    let json = "";
    for (const part of parts)
      json += this.decoder.decode(part, { stream: true });
    json += this.decoder.decode();
    this.onElement(this.listName, json);
  }
}
