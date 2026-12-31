import { describe, expect, it } from "vitest";
import {
  addDays,
  addMonths,
  daysBetween,
  endOfMonth,
  formatMonth,
  isCalendarDate,
  isWeekday,
  localCalendarDate,
  rangesOverlap,
  startOfMonth,
  weekdaysInOverlap,
} from "./calendar-date";

describe("months", () => {
  it("finds the first and last of a month, including a leap February", () => {
    expect(startOfMonth("2028-02-15")).toBe("2028-02-01");
    expect(endOfMonth("2028-02-15")).toBe("2028-02-29");
    expect(endOfMonth("2027-02-15")).toBe("2027-02-28");
  });

  it("adds months across a year end, landing on the first even from the 31st", () => {
    expect(addMonths("2026-12-31", 1)).toBe("2027-01-01");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-01");
    expect(addMonths("2027-01-15", -1)).toBe("2026-12-01");
  });

  it("names a month", () => {
    expect(formatMonth("2026-11-01")).toBe("Nov 2026");
  });

  it("rejects an impossible date", () => {
    expect(() => startOfMonth("2026-02-30")).toThrow(/Invalid/);
  });
});

describe("isCalendarDate", () => {
  it("accepts real dates, including a leap day", () => {
    expect(isCalendarDate("2026-11-02")).toBe(true);
    expect(isCalendarDate("2028-02-29")).toBe(true);
  });

  it("rejects impossible or malformed dates", () => {
    expect(isCalendarDate("2026-02-30")).toBe(false);
    expect(isCalendarDate("2026-13-01")).toBe(false);
    expect(isCalendarDate("2026-1-1")).toBe(false);
    expect(isCalendarDate("2026-11-02T00:00:00Z")).toBe(false);
    expect(isCalendarDate("")).toBe(false);
  });
});

describe("years outside 1900 to 2999", () => {
  it("aren't accepted as input, so a mistyped year can't be saved", () => {
    for (const date of ["0000-01-01", "0026-11-02", "0099-12-31", "1899-12-31", "3000-01-01"]) expect(isCalendarDate(date)).toBe(false);
    expect(isCalendarDate("1900-01-01")).toBe(true);
    expect(isCalendarDate("2999-12-31")).toBe(true);
  });

  it("still calculate correctly, so one saved earlier can't break a page", () => {
    expect(addDays("0026-11-02", 1)).toBe("0026-11-03");
    expect(daysBetween("0026-11-02", "2026-11-02")).toBe(730_485);
    expect(addMonths("0026-12-31", 1)).toBe("0027-01-01");
    expect(endOfMonth("0024-02-10")).toBe("0024-02-29");
    expect(isWeekday("0026-11-02")).toBe(isWeekday("0426-11-02"));
  });
});

describe("addDays and daysBetween", () => {
  it("crosses months, years and leap days", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("is signed", () => {
    expect(daysBetween("2026-11-02", "2026-11-12")).toBe(10);
    expect(daysBetween("2026-11-12", "2026-11-02")).toBe(-10);
    expect(daysBetween("2026-11-02", "2026-11-02")).toBe(0);
  });

  it("does not drift across daylight-saving changes", () => {
    expect(daysBetween("2026-03-28", "2026-03-30")).toBe(2);
    expect(addDays("2026-10-24", 2)).toBe("2026-10-26");
  });

  it("throws on invalid input rather than returning a wrong date", () => {
    expect(() => addDays("not-a-date", 1)).toThrow(/Invalid calendar date/);
  });
});

describe("isWeekday", () => {
  it("separates weekdays from weekends", () => {
    expect(isWeekday("2026-11-02")).toBe(true); // Monday
    expect(isWeekday("2026-11-07")).toBe(false); // Saturday
    expect(isWeekday("2026-11-08")).toBe(false); // Sunday
  });
});

describe("localCalendarDate", () => {
  it("uses local components, not UTC", () => {
    expect(localCalendarDate(new Date(2026, 10, 2, 23, 30))).toBe("2026-11-02");
    expect(localCalendarDate(new Date(2026, 0, 1, 0, 30))).toBe("2026-01-01");
  });
});

describe("rangesOverlap", () => {
  const range = (start: string, end: string | null) => ({ start, end });

  it("treats shared end days as overlapping", () => {
    expect(rangesOverlap(range("2026-01-01", "2026-01-31"), range("2026-01-31", "2026-02-28"))).toBe(true);
  });

  it("treats adjacent ranges as separate", () => {
    expect(rangesOverlap(range("2026-01-01", "2026-01-31"), range("2026-02-01", "2026-02-28"))).toBe(false);
  });

  it("treats a null end as open-ended", () => {
    expect(rangesOverlap(range("2026-01-01", null), range("2030-01-01", "2030-12-31"))).toBe(true);
    expect(rangesOverlap(range("2026-01-01", null), range("2020-01-01", "2020-12-31"))).toBe(false);
    expect(rangesOverlap(range("2026-01-01", null), range("2020-01-01", null))).toBe(true);
  });
});

describe("weekdaysInOverlap", () => {
  const november = { start: "2026-11-01", end: "2026-11-30" };

  it("counts only weekdays inside the window", () => {
    expect(weekdaysInOverlap({ start: "2026-11-02", end: "2026-11-08" }, november)).toBe(5);
  });

  it("clips an open-ended range to the window", () => {
    expect(weekdaysInOverlap({ start: "2026-01-01", end: null }, november)).toBe(21);
  });

  it("returns zero when there is no overlap", () => {
    expect(weekdaysInOverlap({ start: "2026-12-01", end: "2026-12-31" }, november)).toBe(0);
  });

  it("returns zero for a weekend-only range", () => {
    expect(weekdaysInOverlap({ start: "2026-11-07", end: "2026-11-08" }, november)).toBe(0);
  });
});
