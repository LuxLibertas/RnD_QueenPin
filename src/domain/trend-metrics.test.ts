import { describe, expect, it } from "vitest";
import { NO_MONEY } from "./finance";
import type { PortfolioSnapshot, ProjectFacts } from "./portfolio";
import { DEFAULT_SETTINGS } from "./settings";
import { computeTrendMetrics, isSnapshotDue, niceMax, thresholdChanges, trendSeries, workTrends, type TrendMetrics, type TrendRecord } from "./trend-metrics";

const TODAY = "2026-11-16";

function project(id: string, overrides: Partial<ProjectFacts> = {}): ProjectFacts {
  return { id, kind: "project", name: id, ownerId: null, priority: "high", strategicImportance: "medium", isCritical: false, createdAt: "2026-01-01T00:00:00.000Z", lastUpdatedAt: "2026-11-15T00:00:00.000Z", status: "active", baselineStartDate: null, baselineEndDate: null, forecastStartDate: null, forecastEndDate: null, actualStartDate: null, actualEndDate: null, ...overrides };
}

function snapshot(overrides: Partial<PortfolioSnapshot> = {}): PortfolioSnapshot {
  return {
    people: [{ id: "a", name: "Anika", role: "", capacityMfte: 1000 }],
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
    allocations: [{ personId: "a", workItemId: "kit", start: "2026-01-01", end: null, mfte: 500 }],
    unavailability: [],
    requirements: [], money: NO_MONEY,
    ...overrides,
  };
}

function record(takenOn: string, overrides: Partial<TrendMetrics> = {}): TrendRecord {
  return { takenOn, isByAi: false, metrics: { ...computeTrendMetrics(snapshot(), TODAY, DEFAULT_SETTINGS), ...overrides } };
}

describe("computeTrendMetrics", () => {
  it("records the figures the rest of the app shows", () => {
    const metrics = computeTrendMetrics(snapshot(), TODAY, DEFAULT_SETTINGS);
    expect(metrics.kpis).toMatchObject({ activeProjects: 1, teamUtilisationPercent: 50 });
    expect(metrics.capacity).toMatchObject({ totalMfte: 500, byPriority: { high: 500 } });
    expect(metrics.work[0]).toMatchObject({ id: "kit", name: "kit", allocatedMfte: 500, requiredMfte: null, rating: null, slipDays: null });
    expect(metrics.people[0]).toMatchObject({ name: "Anika", utilisationPercent: 50 });
  });

  it("counts flags by severity and group", () => {
    const metrics = computeTrendMetrics(snapshot({ allocations: [{ personId: "a", workItemId: "kit", start: "2026-01-01", end: null, mfte: 1200 }] }), TODAY, DEFAULT_SETTINGS);
    expect(metrics.flags).toMatchObject({ act: 1, watch: 0, byGroup: { resources: 1, schedule: 0 } });
  });

  it("records the thresholds in force", () => {
    expect(computeTrendMetrics(snapshot(), TODAY, { ...DEFAULT_SETTINGS, staleAfterDays: 99 }).thresholds.staleAfterDays).toBe(99);
  });

  it("copes with nobody, and with zero capacity", () => {
    expect(computeTrendMetrics(snapshot({ people: [], allocations: [] }), TODAY, DEFAULT_SETTINGS).kpis.teamUtilisationPercent).toBeNull();
    const zero = computeTrendMetrics(snapshot({ people: [{ id: "a", name: "Anika", role: "", capacityMfte: 0 }] }), TODAY, DEFAULT_SETTINGS);
    expect(zero.people[0]?.utilisationPercent).toBeNull();
  });

  it("survives a round trip through JSON unchanged, as it's stored that way", () => {
    const metrics = computeTrendMetrics(snapshot(), TODAY, DEFAULT_SETTINGS);
    expect(JSON.parse(JSON.stringify(metrics))).toEqual(metrics);
  });
});

describe("isSnapshotDue", () => {
  it("is due with none yet, and at the interval", () => {
    expect(isSnapshotDue(null, TODAY, 7, true)).toBe(true);
    expect(isSnapshotDue("2026-11-09", TODAY, 7, true)).toBe(true);
    expect(isSnapshotDue("2026-11-10", TODAY, 7, true)).toBe(false);
    expect(isSnapshotDue(TODAY, TODAY, 7, true)).toBe(false);
  });

  it("is never due with no work, so an empty database stays empty for an import", () => {
    expect(isSnapshotDue(null, TODAY, 7, false)).toBe(false);
  });
});

describe("trendSeries", () => {
  it("reads one figure oldest first, whatever order they arrive in, and keeps gaps", () => {
    const records = [record("2026-11-16", { kpis: { ...record(TODAY).metrics.kpis, teamUtilisationPercent: null } }), record("2026-11-02")];
    expect(trendSeries(records, (metrics) => metrics.kpis.teamUtilisationPercent)).toEqual([
      { date: "2026-11-02", value: 50 },
      { date: "2026-11-16", value: null },
    ]);
  });
});

describe("niceMax", () => {
  it.each([
    [[0, 3], 5],
    [[7], 10],
    [[10], 10],
    [[112], 150],
    [[160], 200],
    [[0.4], 0.5],
    [[2400], 2500],
  ])("rounds %j up to %d", (values, expected) => {
    expect(niceMax(values)).toBe(expected);
  });

  it("is never zero, so a flat line still has a scale", () => {
    expect(niceMax([0, 0])).toBe(1);
    expect(niceMax([null])).toBe(1);
    expect(niceMax([])).toBe(1);
  });
});

describe("thresholdChanges", () => {
  it("finds where the thresholds moved", () => {
    const base = record(TODAY).metrics.thresholds;
    const records = [record("2026-11-02"), record("2026-11-09"), record("2026-11-16", { thresholds: { ...base, staleAfterDays: 60 } })];
    expect(thresholdChanges(records)).toEqual(["2026-11-16"]);
    expect(thresholdChanges(records.slice(0, 2))).toEqual([]);
    expect(thresholdChanges([])).toEqual([]);
  });
});

describe("workTrends", () => {
  const row = (id: string, name = id) => ({ id, name, kind: "project" as const, status: "active" as const, rating: null, allocatedMfte: 100, requiredMfte: null, slipDays: null });

  it("shows work then and now, under its latest name", () => {
    const trends = workTrends([record("2026-11-02", { work: [row("kit", "Old name")] }), record("2026-11-16", { work: [row("kit", "New name")] })]);
    expect(trends).toMatchObject([{ id: "kit", name: "New name", first: { name: "Old name" }, latest: { name: "New name" } }]);
  });

  it("marks work begun since, and work that has left", () => {
    const trends = workTrends([record("2026-11-02", { work: [row("gone")] }), record("2026-11-16", { work: [row("new")] })]);
    expect(trends.find((item) => item.id === "gone")).toMatchObject({ latest: null });
    expect(trends.find((item) => item.id === "new")).toMatchObject({ first: null });
  });

  it("is empty with no snapshots", () => {
    expect(workTrends([])).toEqual([]);
  });
});
