import { describe, expect, it } from "vitest";
import { consumptionMonths, resourceConsumption, standingCorrections, type ActualCorrection, type ConsumptionFacts } from "./resource-consumption";

// A Monday. November so far holds 11 weekdays.
const TODAY = "2026-11-16";

function facts(overrides: Partial<ConsumptionFacts> = {}): ConsumptionFacts {
  return {
    people: [{ id: "a", name: "Anika", isArchived: false }, { id: "c", name: "Chiara", isArchived: false }],
    workItems: [{ id: "kit", name: "Kit", kind: "project", isArchived: false, isCurrent: true }],
    allocations: [],
    requirements: [],
    corrections: [],
    ...overrides,
  };
}

function correction(overrides: Partial<ActualCorrection> = {}): ActualCorrection {
  return { id: "x", personId: "a", workItemId: "kit", month: "2026-10-01", mfte: 100, note: "", supersedesId: null, ...overrides };
}

describe("consumptionMonths", () => {
  it("runs oldest first and stops this month at today", () => {
    expect(consumptionMonths(TODAY, 3)).toEqual([
      { month: "2026-09-01", start: "2026-09-01", end: "2026-09-30" },
      { month: "2026-10-01", start: "2026-10-01", end: "2026-10-31" },
      { month: "2026-11-01", start: "2026-11-01", end: TODAY },
    ]);
  });

  it("leaves out this month when no weekday has happened yet", () => {
    // 1 Nov 2026 is a Sunday.
    expect(consumptionMonths("2026-11-01", 2).map((month) => month.month)).toEqual(["2026-10-01"]);
  });

  it("crosses a year end", () => {
    expect(consumptionMonths("2027-01-15", 2).map((month) => month.month)).toEqual(["2026-12-01", "2027-01-01"]);
  });
});

describe("standingCorrections", () => {
  it("keeps only the record nothing has superseded", () => {
    const rows = [correction({ id: "1", mfte: 100 }), correction({ id: "2", mfte: 200, supersedesId: "1" }), correction({ id: "3", mfte: 300, supersedesId: "2" })];
    expect(standingCorrections(rows).map((row) => row.mfte)).toEqual([300]);
  });
});

describe("resourceConsumption", () => {
  const planned = { personId: "a", workItemId: "kit", start: "2026-01-01", end: null, mfte: 500 };

  it("treats a month with no correction as planned, and says it's uncorrected", () => {
    const { work } = resourceConsumption(facts({ allocations: [planned] }), TODAY, 2);
    expect(work[0]?.months[0]).toEqual({ requiredMfte: null, plannedMfte: 500, actualMfte: 500, isCorrected: false });
  });

  it("uses a correction for that month only, and adds it up the work item", () => {
    const { work } = resourceConsumption(
      facts({
        allocations: [planned, { personId: "c", workItemId: "kit", start: "2026-01-01", end: null, mfte: 200 }],
        corrections: [correction({ mfte: 100, note: "Cell line failed" })],
      }),
      TODAY,
      2,
    );
    expect(work[0]?.months[0]).toMatchObject({ plannedMfte: 700, actualMfte: 300, isCorrected: true });
    expect(work[0]?.months[1]).toMatchObject({ plannedMfte: 700, actualMfte: 700, isCorrected: false });
    expect(work[0]?.people.find((person) => person.personId === "a")?.months[0]).toEqual({ plannedMfte: 500, actualMfte: 100, isCorrected: true, note: "Cell line failed" });
  });

  it("lets a correction say nothing was spent, which is different from no correction", () => {
    const { work } = resourceConsumption(facts({ allocations: [planned], corrections: [correction({ mfte: 0 })] }), TODAY, 2);
    expect(work[0]?.months[0]).toMatchObject({ plannedMfte: 500, actualMfte: 0, isCorrected: true });
  });

  it("shows time spent that was never planned", () => {
    const { work } = resourceConsumption(facts({ corrections: [correction({ personId: "c", mfte: 300 })] }), TODAY, 2);
    expect(work[0]?.months[0]).toMatchObject({ plannedMfte: 0, actualMfte: 300, isCorrected: true });
    expect(work[0]?.people.map((person) => person.personName)).toEqual(["Chiara"]);
  });

  it("averages a change of plan part-way through a month, by weekday", () => {
    const allocations = [
      { personId: "a", workItemId: "kit", start: "2026-01-01", end: "2026-10-15", mfte: 1000 },
      { personId: "a", workItemId: "kit", start: "2026-10-16", end: null, mfte: 0 },
    ];
    const { work } = resourceConsumption(facts({ allocations }), TODAY, 2);
    // Eleven of October 2026's 22 weekdays fall on or before the 15th.
    expect(work[0]?.months[0]?.plannedMfte).toBe(500);
  });

  it("keeps finished, stopped and archived work, and archived people: that time was spent", () => {
    const { work } = resourceConsumption(
      facts({
        people: [{ id: "gone", name: "Gone", isArchived: true }],
        workItems: [
          { id: "old", name: "Old", kind: "project", isArchived: true, isCurrent: false },
          { id: "stopped", name: "Stopped", kind: "project", isArchived: false, isCurrent: false },
        ],
        allocations: [
          { personId: "gone", workItemId: "old", start: "2026-01-01", end: "2026-10-31", mfte: 400 },
          { personId: "gone", workItemId: "stopped", start: "2026-01-01", end: "2026-10-31", mfte: 300 },
        ],
      }),
      TODAY,
      2,
    );
    expect(work.map((item) => [item.name, item.isArchived, item.isCurrent])).toEqual([
      ["Old", true, false],
      ["Stopped", false, false],
    ]);
    expect(work[0]?.people[0]).toMatchObject({ personName: "Gone", isPersonArchived: true });
  });

  it("compares with what was required in that month, and null means none was set", () => {
    const requirements = [{ workItemId: "kit", skillId: null, start: "2026-10-01", end: "2026-10-31", mfte: 800 }];
    const { work } = resourceConsumption(facts({ allocations: [planned], requirements }), TODAY, 2);
    expect(work[0]?.months.map((month) => month.requiredMfte)).toEqual([800, 0]);
    expect(resourceConsumption(facts({ allocations: [planned] }), TODAY, 2).work[0]?.months[0]?.requiredMfte).toBeNull();
  });

  it("leaves out work with nothing in the months looked at, including missing dates in the past", () => {
    const { work } = resourceConsumption(facts({ allocations: [{ personId: "a", workItemId: "kit", start: "2020-01-01", end: "2020-12-31", mfte: 500 }] }), TODAY, 2);
    expect(work).toEqual([]);
  });

  it("ignores a correction outside the months looked at", () => {
    const { work } = resourceConsumption(facts({ corrections: [correction({ month: "2020-01-01" })] }), TODAY, 2);
    expect(work).toEqual([]);
  });

  it("is empty for an empty database", () => {
    expect(resourceConsumption(facts({ people: [], workItems: [] }), TODAY, 2).work).toEqual([]);
  });
});
