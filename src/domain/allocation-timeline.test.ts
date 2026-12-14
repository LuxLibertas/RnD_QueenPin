import { describe, expect, it } from "vitest";
import { NO_MONEY } from "./finance";
import { allocationTimeline, planningMonths } from "./allocation-timeline";
import type { PortfolioSnapshot, ProjectFacts } from "./portfolio";
import { DEFAULT_SETTINGS } from "./settings";

const TODAY = "2026-11-16";

function project(id: string, overrides: Partial<ProjectFacts> = {}): ProjectFacts {
  return {
    id,
    kind: "project",
    name: id,
    ownerId: null,
    priority: "medium",
    strategicImportance: "medium",
    isCritical: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    lastUpdatedAt: null,
    status: "active",
    baselineStartDate: null,
    baselineEndDate: null,
    forecastStartDate: null,
    forecastEndDate: null,
    actualStartDate: null,
    actualEndDate: null,
    ...overrides,
  };
}

function snapshot(overrides: Partial<PortfolioSnapshot> = {}): PortfolioSnapshot {
  return {
    people: [{ id: "p", name: "Pat", role: "", capacityMfte: 1000 }],
    workItems: [project("kit")],
    milestones: [],
    gates: [],
    signals: [],
    criteria: {},
    projectObjectiveLinks: [],
    archivedPeopleNames: {},
    risks: [],
    dependencies: [],
    personSkills: [],
    requiredSkills: [],
    approaches: [],
    allocations: [],
    unavailability: [],
    requirements: [], money: NO_MONEY,
    ...overrides,
  };
}

const SETTINGS = { ...DEFAULT_SETTINGS, planningHorizonMonths: 3 };

describe("planningMonths", () => {
  it("starts the current month today and takes later months whole", () => {
    expect(planningMonths(TODAY, 3)).toEqual([
      { month: "2026-11-01", start: TODAY, end: "2026-11-30" },
      { month: "2026-12-01", start: "2026-12-01", end: "2026-12-31" },
      { month: "2027-01-01", start: "2027-01-01", end: "2027-01-31" },
    ]);
  });

  it("skips a current month with no weekdays left, which would have nothing to average", () => {
    // 31 Oct 2026 is a Saturday, and the 31st the last day of the month.
    expect(planningMonths("2026-10-31", 1)).toEqual([{ month: "2026-11-01", start: "2026-11-01", end: "2026-11-30" }]);
  });

  it("crosses a year end", () => {
    expect(planningMonths("2026-12-30", 2).map((month) => month.month)).toEqual(["2026-12-01", "2027-01-01"]);
  });
});

describe("allocationTimeline", () => {
  it("shows a change part-way through the horizon in the month it happens", () => {
    const { people } = allocationTimeline(
      snapshot({
        allocations: [
          { personId: "p", workItemId: "kit", start: "2026-01-01", end: "2026-12-31", mfte: 500 },
          { personId: "p", workItemId: "kit", start: "2027-01-01", end: null, mfte: 800 },
        ],
      }),
      TODAY,
      SETTINGS,
    );
    expect(people[0]?.work[0]?.months).toEqual([500, 500, 800]);
  });

  it("averages a month a period only partly covers, by weekday", () => {
    // Twelve of December 2026's 23 weekdays fall on or before the 16th.
    const { people } = allocationTimeline(snapshot({ allocations: [{ personId: "p", workItemId: "kit", start: "2026-01-01", end: "2026-12-16", mfte: 1000 }] }), TODAY, SETTINGS);
    expect(people[0]?.work[0]?.months[1]).toBeCloseTo((1000 * 12) / 23);
  });

  it("marks someone over capacity only in the months they are", () => {
    const { people } = allocationTimeline(
      snapshot({
        allocations: [
          { personId: "p", workItemId: "kit", start: "2026-01-01", end: null, mfte: 800 },
          { personId: "p", workItemId: "other", start: "2027-01-01", end: null, mfte: 500 },
        ],
        workItems: [project("kit"), project("other")],
      }),
      TODAY,
      SETTINGS,
    );
    expect(people[0]?.months.map((month) => month.isOverCapacity)).toEqual([false, false, true]);
  });

  it("lets leave reduce the capacity of the month it falls in", () => {
    const { people } = allocationTimeline(
      snapshot({
        allocations: [{ personId: "p", workItemId: "kit", start: "2026-01-01", end: null, mfte: 800 }],
        unavailability: [{ personId: "p", start: "2026-12-01", end: "2026-12-31", capacityLostPermille: 1000 }],
      }),
      TODAY,
      SETTINGS,
    );
    expect(people[0]?.months[1]?.load.utilisationPercent).toBeNull();
    expect(people[0]?.months[1]?.isOverCapacity).toBe(true);
    expect(people[0]?.months[0]?.isOverCapacity).toBe(false);
  });

  it("copes with someone at zero capacity and nothing allocated", () => {
    const { people } = allocationTimeline(snapshot({ people: [{ id: "p", name: "Pat", role: "", capacityMfte: 0 }] }), TODAY, SETTINGS);
    expect(people[0]?.months.map((month) => month.isOverCapacity)).toEqual([false, false, false]);
    expect(people[0]?.work).toEqual([]);
  });

  it("leaves out stopped work and periods already over", () => {
    const { people, work } = allocationTimeline(
      snapshot({
        workItems: [project("kit"), project("stopped", { status: "cancelled" }), project("past")],
        allocations: [
          { personId: "p", workItemId: "kit", start: "2026-01-01", end: null, mfte: 100 },
          { personId: "p", workItemId: "stopped", start: "2026-01-01", end: null, mfte: 200 },
          { personId: "p", workItemId: "past", start: "2026-01-01", end: "2026-10-31", mfte: 300 },
        ],
      }),
      TODAY,
      SETTINGS,
    );
    expect(people[0]?.work.map((row) => row.workItemId)).toEqual(["kit"]);
    expect(people[0]?.months[0]?.load.allocatedMfte).toBe(100);
    expect(work.map((row) => row.id)).toEqual(["kit", "past"]);
  });

  it("compares allocated with required per month, and offers only general requirements to edit", () => {
    const { work } = allocationTimeline(
      snapshot({
        allocations: [{ personId: "p", workItemId: "kit", start: "2026-01-01", end: null, mfte: 500 }],
        requirements: [
          { workItemId: "kit", skillId: null, start: "2026-01-01", end: "2026-12-31", mfte: 400 },
          { workItemId: "kit", skillId: null, start: "2027-01-01", end: null, mfte: 900 },
          { workItemId: "kit", skillId: "lcms", start: "2026-01-01", end: null, mfte: 100 },
        ],
      }),
      TODAY,
      SETTINGS,
    );
    expect(work[0]?.months.map((month) => month.isUnderResourced)).toEqual([false, false, true]);
    expect(work[0]?.requirementPeriods).toEqual([
      { start: "2026-01-01", end: "2026-12-31", mfte: 400 },
      { start: "2027-01-01", end: null, mfte: 900 },
    ]);
  });

  it("shows nothing required when there's no requirement, which is different from needing nothing", () => {
    const { work } = allocationTimeline(snapshot(), TODAY, SETTINGS);
    expect(work[0]?.months[0]?.requiredMfte).toBeNull();
    expect(work[0]?.months[0]?.isUnderResourced).toBe(false);
  });

  it("is empty for an empty portfolio", () => {
    const { people, work, months } = allocationTimeline(snapshot({ people: [], workItems: [] }), TODAY, SETTINGS);
    expect({ people, work, months: months.length }).toEqual({ people: [], work: [], months: 3 });
  });
});
