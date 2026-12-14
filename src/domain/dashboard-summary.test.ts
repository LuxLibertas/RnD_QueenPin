import { describe, expect, it } from "vitest";
import {
  confidenceBandOf,
  decisionRunway,
  healthBandOf,
  loadScaleMaxPercent,
  objectiveConfidenceMix,
  projectHealthMix,
  runwayTodayPosition,
  severityCounts,
  teamLoadRows,
} from "./dashboard-summary";
import type { DecisionNeeded } from "./decisions-needed";
import type { PortfolioRow, RowProgress } from "./portfolio";
import type { PersonLoad } from "./utilisation";

const TODAY = "2026-12-14";

function signal(rating: string) {
  return { workItemId: "x", rating: rating as never, note: "", signalOn: TODAY, createdAt: `${TODAY}T09:00:00Z` };
}

function row(kind: "objective" | "project", rating: string | null, overrides: Partial<PortfolioRow> = {}): PortfolioRow {
  const progress: RowProgress =
    kind === "project"
      ? { kind, health: rating === null ? null : signal(rating), healthAgeDays: 0, schedule: { basis: "not_set" } }
      : {
          kind,
          confidence: rating === null ? null : signal(rating),
          confidenceAgeDays: 0,
          progress: { criteria: [], furthestFromTarget: null, anyTargetMoved: false, unmeasuredCount: 0 } as never,
          approaches: { current: 0, withoutEvidence: 0 } as never,
        };
  return {
    id: `${kind}-${rating ?? "none"}`,
    kind,
    name: "Item",
    ownerName: null,
    status: "active",
    priority: "high",
    strategicImportance: "high",
    isCritical: false,
    progress,
    nextEvent: null,
    nextEventVia: null,
    targetDate: null,
    resources: {} as never,
    lastUpdatedAt: null,
    ageDays: null,
    isStale: false,
    ...overrides,
  };
}

describe("health and confidence bands", () => {
  it("reads a project's latest health, and not rated without one", () => {
    expect(healthBandOf(row("project", "at_risk"))).toBe("at_risk");
    expect(healthBandOf(row("project", null))).toBe("not_rated");
  });

  it("treats a rating outside the vocabulary as not rated, rather than trusting it", () => {
    expect(healthBandOf(row("project", "high"))).toBe("not_rated");
    expect(confidenceBandOf(row("objective", "on_track"))).toBe("not_rated");
  });

  it("gives an objective no health band and a project no confidence band", () => {
    expect(healthBandOf(row("objective", "high"))).toBe("not_rated");
    expect(confidenceBandOf(row("project", "on_track"))).toBe("not_rated");
  });
});

describe("projectHealthMix", () => {
  it("counts projects best first and leaves out empty bands and objectives", () => {
    const rows = [row("project", "off_track"), row("project", "at_risk"), row("project", "at_risk"), row("project", null), row("objective", "high")];
    expect(projectHealthMix(rows)).toEqual([
      { band: "at_risk", count: 2 },
      { band: "off_track", count: 1 },
      { band: "not_rated", count: 1 },
    ]);
  });

  it("is empty with no projects", () => {
    expect(projectHealthMix([])).toEqual([]);
  });
});

describe("objectiveConfidenceMix", () => {
  it("counts objectives highest first", () => {
    const rows = [row("objective", "low"), row("objective", "high"), row("objective", "medium"), row("project", "on_track")];
    expect(objectiveConfidenceMix(rows)).toEqual([
      { band: "high", count: 1 },
      { band: "medium", count: 1 },
      { band: "low", count: 1 },
    ]);
  });
});

