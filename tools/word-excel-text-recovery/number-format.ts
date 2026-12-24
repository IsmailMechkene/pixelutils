import { getXmlAttribute, scanXml } from "./xml";

type DateParts = "date" | "time" | "both" | "elapsed";

/** Built-in date and time formats, which a workbook does not spell out. */
function getBuiltInParts(id: number): DateParts | undefined {
  if (id === 22) return "both";
  if ((id >= 14 && id <= 17) || (id >= 27 && id <= 31)) return "date";
  if ((id >= 50 && id <= 58) || id === 36) return "date";
  if ((id >= 18 && id <= 21) || (id >= 32 && id <= 35)) return "time";
  if (id === 46) return "elapsed";
  if (id === 45 || id === 47) return "time";
  return undefined;
}

export function getDateParts(format: string): DateParts | undefined {
  const [positive] = format.split(";");
  const code = positive.replace(/"[^"]*"?|\\.|_.|\*./g, "").toLowerCase();
  if (/\[(?:h+|m+|s+)\]/.test(code)) return "elapsed";
  const plain = code
    .replace(/\[[^\]]*\]/g, "")
    .replace(/general|am\/pm|a\/p/g, "");
  const hasTime = /[hs]/.test(plain);
  const hasDate = /[yd]/.test(plain) || (plain.includes("m") && !hasTime);
  if (hasDate) return hasTime ? "both" : "date";
  return hasTime ? "time" : undefined;
}

/** For every cell style: how it shows a date, if it does. */
export function readDateStyles(xml: string): (DateParts | undefined)[] {
  const custom = new Map<number, DateParts | undefined>();
  const styles: (DateParts | undefined)[] = [];
  let inCellFormats = false;
  for (const token of scanXml(xml)) {
    if (token.kind === "close" && token.name === "cellXfs") {
      inCellFormats = false;
    }
    if (token.kind !== "open") continue;
    const value = (name: string) => getXmlAttribute(token.attributes, name);
    if (token.name === "numFmt") {
      custom.set(
        Number(value("numFmtId")),
        getDateParts(value("formatCode") ?? ""),
      );
    } else if (token.name === "cellXfs") {
      inCellFormats = true;
    } else if (token.name === "xf" && inCellFormats) {
      const id = Number(value("numFmtId") ?? 0);
      styles.push(custom.has(id) ? custom.get(id) : getBuiltInParts(id));
    }
  }
  return styles;
}

const pad = (value: number) => String(value).padStart(2, "0");

/** Writes the day number that Excel stores as a date people can read. */
export function formatExcelDate(
  serial: number,
  parts: DateParts,
  startsIn1904: boolean,
): string | undefined {
  if (!Number.isFinite(serial) || serial < 0 || serial > 2_958_466) {
    return undefined;
  }
  let days = Math.floor(serial);
  let seconds = Math.round((serial - days) * 86_400);
  if (seconds === 86_400) {
    days += 1;
    seconds = 0;
  }
  const minutes = Math.floor(seconds / 60) % 60;
  const hours = Math.floor(seconds / 3600);
  const clock = `:${pad(minutes)}:${pad(seconds % 60)}`;
  if (parts === "elapsed") return `${days * 24 + hours}${clock}`;
  const time = `${pad(hours)}${clock}`;
  if (parts === "time") return time;

  let date: string;
  if (!startsIn1904 && days === 60) {
    // Excel believes that 1900 was a leap year.
    date = "1900-02-29";
  } else {
    const offset = startsIn1904 ? 24_107 : days < 60 ? 25_568 : 25_569;
    date = new Date((days - offset) * 86_400_000).toISOString().slice(0, 10);
  }
  return parts === "both" || seconds > 0 ? `${date} ${time}` : date;
}
