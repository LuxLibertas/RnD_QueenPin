import { describe, expect, it } from "vitest";
import { NO_MONEY } from "./finance";
import type { DecisionFacts } from "./gate-status";
import type { GateFacts, MilestoneFacts, ObjectiveFacts, PortfolioSnapshot, ProjectFacts } from "./portfolio";
import { applyMove, buildTimelineRows, isChange, moveOfBar, moveOfMarker, NO_FILTERS, parseTimelineFilters, refusalFor, type TimelineRow, type TimeScale } from "./timeline";

const TODAY = "2026-11-02";
const SCALE: TimeScale = { zoom: "quarter", start: "2026-01-01", end: "2028-01-01", pxPerDay: 5, width: 3650 };

function project(id: string, overrides: Partial<ProjectFacts> = {}): ProjectFacts {
  return {
    kind: "project",
    id,
    name: id,
    ownerId: null,
    priority: "high",
    strategicImportance: "high",
    isCritical: false,
    createdAt: "2026-01-01T12:00:00.000Z",
    lastUpdatedAt: null,
    status: "active",
    baselineStartDate: "2026-12-01",
    baselineEndDate: "2027-06-01",
    forecastStartDate: "2026-12-01",
    forecastEndDate: "2027-06-01",
    actualStartDate: null,
    actualEndDate: null,
    ...overrides,
  };
}

function objective(id: string, overrides: Partial<ObjectiveFacts> = {}): ObjectiveFacts {
  return { kind: "objective", id, name: id, ownerId: null, priority: "high", strategicImportance: "high", isCritical: false, createdAt: "2026-01-01T12:00:00.000Z", lastUpdatedAt: null, status: "active", targetDate: "2027-01-01", reviewDate: null, ...overrides };
}

function milestone(id: string, overrides: Partial<MilestoneFacts> = {}): MilestoneFacts {
  return { id, workItemId: "p", name: id, ownerId: null, isCritical: true, status: "in_progress", baselineDate: "2026-12-10", forecastDate: "2026-12-10", actualDate: null, ...overrides };
}

function gate(id: string, overrides: Partial<GateFacts> = {}): GateFacts {
  return { id, workItemId: "p", name: id, decisionOwnerId: null, baselineDate: "2026-12-20", forecastDate: "2026-12-20", decisions: [], conditions: [], linkedMilestoneIds: [], ...overrides };
}

function decision(outcome: DecisionFacts["outcome"], nextReviewDate: string | null = null): DecisionFacts {
  return { id: "d", outcome, decidedOn: "2026-10-01", nextReviewDate, supersedesId: null, createdAt: "2026-10-01T09:00:00.000Z" };
}

