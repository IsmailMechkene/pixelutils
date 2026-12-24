import type { Block } from "./story";

export interface RecoveredSheet {
  readonly name: string;
  /** The first rows, for a look before downloading. */
  readonly preview: readonly (readonly string[])[];
  readonly rowCount: number;
  readonly csv: Uint8Array<ArrayBuffer>;
}

/** What could be read, and in plain words what could not. */
export interface Recovery {
  readonly blocks: readonly Block[];
  readonly sheets: readonly RecoveredSheet[];
  readonly found: readonly string[];
  readonly lost: readonly string[];
}

export function count(
  amount: number,
  singular: string,
  plural = `${singular}s`,
) {
  return `${new Intl.NumberFormat("en").format(amount)} ${amount === 1 ? singular : plural}`;
}
