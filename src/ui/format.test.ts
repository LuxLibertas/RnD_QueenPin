import { describe, expect, it } from "vitest";
import { formatApproachCounts, formatAge, formatBytes, formatCapacityAgainst, formatDate, formatDateTime, formatMeasure, formatPercent, pluralise } from "./format";

describe("formatDate", () => {
  it("reads the stored text without any timezone conversion", () => {
    expect(formatDate("2026-11-02")).toBe("2 Nov 2026");
    expect(formatDate("2026-01-31")).toBe("31 Jan 2026");
    expect(formatDate("2026-12-01")).toBe("1 Dec 2026");
  });

  it("says when there's no date", () => {
    expect(formatDate(null)).toBe("Not set");
  });
});

describe("formatDateTime", () => {
  it("uses the same month names as formatDate", () => {
    expect(formatDateTime(new Date(2026, 8, 23, 9, 5).toISOString())).toBe("23 Sep 2026, 09:05");
  });
});

describe("formatApproachCounts", () => {
  it.each([
    [0, 0, "No current approaches"],
    [1, 0, "1 current approach, all with evidence"],
    [2, 0, "2 current approaches, all with evidence"],
    [1, 1, "1 current approach, with no evidence"],
    [2, 2, "2 current approaches, none with evidence"],
    [2, 1, "2 current approaches, 1 with no evidence"],
  ])("%i current, %i without", (current, withoutEvidence, text) => {
    expect(formatApproachCounts({ current, withoutEvidence })).toBe(text);
  });
});

describe("formatAge", () => {
  it("reads naturally", () => {
    expect(formatAge(0)).toBe("Today");
    expect(formatAge(1)).toBe("1 day ago");
    expect(formatAge(12)).toBe("12 days ago");
    expect(formatAge(null)).toBe("Never");
  });
});

describe("formatPercent", () => {
  it("rounds, and doesn't pretend at zero capacity", () => {
    expect(formatPercent(129.6)).toBe("130%");
    expect(formatPercent(null)).toBe("No capacity");
  });
});

describe("formatMeasure", () => {
  it("attaches percent signs and spaces other units", () => {
    expect(formatMeasure(41.5, "%")).toBe("41.5%");
    expect(formatMeasure(8, "EUR")).toBe("8 EUR");
    expect(formatMeasure(3, "")).toBe("3");
  });

  it("says when there's no value, and keeps a real zero", () => {
    expect(formatMeasure(null, "%")).toBe("No value");
    expect(formatMeasure(0, "%")).toBe("0%");
  });
});

describe("formatCapacityAgainst", () => {
  it("shows the same stored values in either unit", () => {
    expect(formatCapacityAgainst(500, 1500, "fte_percent", 40)).toBe("50 of 150% FTE");
    expect(formatCapacityAgainst(500, 1500, "hours_per_week", 40)).toBe("20 of 60 h/week");
  });
});

describe("formatBytes and pluralise", () => {
  it("scales bytes", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(1024 * 1024 * 1.5)).toBe("1.5 MB");
  });

  it("handles one, many and irregular plurals", () => {
    expect(pluralise(1, "day")).toBe("1 day");
    expect(pluralise(2, "day")).toBe("2 days");
    expect(pluralise(2, "person", "people")).toBe("2 people");
  });
});
