import { describe, expect, it } from "vitest";
import { NO_MONEY } from "./finance";
import type { PortfolioSnapshot, ProjectFacts } from "./portfolio";
import { personResourceRows, sharedScaleMfte, workResourceRows } from "./resource-views";
import { DEFAULT_SETTINGS } from "./settings";

const TODAY = "2026-11-02";

function project(id: string, overrides: Partial<ProjectFacts> = {}): ProjectFacts {
  return {
    kind: "project",
    id,
    name: id,
    ownerId: null,
    priority: "high",
    strategicImportance: "high",
    isCritical: false,
    createdAt: "2026-01-01T09:00:00.000Z",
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

function person(id: string, capacityMfte = 1000) {
  return { id, name: id, role: "Scientist", capacityMfte };
}

function allocation(personId: string, workItemId: string, mfte: number, range: { start?: string; end?: string | null } = {}) {
  return { personId, workItemId, mfte, start: range.start ?? "2026-01-01", end: range.end ?? null };
}

function snapshot(overrides: Partial<PortfolioSnapshot>): PortfolioSnapshot {
  return {
    people: [],
    workItems: [],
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

describe("personResourceRows", () => {
  it("gives one segment per work item, largest first, adding up to what's allocated", () => {
    const rows = personResourceRows(snapshot({ people: [person("a")], workItems: [project("small"), project("big")], allocations: [allocation("a", "small", 200), allocation("a", "big", 500)] }), TODAY, DEFAULT_SETTINGS);
    expect(rows[0]?.segments.map((segment) => [segment.workItemId, segment.mfte])).toEqual([
      ["big", 500],
      ["small", 200],
    ]);
    expect(rows[0]?.segments.reduce((total, segment) => total + segment.mfte, 0)).toBe(rows[0]?.load.allocatedMfte);
  });

  it("merges consecutive records on one item into one segment", () => {
    const rows = personResourceRows(
      snapshot({ people: [person("a")], workItems: [project("p")], allocations: [allocation("a", "p", 500, { end: "2026-11-13" }), allocation("a", "p", 500, { start: "2026-11-14" })] }),
      TODAY,
      DEFAULT_SETTINGS,
    );
    expect(rows[0]?.segments.map((segment) => segment.mfte)).toEqual([500]);
  });

  it("leaves out work that's over before the window", () => {
    const rows = personResourceRows(snapshot({ people: [person("a")], workItems: [project("p")], allocations: [allocation("a", "p", 500, { end: "2026-10-01" })] }), TODAY, DEFAULT_SETTINGS);
    expect(rows[0]?.segments).toEqual([]);
  });

  it("shows part-window work at its average, the same as the load", () => {
    const rows = personResourceRows(snapshot({ people: [person("a")], workItems: [project("p")], allocations: [allocation("a", "p", 1000, { end: "2026-11-13" })] }), TODAY, DEFAULT_SETTINGS);
    expect(rows[0]?.segments[0]?.mfte).toBe(rows[0]?.load.allocatedMfte);
    expect(rows[0]?.load.allocatedMfte).toBeLessThan(1000);
  });

  it("is over capacity only past the tolerance", () => {
    const base = { people: [person("a")], workItems: [project("p")], allocations: [allocation("a", "p", 1050)] };
    expect(personResourceRows(snapshot(base), TODAY, DEFAULT_SETTINGS)[0]?.isOverCapacity).toBe(true);
    expect(personResourceRows(snapshot(base), TODAY, { ...DEFAULT_SETTINGS, overAllocationTolerancePercent: 5 })[0]?.isOverCapacity).toBe(false);
  });

  it("counts work against no capacity as over, and nothing against none as fine", () => {
    const onLeave = [{ personId: "a", start: "2026-01-01", end: null, capacityLostPermille: 1000 }];
    expect(personResourceRows(snapshot({ people: [person("a")], workItems: [project("p")], allocations: [allocation("a", "p", 100)], unavailability: onLeave }), TODAY, DEFAULT_SETTINGS)[0]?.isOverCapacity).toBe(true);
    expect(personResourceRows(snapshot({ people: [person("a")], unavailability: onLeave }), TODAY, DEFAULT_SETTINGS)[0]?.isOverCapacity).toBe(false);
  });

  it("puts the most stretched first, with no capacity at the very top", () => {
    const rows = personResourceRows(
      snapshot({
        people: [person("idle"), person("busy"), person("leave"), person("over")],
        workItems: [project("p")],
        allocations: [allocation("busy", "p", 500), allocation("over", "p", 1300), allocation("leave", "p", 100)],
        unavailability: [{ personId: "leave", start: "2026-01-01", end: null, capacityLostPermille: 1000 }],
      }),
      TODAY,
      DEFAULT_SETTINGS,
    );
    expect(rows.map((row) => row.id)).toEqual(["leave", "over", "busy", "idle"]);
  });

  it("is empty with nobody", () => {
    expect(personResourceRows(snapshot({}), TODAY, DEFAULT_SETTINGS)).toEqual([]);
  });
});

describe("sharedScaleMfte", () => {
  it("takes the longest allocation or capacity across everyone", () => {
    const rows = personResourceRows(snapshot({ people: [person("a"), person("b", 500)], workItems: [project("p")], allocations: [allocation("b", "p", 1300)] }), TODAY, DEFAULT_SETTINGS);
    expect(sharedScaleMfte(rows)).toBe(1300);
    expect(sharedScaleMfte(personResourceRows(snapshot({ people: [person("a", 800)] }), TODAY, DEFAULT_SETTINGS))).toBe(800);
  });

  it("is zero with nobody, or nothing to measure", () => {
    expect(sharedScaleMfte([])).toBe(0);
    expect(sharedScaleMfte(personResourceRows(snapshot({ people: [person("a", 0)] }), TODAY, DEFAULT_SETTINGS))).toBe(0);
  });
});

describe("workResourceRows", () => {
  it("lists people and shares, and works out the shortfall", () => {
    const rows = workResourceRows(
      snapshot({
        people: [person("a"), person("b")],
        workItems: [project("p")],
        allocations: [allocation("a", "p", 200), allocation("b", "p", 300)],
        requirements: [{ workItemId: "p", start: "2026-01-01", end: null, mfte: 1500, skillId: null }],
      }),
      TODAY,
      DEFAULT_SETTINGS,
    );
    expect(rows[0]).toMatchObject({ shortfallMfte: 1000, people: [{ id: "b", mfte: 300 }, { id: "a", mfte: 200 }] });
    expect(rows[0]?.resources).toMatchObject({ allocatedMfte: 500, requiredMfte: 1500, isUnderResourced: true });
  });

  it("has no shortfall when the need is met, or there isn't one", () => {
    const rows = workResourceRows(
      snapshot({
        people: [person("a")],
        workItems: [project("met"), project("none")],
        allocations: [allocation("a", "met", 900), allocation("a", "none", 100)],
        requirements: [{ workItemId: "met", start: "2026-01-01", end: null, mfte: 500, skillId: null }],
      }),
      TODAY,
      DEFAULT_SETTINGS,
    );
    expect(rows.map((row) => row.shortfallMfte)).toEqual([0, 0]);
    expect(rows.find((row) => row.id === "none")?.resources.requiredMfte).toBeNull();
  });

  it("puts the biggest shortfall first, and leaves out finished work", () => {
    const rows = workResourceRows(
      snapshot({
        workItems: [project("small"), project("big"), project("done", { status: "completed" })],
        requirements: [
          { workItemId: "small", start: "2026-01-01", end: null, mfte: 100, skillId: null },
          { workItemId: "big", start: "2026-01-01", end: null, mfte: 900, skillId: null },
          { workItemId: "done", start: "2026-01-01", end: null, mfte: 5000, skillId: null },
        ],
      }),
      TODAY,
      DEFAULT_SETTINGS,
    );
    expect(rows.map((row) => row.id)).toEqual(["big", "small"]);
  });

  it("names a single person on critical work", () => {
    const rows = workResourceRows(snapshot({ people: [person("a")], workItems: [project("p", { isCritical: true })], allocations: [allocation("a", "p", 500)] }), TODAY, DEFAULT_SETTINGS);
    expect(rows[0]?.solePerson?.person.id).toBe("a");
  });
});