describe("teamLoadRows", () => {
  const person = (id: string, name: string) => ({ id, name, role: "Scientist", capacityMfte: 1000 });
  const load = (utilisationPercent: number | null, allocatedMfte = 500): PersonLoad => ({ capacityMfte: 1000, allocatedMfte, effectiveCapacityMfte: 1000, utilisationPercent });

  it("puts over-capacity people first, then the most loaded, with no capacity last", () => {
    const people = [person("a", "Ann"), person("b", "Ben"), person("c", "Cal"), person("d", "Dee")];
    const loads = new Map([
      ["a", load(80)],
      ["b", load(130)],
      ["c", load(null, 0)],
      ["d", load(95)],
    ]);
    expect(teamLoadRows(people, loads, 10).map((entry) => [entry.name, entry.isOverCapacity])).toEqual([
      ["Ben", true],
      ["Dee", false],
      ["Ann", false],
      ["Cal", false],
    ]);
  });

  it("respects the tolerance from Settings", () => {
    const people = [person("a", "Ann")];
    expect(teamLoadRows(people, new Map([["a", load(105)]]), 10)[0]?.isOverCapacity).toBe(false);
    expect(teamLoadRows(people, new Map([["a", load(105)]]), 0)[0]?.isOverCapacity).toBe(true);
  });

  it("counts someone with no capacity but work booked as over capacity", () => {
    expect(teamLoadRows([person("a", "Ann")], new Map([["a", load(null, 200)]]), 10)[0]).toMatchObject({ utilisationPercent: null, isOverCapacity: true });
  });

  it("copes with a person who has no load computed", () => {
    expect(teamLoadRows([person("a", "Ann")], new Map(), 10)[0]).toMatchObject({ utilisationPercent: null, isOverCapacity: false });
  });
});

describe("loadScaleMaxPercent", () => {
  const entry = (utilisationPercent: number | null) => ({ personId: "a", name: "A", utilisationPercent, isOverCapacity: false });

  it("never drops below 125%, even for an empty team", () => {
    expect(loadScaleMaxPercent([])).toBe(125);
    expect(loadScaleMaxPercent([entry(60), entry(null)])).toBe(125);
  });

  it("rounds up to the next 25% above the most loaded person", () => {
    expect(loadScaleMaxPercent([entry(225)])).toBe(225);
    expect(loadScaleMaxPercent([entry(226)])).toBe(250);
  });
});

describe("decisionRunway", () => {
  function decision(date: string | null): DecisionNeeded {
    return { kind: "gate", gateId: date ?? "none", title: "Gate", gateName: "Gate", workItemId: "w", workItemName: "Work", date, isOverdue: date !== null && date < TODAY, why: "" };
  }

  it("starts at today when nothing is overdue, and places dates along the look-ahead", () => {
    const runway = decisionRunway([decision("2026-12-14"), decision("2026-12-29"), decision("2027-01-13")], TODAY, 30);
    expect(runway.axis).toEqual({ pastDays: 0, aheadDays: 30 });
    expect(runway.marks.map((mark) => mark.position)).toEqual([0, 0.5, 1]);
    expect(runwayTodayPosition(runway.axis)).toBe(0);
  });

  it("gives an overdue item at least a week of past, so it isn't drawn on today", () => {
    const runway = decisionRunway([decision("2026-12-12")], TODAY, 30);
    expect(runway.axis.pastDays).toBe(7);
    expect(runway.marks[0]).toMatchObject({ offsetDays: -2, isClipped: false });
    expect(runway.marks[0]?.position).toBeCloseTo(5 / 37);
  });

  it("pins something long overdue to the edge instead of squashing the look-ahead", () => {
    const runway = decisionRunway([decision("2026-06-01"), decision("2026-12-24")], TODAY, 30);
    expect(runway.axis).toEqual({ pastDays: 30, aheadDays: 30 });
    expect(runway.marks[0]).toMatchObject({ position: 0, isClipped: true });
    expect(runwayTodayPosition(runway.axis)).toBe(0.5);
  });

  it("pins a date past the look-ahead to the far edge", () => {
    expect(decisionRunway([decision("2027-03-01")], TODAY, 30).marks[0]).toMatchObject({ position: 1, isClipped: true });
  });

  it("leaves an undated condition off the axis", () => {
    expect(decisionRunway([decision(null)], TODAY, 30).marks[0]).toMatchObject({ offsetDays: null, position: null, isClipped: false });
  });

  it("still has an axis with a zero look-ahead", () => {
    const runway = decisionRunway([decision("2026-12-14")], TODAY, 0);
    expect(runway.axis.aheadDays).toBe(1);
    expect(runway.marks[0]?.position).toBe(0);
  });
});

describe("severityCounts", () => {
  it("counts each severity", () => {
    expect(severityCounts([{ severity: "act" }, { severity: "watch" }, { severity: "act" }])).toEqual({ act: 2, watch: 1 });
    expect(severityCounts([])).toEqual({ act: 0, watch: 0 });
  });
});
