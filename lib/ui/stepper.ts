export interface StepperLimits {
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
}

function decimalPlaces(value: number) {
  const [, fraction = ""] = String(value).split(".");
  return fraction.length;
}

/** Keeps what someone types in a number field: digits, one point, one sign. */
export function cleanNumberText(value: string, allowDecimal: boolean) {
  const text = value.normalize("NFKC").replaceAll("\u2212", "-");
  const negative = text.trimStart().startsWith("-");
  // One comma is the decimal key on many phone keyboards. Several commas, or a
  // comma before a point, separate thousands in a pasted number.
  const thousands =
    text.indexOf(",") !== text.lastIndexOf(",") ||
    (text.includes(",") && text.indexOf(",") < text.indexOf("."));
  const digits = text
    .replace(/,/g, thousands ? "" : ".")
    .replace(/[^\d.]/g, "");
  const [whole = "", ...fraction] = digits.split(".");
  const number =
    allowDecimal && fraction.length > 0
      ? `${whole}.${fraction.join("")}`
      : whole;
  return negative ? `-${number}` : number;
}

/** Moves a value one step and keeps it inside the limits. */
export function stepNumber(
  value: string,
  direction: 1 | -1,
  { min = -Infinity, max = Infinity, step = 1 }: StepperLimits = {},
) {
  const current = value.trim() === "" ? Number.NaN : Number(value);
  if (!Number.isFinite(current)) {
    const start = Number.isFinite(min) ? min : 0;
    return String(Math.min(max, start));
  }
  const places = Math.max(decimalPlaces(current), decimalPlaces(step));
  const next = Number((current + direction * step).toFixed(places));
  return String(Math.min(max, Math.max(min, next)));
}
