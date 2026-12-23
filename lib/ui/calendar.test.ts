import { describe, expect, it } from "vitest";

import {
  addDays,
  addMonths,
  daysInMonth,
  formatDate,
  formatDateInput,
  formatTimeInput,
  monthGrid,
  parseDate,
  parseTime,
} from "./calendar";

describe("calendar dates", () => {
  it("accepts real dates only", () => {
    expect(parseDate("2024-02-29")).toEqual({ year: 2024, month: 2, day: 29 });
    expect(parseDate("2023-02-29")).toBeUndefined();
    expect(parseDate("2024-13-01")).toBeUndefined();
    expect(parseDate("2024-1-1")).toBeUndefined();
  });

  it("round-trips through text", () => {
    expect(formatDate({ year: 987, month: 3, day: 4 })).toBe("0987-03-04");
    expect(formatDate(parseDate("2026-12-23")!)).toBe("2026-12-23");
  });

  it("knows leap years", () => {
    expect(daysInMonth(2000, 2)).toBe(29);
    expect(daysInMonth(1900, 2)).toBe(28);
  });

  it("moves across month, year, and leap-day boundaries", () => {
    expect(formatDate(addDays({ year: 2024, month: 2, day: 28 }, 1))).toBe(
      "2024-02-29",
    );
    expect(formatDate(addDays({ year: 2025, month: 1, day: 1 }, -1))).toBe(
      "2024-12-31",
    );
    expect(formatDate(addMonths({ year: 2024, month: 1, day: 31 }, 1))).toBe(
      "2024-02-29",
    );
    expect(formatDate(addMonths({ year: 2024, month: 1, day: 15 }, -1))).toBe(
      "2023-12-15",
    );
  });

  it("lays a month out in full weeks from Monday", () => {
    const weeks = monthGrid(2024, 9); // 1 September 2024 is a Sunday.
    expect(weeks[0]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      1,
    ]);
    expect(weeks.every((week) => week.length === 7)).toBe(true);
    expect(weeks.flat().filter(Boolean)).toHaveLength(30);
  });
});

describe("typed dates and times", () => {
  it("adds separators while digits are typed", () => {
    expect(formatDateInput("1990")).toBe("1990");
    expect(formatDateInput("199002")).toBe("1990-02");
    expect(formatDateInput("19900215")).toBe("1990-02-15");
    expect(formatDateInput("1990-02-15")).toBe("1990-02-15");
    expect(formatDateInput("1990/2/5")).toBe("1990-02-05");
  });

  it("formats and checks times", () => {
    expect(formatTimeInput("0930")).toBe("09:30");
    expect(formatTimeInput("09")).toBe("09");
    expect(parseTime("23:59")).toEqual({ hours: 23, minutes: 59 });
    expect(parseTime("24:00")).toBeUndefined();
    expect(parseTime("9:60")).toBeUndefined();
  });
});
