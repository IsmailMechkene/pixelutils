/** Small helpers for the elements of a CDA document. */

export function getChildren(element: Element | undefined, name?: string) {
  const result: Element[] = [];
  for (let node = element?.firstChild ?? null; node; node = node.nextSibling) {
    if (node.nodeType !== 1) continue;
    const child = node as Element;
    if (!name || child.localName === name) result.push(child);
  }
  return result;
}

/** Follows a path such as "recordTarget/patientRole". */
export function getChild(element: Element | undefined, path: string) {
  let current = element;
  for (const name of path.split("/")) current = getChildren(current, name)[0];
  return current;
}

export function getAttribute(element: Element | undefined, name: string) {
  return element?.getAttribute(name)?.trim() ?? "";
}

export function collapse(text: string | null | undefined) {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

const months =
  "January February March April May June July August September October November December".split(
    " ",
  );

/**
 * Formats a time such as "20230512143000-0500" the way the record gives it.
 * The time zone is left alone, because the clinic wrote its own local time.
 */
export function formatTime(value: string, dateOnly = false) {
  const match = /^(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(value.trim());
  if (!match) return "";
  const [, year, month, day, hour, minute] = match;
  const name = months[Number(month) - 1];
  if (!name) return year;
  if (!Number(day)) return `${name} ${year}`;
  const date = `${Number(day)} ${name} ${year}`;
  // Midnight stands for a day without a time in most exports.
  if (dateOnly || !minute || `${hour}${minute}` === "0000") return date;
  return `${date}, ${hour}:${minute}`;
}

/** Formats a time element that holds a moment or a period. */
export function formatPeriod(element: Element | undefined) {
  if (!element) return "";
  const moment = formatTime(getAttribute(element, "value"));
  if (moment) return moment;
  const low = formatTime(getAttribute(getChild(element, "low"), "value"));
  const high = formatTime(getAttribute(getChild(element, "high"), "value"));
  if (low && high) return low === high ? low : `${low} to ${high}`;
  if (low) return `From ${low}`;
  return high ? `Until ${high}` : "";
}
