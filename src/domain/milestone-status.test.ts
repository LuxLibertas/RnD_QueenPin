import { describe, expect, it } from "vitest";
import { daysLate, effectiveDate, isDelayed, isDueWithin, isOverdue, varianceDays, type MilestoneDates } from "./milestone-status";

const TODAY = "2026-11-02";

function milestone(overrides: Partial<MilestoneDates>): MilestoneDates {
  return { status: "in_progress", baselineDate: null, forecastDate: null, actualDate: null, ...overrides };
}

describe("effectiveDate", () => {
  it("prefers actual, then forecast, then baseline", () => {
    expect(effectiveDate(milestone({ baselineDate: "2026-01-01" }))).toBe("2026-01-01");
    expect(effectiveDate(milestone({ baselineDate: "2026-01-01", forecastDate: "2026-02-01" }))).toBe("2026-02-01");
    expect(effectiveDate(milestone({ baselineDate: "2026-01-01", forecastDate: "2026-02-01", actualDate: "2026-03-01" }))).toBe("2026-03-01");
  });

  it("is null when no date is set", () => {
    expect(effectiveDate(milestone({}))).toBeNull();
  });
});

describe("isOverdue", () => {
  it("is true when the forecast has passed", () => {
    expect(isOverdue(milestone({ forecastDate: "2026-11-01" }), TODAY)).toBe(true);
  });

  it("is false on the day itself", () => {
    expect(isOverdue(milestone({ forecastDate: TODAY }), TODAY)).toBe(false);
  });

  it("follows the forecast, not the baseline", () => {
    expect(isOverdue(milestone({ baselineDate: "2026-10-01", forecastDate: "2026-12-01" }), TODAY)).toBe(false);
  });

  it("is false once completed, even if completed late", () => {
    expect(isOverdue(milestone({ status: "completed", forecastDate: "2026-01-01", actualDate: "2026-06-01" }), TODAY)).toBe(false);
  });

  it("is false with no dates", () => {
    expect(isOverdue(milestone({}), TODAY)).toBe(false);
  });
});

describe("isDueWithin", () => {
  it("includes today and the last day of the window", () => {
    expect(isDueWithin(milestone({ forecastDate: TODAY }), TODAY, 30)).toBe(true);
    expect(isDueWithin(milestone({ forecastDate: "2026-12-02" }), TODAY, 30)).toBe(true);
    expect(isDueWithin(milestone({ forecastDate: "2026-12-03" }), TODAY, 30)).toBe(false);
  });

  it("leaves out overdue and completed milestones", () => {
    expect(isDueWithin(milestone({ forecastDate: "2026-11-01" }), TODAY, 30)).toBe(false);
    expect(isDueWithin(milestone({ status: "completed", forecastDate: TODAY, actualDate: TODAY }), TODAY, 30)).toBe(false);
  });
});

describe("varianceDays", () => {
  it("measures forecast against baseline, positive when later", () => {
    expect(varianceDays(milestone({ baselineDate: "2026-11-01", forecastDate: "2026-11-22" }))).toBe(21);
    expect(varianceDays(milestone({ baselineDate: "2026-11-22", forecastDate: "2026-11-01" }))).toBe(-21);
  });

  it("uses the actual date once there is one", () => {
    expect(varianceDays(milestone({ status: "completed", baselineDate: "2026-11-01", forecastDate: "2026-11-22", actualDate: "2026-11-03" }))).toBe(2);
  });

  it("is null for an uncommitted milestone", () => {
    expect(varianceDays(milestone({ forecastDate: "2026-11-22" }))).toBeNull();
  });
});

describe("daysLate and isDelayed", () => {
  it("counts a forecast later than baseline", () => {
    const slipped = milestone({ baselineDate: "2026-10-26", forecastDate: "2026-11-16" });
    expect(daysLate(slipped, TODAY)).toBe(21);
    expect(isDelayed(slipped, TODAY)).toBe(true);
  });

  it("runs to today when the forecast has already passed", () => {
    const stuck = milestone({ baselineDate: "2026-10-03", forecastDate: "2026-10-03" });
    expect(daysLate(stuck, TODAY)).toBe(30);
    expect(isDelayed(stuck, TODAY)).toBe(true);
  });

  it("isn't late when on baseline, or ahead of it", () => {
    expect(isDelayed(milestone({ baselineDate: "2026-12-01", forecastDate: "2026-12-01" }), TODAY)).toBe(false);
    expect(daysLate(milestone({ baselineDate: "2026-12-10", forecastDate: "2026-12-01" }), TODAY)).toBe(0);
  });

  it("isn't late on the day itself", () => {
    expect(isDelayed(milestone({ baselineDate: TODAY, forecastDate: TODAY }), TODAY)).toBe(false);
  });

  it("measures an uncommitted milestone from its forecast", () => {
    expect(daysLate(milestone({ forecastDate: "2026-10-31" }), TODAY)).toBe(2);
    expect(daysLate(milestone({ forecastDate: "2026-12-31" }), TODAY)).toBe(0);
  });

  it("measures a baseline with no forecast", () => {
    expect(daysLate(milestone({ baselineDate: "2026-10-31" }), TODAY)).toBe(2);
  });

  it("is zero once completed, and with no dates", () => {
    expect(isDelayed(milestone({ status: "completed", baselineDate: "2026-01-01", actualDate: "2026-06-01" }), TODAY)).toBe(false);
    expect(daysLate(milestone({}), TODAY)).toBe(0);
  });
});
