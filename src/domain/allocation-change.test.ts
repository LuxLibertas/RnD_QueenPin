import { describe, expect, it } from "vitest";
import { applyRowChanges, paintPeriod, planChangeFromToday, valueOnDay, type PlannedRow } from "./allocation-change";
import { addDays } from "./calendar-date";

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

describe("paintPeriod", () => {
  const START = "2027-01-01";
  const END = "2027-03-31";

  it("cuts an open-ended record around the period, and the remainder carries on at the old value", () => {
    expect(paintPeriod([row()], { startDate: START, endDate: END, mfte: 800 })).toEqual([
      { type: "end", id: "a", endDate: "2026-12-31" },
      { type: "create", startDate: START, endDate: END, mfte: 800 },
      { type: "create", startDate: "2027-04-01", endDate: null, mfte: 500, fromId: "a" },
    ]);
  });

  it("takes over everything from the start when the period is open-ended", () => {
    const rows = [row({ endDate: "2027-01-31" }), row({ id: "b", startDate: "2027-02-01", mfte: 100 })];
    expect(paintPeriod(rows, { startDate: START, endDate: null, mfte: 800 })).toEqual([
      { type: "end", id: "a", endDate: "2026-12-31" },
      { type: "delete", id: "b" },
      { type: "create", startDate: START, endDate: null, mfte: 800 },
    ]);
  });

  it("replaces a record inside the period", () => {
    const rows = [row({ startDate: "2027-02-01", endDate: "2027-02-28" })];
    expect(paintPeriod(rows, { startDate: START, endDate: END, mfte: 800 })).toEqual([
      { type: "delete", id: "a" },
      { type: "create", startDate: START, endDate: END, mfte: 800 },
    ]);
  });

  it("replaces a record that starts inside the period and keeps what's left of it afterwards", () => {
    const rows = [row({ startDate: "2027-02-01", endDate: "2027-06-30" })];
    expect(paintPeriod(rows, { startDate: START, endDate: END, mfte: 800 })).toEqual([
      { type: "delete", id: "a" },
      { type: "create", startDate: START, endDate: END, mfte: 800 },
      { type: "create", startDate: "2027-04-01", endDate: "2027-06-30", mfte: 500, fromId: "a" },
    ]);
  });

  it("leaves records outside the period alone", () => {
    const rows = [row({ endDate: "2026-12-31" }), row({ id: "b", startDate: "2027-04-01" })];
    expect(paintPeriod(rows, { startDate: START, endDate: END, mfte: 800 })).toEqual([{ type: "create", startDate: START, endDate: END, mfte: 800 }]);
  });

  it("treats a record ending on the first day, or starting on the last, as overlapping", () => {
    const rows = [row({ endDate: START }), row({ id: "b", startDate: END, endDate: END })];
    expect(paintPeriod(rows, { startDate: START, endDate: END, mfte: 800 })).toEqual([
      { type: "end", id: "a", endDate: "2026-12-31" },
      { type: "delete", id: "b" },
      { type: "create", startDate: START, endDate: END, mfte: 800 },
    ]);
  });

  it("leaves a gap for zero", () => {
    expect(paintPeriod([row()], { startDate: START, endDate: END, mfte: 0 })).toEqual([
      { type: "end", id: "a", endDate: "2026-12-31" },
      { type: "create", startDate: "2027-04-01", endDate: null, mfte: 500, fromId: "a" },
    ]);
  });

  it("keeps a zero as a record when asked, which is how a scenario says removed", () => {
    expect(paintPeriod([], { startDate: START, endDate: END, mfte: 0 }, { keepZero: true })).toEqual([{ type: "create", startDate: START, endDate: END, mfte: 0 }]);
  });

  it("does nothing when the value already holds across the period, or there's nothing to clear", () => {
    expect(paintPeriod([row()], { startDate: START, endDate: END, mfte: 500 })).toEqual([]);
    expect(paintPeriod([row()], { startDate: START, endDate: null, mfte: 500 })).toEqual([]);
    expect(paintPeriod([], { startDate: START, endDate: END, mfte: 0 })).toEqual([]);
  });

  it("still changes a closed record when the new period runs past its end", () => {
    const rows = [row({ endDate: "2027-01-31" })];
    expect(paintPeriod(rows, { startDate: START, endDate: null, mfte: 500 })).toEqual([
      { type: "end", id: "a", endDate: "2026-12-31" },
      { type: "create", startDate: START, endDate: null, mfte: 500 },
    ]);
  });

  it("never changes a day before the period, and never leaves an overlap", () => {
    const rows = [row({ endDate: "2026-11-30", mfte: 200 }), row({ id: "b", startDate: "2026-12-01", endDate: "2027-01-31", mfte: 300 }), row({ id: "c", startDate: "2027-02-01", mfte: 400 })];
    const periods = [
      { startDate: "2026-11-15", endDate: "2026-12-15", mfte: 900 },
      { startDate: "2027-01-10", endDate: null, mfte: 900 },
      { startDate: "2026-12-01", endDate: "2027-01-31", mfte: 0 },
    ];
    const ids = (() => {
      let next = 0;
      return () => `new-${(next += 1)}`;
    })();
    for (const period of periods) {
      const after = applyRowChanges(rows, paintPeriod(rows, period), ids);
      for (let day = "2026-10-01"; day <= "2027-06-30"; day = addDays(day, 1)) {
        const inForce = after.filter((candidate) => candidate.startDate <= day && (candidate.endDate === null || candidate.endDate >= day));
        expect(inForce.length).toBeLessThanOrEqual(1);
        const isInPeriod = day >= period.startDate && (period.endDate === null || day <= period.endDate);
        expect(valueOnDay(after, day)).toBe(isInPeriod ? period.mfte : valueOnDay(rows, day));
      }
    }
  });

  it("rejects bad values and backwards periods", () => {
    expect(() => paintPeriod([], { startDate: START, endDate: null, mfte: 1.5 })).toThrow(/whole number/);
    expect(() => paintPeriod([], { startDate: END, endDate: START, mfte: 1 })).toThrow(/before it starts/);
  });
});

describe("applyRowChanges", () => {
  it("gives the same records the database would end up with", () => {
    const changes = paintPeriod([row()], { startDate: "2027-01-01", endDate: "2027-01-31", mfte: 800 });
    expect(applyRowChanges([row()], changes, () => "new")).toEqual([
      { id: "a", startDate: "2026-01-01", endDate: "2026-12-31", mfte: 500 },
      { id: "new", startDate: "2027-01-01", endDate: "2027-01-31", mfte: 800 },
      { id: "new", startDate: "2027-02-01", endDate: null, mfte: 500 },
    ]);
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