function snapshot(overrides: Partial<PortfolioSnapshot> = {}): PortfolioSnapshot {
  return {
    people: [],
    workItems: [project("p")],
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

function rowsOf(overrides: Partial<PortfolioSnapshot> = {}): TimelineRow[] {
  return buildTimelineRows(snapshot(overrides), TODAY);
}

function firstMarker(overrides: Partial<PortfolioSnapshot>) {
  const marker = rowsOf(overrides)[0]?.markers[0];
  if (!marker) throw new Error("No marker");
  return marker;
}

describe("what can be dragged", () => {
  it("an open milestone can, a finished one can't", () => {
    expect(firstMarker({ milestones: [milestone("m")] }).canMove).toBe(true);
    expect(firstMarker({ milestones: [milestone("m", { status: "completed", actualDate: "2026-10-01" })] }).canMove).toBe(false);
  });

  it("a gate waiting on a decision can, a decided or deferred one can't", () => {
    expect(firstMarker({ gates: [gate("g")] }).canMove).toBe(true);
    expect(firstMarker({ gates: [gate("g", { decisions: [decision("go")] })] }).canMove).toBe(false);
    expect(firstMarker({ gates: [gate("g", { decisions: [decision("defer", "2026-12-25")] })] }).canMove).toBe(false);
  });

  it("an unstarted project's whole bar can, and its end", () => {
    expect(rowsOf()[0]).toMatchObject({ canMoveBar: true, canMoveEnd: true });
  });

  it("a started project's end can, its whole bar can't", () => {
    expect(rowsOf({ workItems: [project("p", { actualStartDate: "2026-10-01" })] })[0]).toMatchObject({ canMoveBar: false, canMoveEnd: true });
  });

  it("a project with an actual end can't move at all", () => {
    expect(rowsOf({ workItems: [project("p", { actualStartDate: "2026-01-01", actualEndDate: "2026-10-01" })] })[0]).toMatchObject({ canMoveBar: false, canMoveEnd: false });
  });

  it("an objective's bar can't, because its target is changed on purpose", () => {
    expect(rowsOf({ workItems: [objective("o")] })[0]).toMatchObject({ canMoveBar: false, canMoveEnd: false });
  });
});

describe("working out a move from a drag", () => {
  it("rounds to whole days", () => {
    const marker = firstMarker({ milestones: [milestone("m")] });
    expect(moveOfMarker(marker, 52, SCALE)).toEqual({ target: "milestone", id: "m", date: "2026-12-20" });
    expect(moveOfMarker(marker, 53, SCALE)).toEqual({ target: "milestone", id: "m", date: "2026-12-21" });
    expect(moveOfMarker(marker, -50, SCALE)).toEqual({ target: "milestone", id: "m", date: "2026-11-30" });
  });

  it("names a gate as a gate", () => {
    expect(moveOfMarker(firstMarker({ gates: [gate("g")] }))).toEqual({ target: "gate", id: "g", date: "2026-12-20" });
  });

  it("moves both ends with the body, keeping the length", () => {
    expect(moveOfBar(rowsOf()[0] as TimelineRow, "body", 50, SCALE)).toEqual({ target: "project", id: "p", start: "2026-12-11", end: "2027-06-11" });
  });

  it("moves only the end with the edge", () => {
    expect(moveOfBar(rowsOf()[0] as TimelineRow, "end", -50, SCALE)).toEqual({ target: "project", id: "p", start: "2026-12-01", end: "2027-05-22" });
  });

  it("won't let the end pass the start", () => {
    expect(moveOfBar(rowsOf()[0] as TimelineRow, "end", -5000, SCALE)).toMatchObject({ start: "2026-12-01", end: "2026-12-01" });
  });

  it("won't let the end of a started project pass its forecast start either, which the data rules would refuse", () => {
    const started = project("p", { actualStartDate: "2026-10-01", forecastStartDate: "2026-12-01", forecastEndDate: "2027-06-01" });
    expect(moveOfBar(rowsOf({ workItems: [started] })[0] as TimelineRow, "end", -5000, SCALE)).toMatchObject({ start: "2026-10-01", end: "2026-12-01" });
  });

  it("has nothing to move on a bar with no dates", () => {
    const row = rowsOf({ workItems: [project("p", { baselineStartDate: null, baselineEndDate: null, forecastStartDate: null, forecastEndDate: null })] })[0] as TimelineRow;
    expect(moveOfBar(row, "body", 50, SCALE)).toBeNull();
  });
});

describe("applyMove", () => {
  it("returns the same rows with no move", () => {
    const rows = rowsOf();
    expect(applyMove(rows, null)).toBe(rows);
  });

  it("moves a marker, and shows its baseline as a ghost", () => {
    const rows = rowsOf({ milestones: [milestone("m")] });
    const moved = applyMove(rows, { target: "milestone", id: "m", date: "2026-12-25" })[0]?.markers[0];
    expect(moved).toMatchObject({ date: "2026-12-25", baselineDate: "2026-12-10" });
  });

  it("clears the ghost when a marker lands back on its baseline", () => {
    const rows = rowsOf({ milestones: [milestone("m", { forecastDate: "2026-12-25" })] });
    expect(applyMove(rows, { target: "milestone", id: "m", date: "2026-12-10" })[0]?.markers[0]?.baselineDate).toBeNull();
  });

  it("moves a bar, showing the baseline ghost until it's back in place", () => {
    const rows = rowsOf();
    expect(applyMove(rows, { target: "project", id: "p", start: "2026-12-11", end: "2027-06-11" })[0]).toMatchObject({ barStart: "2026-12-11", ghostStart: "2026-12-01", ghostEnd: "2027-06-01" });
    expect(applyMove(rows, { target: "project", id: "p", start: "2026-12-01", end: "2027-06-01" })[0]).toMatchObject({ ghostStart: null, ghostEnd: null });
  });

  it("leaves other rows alone", () => {
    const rows = rowsOf({ workItems: [project("p"), project("q")] });
    const moved = applyMove(rows, { target: "project", id: "p", start: "2026-12-11", end: "2027-06-11" });
    expect(moved.find((row) => row.id === "q")).toBe(rows.find((row) => row.id === "q"));
  });
});

describe("isChange", () => {
  it("sees a move that lands where it began as no change", () => {
    const rows = rowsOf({ milestones: [milestone("m")] });
    expect(isChange(rows, { target: "milestone", id: "m", date: "2026-12-10" })).toBe(false);
    expect(isChange(rows, { target: "milestone", id: "m", date: "2026-12-11" })).toBe(true);
    expect(isChange(rows, { target: "project", id: "p", start: "2026-12-01", end: "2027-06-01" })).toBe(false);
    expect(isChange(rows, { target: "project", id: "p", start: "2026-12-01", end: "2027-06-02" })).toBe(true);
  });
});

describe("refusalFor", () => {
  it("allows what can move", () => {
    expect(refusalFor(rowsOf({ milestones: [milestone("m")] }), { target: "milestone", id: "m", date: "2027-01-01" })).toBeNull();
    expect(refusalFor(rowsOf({ gates: [gate("g")] }), { target: "gate", id: "g", date: "2027-01-01" })).toBeNull();
    expect(refusalFor(rowsOf(), { target: "project", id: "p", start: "2027-01-01", end: "2027-07-01" })).toBeNull();
  });

  it("refuses a finished milestone", () => {
    const rows = rowsOf({ milestones: [milestone("m", { status: "completed", actualDate: "2026-10-01" })] });
    expect(refusalFor(rows, { target: "milestone", id: "m", date: "2027-01-01" })).toMatch(/finished/);
  });

  it("refuses a decided or deferred gate", () => {
    const decided = rowsOf({ gates: [gate("g", { decisions: [decision("go")] })] });
    expect(refusalFor(decided, { target: "gate", id: "g", date: "2027-01-01" })).toMatch(/decided or deferred/);
    const deferred = rowsOf({ gates: [gate("g", { decisions: [decision("defer", "2026-12-25")] })] });
    expect(refusalFor(deferred, { target: "gate", id: "g", date: "2027-01-01" })).toMatch(/decided or deferred/);
  });

  it("refuses changing a started project's start, but not its end", () => {
    const rows = rowsOf({ workItems: [project("p", { actualStartDate: "2026-10-01" })] });
    expect(refusalFor(rows, { target: "project", id: "p", start: "2026-11-01", end: "2027-07-01" })).toMatch(/has started/);
    expect(refusalFor(rows, { target: "project", id: "p", start: "2026-10-01", end: "2027-07-01" })).toBeNull();
  });

  it("refuses a project with an actual end", () => {
    const rows = rowsOf({ workItems: [project("p", { actualStartDate: "2026-01-01", actualEndDate: "2026-10-01" })] });
    expect(refusalFor(rows, { target: "project", id: "p", start: "2026-01-01", end: "2027-07-01" })).toMatch(/finished/);
  });

  it("refuses ending before starting", () => {
    expect(refusalFor(rowsOf(), { target: "project", id: "p", start: "2027-01-01", end: "2026-01-01" })).toMatch(/can't end before/);
  });

  it("refuses an objective, and anything not on the timeline", () => {
    expect(refusalFor(rowsOf({ workItems: [objective("o")] }), { target: "project", id: "o", start: "2027-01-01", end: "2027-07-01" })).toMatch(/isn't on the timeline/);
    expect(refusalFor(rowsOf(), { target: "milestone", id: "gone", date: "2027-01-01" })).toMatch(/isn't on the timeline/);
    expect(refusalFor(rowsOf({ gates: [gate("g")] }), { target: "milestone", id: "g", date: "2027-01-01" })).toMatch(/isn't on the timeline/);
  });
});

describe("filters", () => {
  const data = () =>
    snapshot({
      workItems: [project("high", { ownerId: "a" }), project("low", { priority: "low", status: "blocked" }), objective("o", { ownerId: "a", priority: "low" }), project("done", { status: "completed", ownerId: "a" })],
    });
  const ids = (filters: Partial<typeof NO_FILTERS>) => buildTimelineRows(data(), TODAY, { ...NO_FILTERS, ...filters }).map((row) => row.id);

  it("shows all current work with none", () => {
    expect(ids({})).toEqual(["o", "high", "low"]);
  });

  it("filters by owner, priority, type and status", () => {
    expect(ids({ ownerId: "a" })).toEqual(["o", "high"]);
    expect(ids({ priority: "low" })).toEqual(["o", "low"]);
    expect(ids({ kind: "objective" })).toEqual(["o"]);
    expect(ids({ status: "blocked" })).toEqual(["low"]);
  });

  it("combines them", () => {
    expect(ids({ ownerId: "a", kind: "project" })).toEqual(["high"]);
    expect(ids({ ownerId: "nobody" })).toEqual([]);
  });

  it("never brings back finished work", () => {
    expect(ids({ ownerId: "a" })).not.toContain("done");
  });
});

describe("parseTimelineFilters", () => {
  it("reads real values", () => {
    expect(parseTimelineFilters({ owner: "a", priority: "critical", kind: "project", status: "blocked" })).toEqual({ ownerId: "a", priority: "critical", kind: "project", status: "blocked" });
  });

  it("ignores what isn't one, so a bad link shows everything", () => {
    expect(parseTimelineFilters({ priority: "urgent", kind: "task", status: "completed", owner: "" })).toEqual(NO_FILTERS);
    expect(parseTimelineFilters({})).toEqual(NO_FILTERS);
  });
});
