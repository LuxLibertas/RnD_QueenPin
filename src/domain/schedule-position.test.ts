import { describe, expect, it } from "vitest";
import { schedulePosition, type ProjectDates } from "./schedule-position";
import type { MilestoneDates } from "./milestone-status";

const TODAY = "2026-11-02";
const noDates: ProjectDates = { baselineEndDate: null, forecastEndDate: null, actualEndDate: null };

function milestone(overrides: Partial<MilestoneDates & { isCritical: boolean }>) {
  return { status: "in_progress" as const, baselineDate: "2026-12-01", forecastDate: "2026-12-01", actualDate: null, isCritical: true, ...overrides };
}

describe("schedulePosition", () => {
  it("takes the worst slip among unfinished critical milestones", () => {
    const position = schedulePosition(noDates, [milestone({ forecastDate: "2026-12-05" }), milestone({ forecastDate: "2026-12-22" }), milestone({})], TODAY);
    expect(position).toEqual({ basis: "critical_milestones", slipDays: 21, milestoneCount: 3 });
  });

  it("reads zero when critical milestones are on baseline", () => {
    expect(schedulePosition(noDates, [milestone({})], TODAY)).toMatchObject({ slipDays: 0 });
  });

  it("isn't affected by how many milestones are done, so it can't be a completion percentage", () => {
    const done = milestone({ status: "completed", actualDate: "2026-06-01", baselineDate: "2026-01-01", forecastDate: "2026-01-01" });
    const withDone = schedulePosition(noDates, [done, done, done, milestone({})], TODAY);
    const withoutDone = schedulePosition(noDates, [milestone({})], TODAY);
    expect(withDone).toEqual(withoutDone);
  });

  it("ignores non-critical milestones", () => {
    const project = { baselineEndDate: "2027-01-01", forecastEndDate: "2027-01-01", actualEndDate: null };
    expect(schedulePosition(project, [milestone({ isCritical: false, forecastDate: "2027-05-01" })], TODAY)).toEqual({ basis: "end_date", slipDays: 0 });
  });

  it("ignores uncommitted critical milestones, which have no baseline to slip from", () => {
    const project = { baselineEndDate: "2027-01-01", forecastEndDate: "2027-02-01", actualEndDate: null };
    expect(schedulePosition(project, [milestone({ baselineDate: null })], TODAY)).toEqual({ basis: "end_date", slipDays: 31 });
  });

  it("falls back to the end date when all critical milestones are finished", () => {
    const project = { baselineEndDate: "2027-01-01", forecastEndDate: "2027-01-11", actualEndDate: null };
    const done = milestone({ status: "completed", actualDate: "2026-06-01" });
    expect(schedulePosition(project, [done], TODAY)).toEqual({ basis: "end_date", slipDays: 10 });
  });

  it("uses the actual end date once there is one, and can be ahead of plan", () => {
    const project = { baselineEndDate: "2027-01-11", forecastEndDate: "2027-05-01", actualEndDate: "2027-01-01" };
    expect(schedulePosition(project, [], TODAY)).toEqual({ basis: "end_date", slipDays: -10 });
  });

  it("is not set with no dates at all", () => {
    expect(schedulePosition(noDates, [], TODAY)).toEqual({ basis: "not_set" });
  });
});
