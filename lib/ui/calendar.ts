/** Calendar dates as plain `YYYY-MM-DD` text, so time zones cannot shift them. */

export interface CalendarDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

export const monthNames = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export const weekdayNames = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

export const minimumYear = 1900;
export const maximumYear = 2100;

export function daysInMonth(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function formatDate({ year, month, day }: CalendarDate) {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function parseDate(value: string): CalendarDate | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return undefined;
  const [year, month, day] = match.slice(1).map(Number) as [
    number,
    number,
    number,
  ];
  return month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= daysInMonth(year, month)
    ? { year, month, day }
    : undefined;
}

/** Adds the dashes while someone types digits: 19900215 becomes 1990-02-15. */
export function formatDateInput(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 8);
  // Text that already has its own separators keeps single-digit parts intact.
  const parts = value.split(/[-/. ]/);
  if (parts.length === 3 && /^\d{4}$/.test(parts[0]!) && parts[2]) {
    return [parts[0], ...parts.slice(1).map((part) => part.padStart(2, "0"))]
      .join("-")
      .slice(0, 10);
  }
  return [digits.slice(0, 4), digits.slice(4, 6), digits.slice(6)]
    .filter(Boolean)
    .join("-");
}

export function addDays(date: CalendarDate, amount: number): CalendarDate {
  const next = new Date(Date.UTC(date.year, date.month - 1, date.day + amount));
  return {
    year: next.getUTCFullYear(),
    month: next.getUTCMonth() + 1,
    day: next.getUTCDate(),
  };
}

/** Moves by months and keeps the day valid: 31 January + 1 is 28 February. */
export function addMonths(date: CalendarDate, amount: number): CalendarDate {
  const index = date.year * 12 + date.month - 1 + amount;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return { year, month, day: Math.min(date.day, daysInMonth(year, month)) };
}

/** Weeks of a month, Monday first, with blanks before and after. */
export function monthGrid(year: number, month: number) {
  const offset = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const cells: (number | undefined)[] = [
    ...Array.from({ length: offset }, () => undefined),
    ...Array.from(
      { length: daysInMonth(year, month) },
      (_, index) => index + 1,
    ),
  ];
  while (cells.length % 7 !== 0) cells.push(undefined);
  return Array.from({ length: cells.length / 7 }, (_, week) =>
    cells.slice(week * 7, week * 7 + 7),
  );
}

/** Splits and joins the `YYYY-MM-DDTHH:mm` value of a local date and time. */
export function splitDateTime(value: string) {
  const [date = "", time = ""] = value.split("T");
  return { date, time };
}

export function parseTime(value: string) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return undefined;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours <= 23 && minutes <= 59 ? { hours, minutes } : undefined;
}

export function formatTimeInput(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 4);
  return digits.length > 2
    ? `${digits.slice(0, 2)}:${digits.slice(2)}`
    : digits;
}
