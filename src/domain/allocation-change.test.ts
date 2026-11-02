import { describe, expect, it } from "vitest";
import { planChangeFromToday, valueOnDay, type PlannedRow } from "./allocation-change";

const TODAY = "2026-11-02";
const YESTERDAY = "2026-11-01";

function row(overrides: Partial<PlannedRow> = {}): PlannedRow {
  return { id: "a", startDate: "2026-01-01", endDate: null, mfte: 500, ...overrides };
}

describe("planChangeFromToday", () => {
  it("keeps the old value on record up to yesterday, and starts the new one today", () => {
    expect(planChangeFromToday([row()], 300, TODAY)).toEqual([
      { type: "end", id: "a", endDate: YESTERDAY },
      { type: "create", startDate: TODAY, endDate: null, mfte: 300 },
    ]);
  });

  it("keeps an existing end date on the new record", () => {
    const [, created] = planChangeFromToday([row({ endDate: "2027-01-31" })], 300, TODAY);
    expect(created).toEqual({ type: "create", startDate: TODAY, endDate: "2027-01-31", mfte: 300 });
  });

  it("ends the record when set to zero", () => {
    expect(planChangeFromToday([row()], 0, TODAY)).toEqual([{ type: "end", id: "a", endDate: YESTERDAY }]);
  });

  it("does nothing when the value hasn't changed", () => {
    expect(planChangeFromToday([row()], 500, TODAY)).toEqual([]);
  });

  it("updates in place a record that started today, as it has no history", () => {
    expect(planChangeFromToday([row({ startDate: TODAY })], 300, TODAY)).toEqual([{ type: "update", id: "a", mfte: 300 }]);
  });

  it("removes a record that started today when set to zero, as ending it yesterday would be impossible", () => {
    expect(planChangeFromToday([row({ startDate: TODAY })], 0, TODAY)).toEqual([{ type: "delete", id: "a" }]);
  });

  it("creates an open-ended record where there's none", () => {
    expect(planChangeFromToday([], 300, TODAY)).toEqual([{ type: "create", startDate: TODAY, endDate: null, mfte: 300 }]);
  });

  it("does nothing when setting zero where there's none", () => {
    expect(planChangeFromToday([], 0, TODAY)).toEqual([]);
  });

  it("ignores records that have already ended", () => {
    expect(planChangeFromToday([row({ endDate: "2026-10-31" })], 300, TODAY)).toEqual([{ type: "create", startDate: TODAY, endDate: null, mfte: 300 }]);
  });

  it("treats a record ending today as current", () => {
    expect(planChangeFromToday([row({ endDate: TODAY })], 300, TODAY)[0]).toEqual({ type: "end", id: "a", endDate: YESTERDAY });
  });

  it("stops short of a later record, so the two can't overlap", () => {
    expect(planChangeFromToday([row({ id: "later", startDate: "2027-01-01" })], 300, TODAY)).toEqual([{ type: "create", startDate: TODAY, endDate: "2026-12-31", mfte: 300 }]);
  });

  it("leaves a later record alone when ending the current one", () => {
    const rows = [row({ id: "now", endDate: "2026-12-31" }), row({ id: "later", startDate: "2027-01-01" })];
    expect(planChangeFromToday(rows, 0, TODAY)).toEqual([{ type: "end", id: "now", endDate: YESTERDAY }]);
  });

  it("orders the end before the create, so the database's overlap rule is never tripped", () => {
    expect(planChangeFromToday([row()], 300, TODAY).map((change) => change.type)).toEqual(["end", "create"]);
  });

  it.each([-1, 1.5, Number.NaN])("rejects %s", (value) => {
    expect(() => planChangeFromToday([], value, TODAY)).toThrow(/whole number/);
  });
});

describe("valueOnDay", () => {
  it("reads the record in force", () => {
    const rows = [row({ endDate: "2026-10-31", mfte: 200 }), row({ id: "b", startDate: "2026-11-01", mfte: 400 })];
    expect(valueOnDay(rows, TODAY)).toBe(400);
    expect(valueOnDay(rows, "2026-10-31")).toBe(200);
  });

  it("is zero with none in force", () => {
    expect(valueOnDay([row({ startDate: "2027-01-01" })], TODAY)).toBe(0);
    expect(valueOnDay([], TODAY)).toBe(0);
  });
});
