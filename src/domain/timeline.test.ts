import { describe, expect, it } from "vitest";
import { NO_MONEY } from "./finance";
import type { PortfolioEvent } from "./next-event";
import type { GateFacts, MilestoneFacts, ObjectiveFacts, PortfolioSnapshot, ProjectFacts } from "./portfolio";
import { buildScale, buildTicks, buildTimelineRows, findHotspots, timelineDates, xOf } from "./timeline";

const TODAY = "2026-11-02";

function project(overrides: Partial<ProjectFacts> = {}): ProjectFacts {
  return {
    kind: "project",
    id: "p",
    name: "Project",
    ownerId: null,
    priority: "high",
    strategicImportance: "high",
    isCritical: false,
    createdAt: "2026-01-01T12:00:00.000Z",
    lastUpdatedAt: null,
    status: "active",
    baselineStartDate: "2026-01-01",
    baselineEndDate: "2026-12-01",
    forecastStartDate: "2026-01-01",
    forecastEndDate: "2026-12-01",
    actualStartDate: null,
    actualEndDate: null,
    ...overrides,
  };
}

function objective(overrides: Partial<ObjectiveFacts> = {}): ObjectiveFacts {
  return {
    kind: "objective",
    id: "o",
    name: "Objective",
    ownerId: null,
    priority: "high",
    strategicImportance: "high",
    isCritical: false,
    createdAt: "2026-03-01T12:00:00.000Z",
    lastUpdatedAt: null,
    status: "active",
    targetDate: "2027-01-01",
    reviewDate: null,
    ...overrides,
  };
}

function milestone(overrides: Partial<MilestoneFacts> = {}): MilestoneFacts {
  return { id: "m", workItemId: "p", name: "Milestone", ownerId: null, isCritical: false, status: "in_progress", baselineDate: "2026-11-10", forecastDate: "2026-11-10", actualDate: null, ...overrides };
}

function gate(overrides: Partial<GateFacts> = {}): GateFacts {
  return { id: "g", workItemId: "p", name: "Gate", decisionOwnerId: null, baselineDate: "2026-11-12", forecastDate: "2026-11-12", decisions: [], conditions: [], linkedMilestoneIds: [], ...overrides };
}

function snapshot(overrides: Partial<PortfolioSnapshot> = {}): PortfolioSnapshot {
  return { people: [], workItems: [project()], milestones: [], gates: [], signals: [], criteria: {}, projectObjectiveLinks: [], archivedPeopleNames: {}, risks: [], dependencies: [], personSkills: [], requiredSkills: [], approaches: [], allocations: [], unavailability: [], requirements: [], money: NO_MONEY, ...overrides };
}

function event(date: string, overrides: Partial<PortfolioEvent> = {}): PortfolioEvent {
  return { kind: "gate", id: date, workItemId: "p", name: date, date, isOverdue: false, isCritical: true, ...overrides };
}

describe("buildScale", () => {
  it("covers everything on whole months, with margin at both ends", () => {
    const scale = buildScale(["2026-06-15", "2027-02-10"], TODAY, "quarter");
    expect(scale.start).toBe("2026-05-01");
    expect(scale.end).toBe("2027-04-01");
  });

  it("always includes today, even with nothing to show", () => {
    const scale = buildScale([], TODAY, "month");
    expect(scale.start <= TODAY && scale.end > TODAY).toBe(true);
  });

  it("crosses a year boundary correctly", () => {
    expect(buildScale(["2026-01-10"], "2026-01-10", "year").start).toBe("2025-12-01");
    expect(buildScale(["2026-12-10"], "2026-12-10", "year").end).toBe("2027-02-01");
  });

  it("makes closer zooms wider, over the same dates", () => {
    const widths = (["month", "quarter", "year"] as const).map((zoom) => buildScale(["2027-01-01"], TODAY, zoom).width);
    expect(widths[0]).toBeGreaterThan(widths[1] as number);
    expect(widths[1]).toBeGreaterThan(widths[2] as number);
  });
});

describe("xOf", () => {
  it("is zero at the start, and proportional to days", () => {
    const scale = buildScale([], TODAY, "quarter");
    expect(xOf(scale, scale.start)).toBe(0);
    expect(xOf(scale, "2026-11-11") - xOf(scale, "2026-11-01")).toBe(10 * scale.pxPerDay);
  });
});

describe("buildTicks", () => {
  it("labels each month at quarter zoom, and gives the first its year", () => {
    const ticks = buildTicks(buildScale(["2027-01-15"], "2026-11-02", "quarter"));
    expect(ticks[0]).toMatchObject({ date: "2026-10-01", label: "Oct 2026" });
    expect(ticks.find((tick) => tick.date === "2026-11-01")?.label).toBe("Nov");
    expect(ticks.find((tick) => tick.date === "2027-01-01")?.label).toBe("Jan 2027");
  });

  it("adds weekly gridlines on Mondays at month zoom", () => {
    const ticks = buildTicks(buildScale([], TODAY, "month"));
    const monday = ticks.find((tick) => tick.date === "2026-11-09");
    expect(monday).toMatchObject({ label: "9", isMajor: false });
    expect(ticks.some((tick) => tick.date === "2026-11-10")).toBe(false);
  });

  it("doesn't let a Monday's number collide with the month's name", () => {
    const ticks = buildTicks(buildScale([], TODAY, "month"));
    expect(ticks.find((tick) => tick.date === "2026-11-01")?.label).toBe("Nov");
    expect(ticks.find((tick) => tick.date === "2026-11-02")).toMatchObject({ label: null, isMajor: false });
  });

  it("labels only quarters at year zoom", () => {
    const ticks = buildTicks(buildScale(["2027-06-01"], TODAY, "year"));
    expect(ticks.find((tick) => tick.date === "2027-01-01")).toMatchObject({ label: "Jan 2027", isMajor: true });
    expect(ticks.find((tick) => tick.date === "2027-02-01")).toMatchObject({ label: null, isMajor: false });
  });

  it("stays in x order", () => {
    const xs = buildTicks(buildScale(["2027-02-01"], TODAY, "month")).map((tick) => tick.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
  });
});

describe("findHotspots", () => {
  it("finds a cluster of critical events inside the window", () => {
    expect(findHotspots([event("2026-11-14"), event("2026-11-15"), event("2026-11-16")], 3, 7)).toEqual([{ start: "2026-11-14", end: "2026-11-16", count: 3 }]);
  });

  it("includes both ends of the window, and nothing beyond", () => {
    expect(findHotspots([event("2026-11-01"), event("2026-11-04"), event("2026-11-07")], 3, 7)).toHaveLength(1);
    expect(findHotspots([event("2026-11-01"), event("2026-11-04"), event("2026-11-08")], 3, 7)).toEqual([]);
  });

  it("doesn't fire below the threshold", () => {
    expect(findHotspots([event("2026-11-14"), event("2026-11-15")], 3, 7)).toEqual([]);
  });

  it("counts only gates and critical milestones", () => {
    const ordinary = event("2026-11-15", { kind: "milestone", isCritical: false });
    expect(findHotspots([event("2026-11-14"), ordinary, event("2026-11-16")], 3, 7)).toEqual([]);
  });

  it("merges overlapping clusters, counting each event once", () => {
    const dates = ["2026-11-01", "2026-11-02", "2026-11-03", "2026-11-06", "2026-11-07"];
    expect(findHotspots(dates.map((date) => event(date)), 3, 5)).toEqual([{ start: "2026-11-01", end: "2026-11-07", count: 5 }]);
  });

  it("keeps separate clusters apart", () => {
    const dates = ["2026-11-01", "2026-11-02", "2026-11-03", "2026-12-01", "2026-12-02", "2026-12-03"];
    expect(findHotspots(dates.map((date) => event(date)), 3, 7)).toHaveLength(2);
  });

  it("counts events on the same day", () => {
    expect(findHotspots([event("2026-11-14"), event("2026-11-14"), event("2026-11-14")], 3, 1)).toEqual([{ start: "2026-11-14", end: "2026-11-14", count: 3 }]);
  });

  it("is empty with no events", () => {
    expect(findHotspots([], 3, 7)).toEqual([]);
  });
});

describe("buildTimelineRows", () => {
  it("puts objectives before projects, most important first", () => {
    const items = [project({ id: "p1", priority: "low" }), project({ id: "p2", priority: "critical" }), objective({ id: "o1" })];
    expect(buildTimelineRows(snapshot({ workItems: items }), TODAY).map((row) => row.id)).toEqual(["o1", "p2", "p1"]);
  });

  it("leaves out finished work", () => {
    expect(buildTimelineRows(snapshot({ workItems: [project({ status: "completed" })] }), TODAY)).toEqual([]);
  });

  it("runs a project's bar on its forecast, with a ghost only where the baseline differs", () => {
    const [same] = buildTimelineRows(snapshot(), TODAY);
    expect(same).toMatchObject({ barStart: "2026-01-01", barEnd: "2026-12-01", ghostStart: null, ghostEnd: null });

    const [moved] = buildTimelineRows(snapshot({ workItems: [project({ forecastEndDate: "2027-02-01" })] }), TODAY);
    expect(moved).toMatchObject({ barEnd: "2027-02-01", ghostStart: "2026-01-01", ghostEnd: "2026-12-01" });
  });

  it("draws actual dates once they exist, without treating them as a moved baseline", () => {
    const [row] = buildTimelineRows(snapshot({ workItems: [project({ actualStartDate: "2026-02-01" })] }), TODAY);
    expect(row).toMatchObject({ barStart: "2026-02-01", ghostStart: null, ghostEnd: null });
  });

  it("copes with a project that has no dates", () => {
    const blank = project({ baselineStartDate: null, baselineEndDate: null, forecastStartDate: null, forecastEndDate: null });
    expect(buildTimelineRows(snapshot({ workItems: [blank] }), TODAY)[0]).toMatchObject({ barStart: null, barEnd: null, ghostStart: null });
  });

  it("runs an objective from creation to its target, and flags one with no end", () => {
    expect(buildTimelineRows(snapshot({ workItems: [objective()] }), TODAY)[0]).toMatchObject({ barStart: "2026-03-01", barEnd: "2027-01-01", isOpenEnded: false });
    expect(buildTimelineRows(snapshot({ workItems: [objective({ targetDate: null })] }), TODAY)[0]).toMatchObject({ barEnd: null, isOpenEnded: true });
    expect(buildTimelineRows(snapshot({ workItems: [objective({ targetDate: null, reviewDate: "2026-12-01" })] }), TODAY)[0]?.barEnd).toBe("2026-12-01");
  });

  it("gives a marker a ghost only when its baseline differs", () => {
    const data = snapshot({ milestones: [milestone({ id: "same" }), milestone({ id: "moved", forecastDate: "2026-12-01" }), milestone({ id: "tentative", baselineDate: null })] });
    const markers = buildTimelineRows(data, TODAY)[0]?.markers ?? [];
    expect(markers.find((marker) => marker.id === "same")?.baselineDate).toBeNull();
    expect(markers.find((marker) => marker.id === "moved")?.baselineDate).toBe("2026-11-10");
    expect(markers.find((marker) => marker.id === "tentative")?.baselineDate).toBeNull();
  });

  it("marks overdue and finished milestones, and leaves out those with no date", () => {
    const data = snapshot({
      milestones: [
        milestone({ id: "late", forecastDate: "2026-10-01" }),
        milestone({ id: "done", status: "completed", actualDate: "2026-10-05" }),
        milestone({ id: "nodate", baselineDate: null, forecastDate: null }),
      ],
    });
    const markers = buildTimelineRows(data, TODAY)[0]?.markers ?? [];
    expect(markers.map((marker) => marker.id)).toEqual(["late", "done"]);
    expect(markers[0]).toMatchObject({ isOverdue: true, isFinished: false });
    expect(markers[1]).toMatchObject({ isOverdue: false, isFinished: true, date: "2026-10-05" });
  });

  it("places an undecided gate on its due date, and a decided one on its decision date with the outcome", () => {
    const decided = gate({
      id: "decided",
      decisions: [{ id: "d", outcome: "pivot", decidedOn: "2026-10-15", nextReviewDate: null, supersedesId: null, createdAt: "2026-10-15T09:00:00.000Z" }],
    });
    const markers = buildTimelineRows(snapshot({ gates: [gate({ id: "open" }), decided] }), TODAY)[0]?.markers ?? [];
    expect(markers.find((marker) => marker.id === "open")).toMatchObject({ date: "2026-11-12", isFinished: false, outcome: null });
    expect(markers.find((marker) => marker.id === "decided")).toMatchObject({ date: "2026-10-15", isFinished: true, outcome: "pivot" });
  });

  it("orders a row's markers by date", () => {
    const data = snapshot({ milestones: [milestone({ id: "b", forecastDate: "2026-12-01" })], gates: [gate({ id: "a", forecastDate: "2026-11-01" })] });
    expect(buildTimelineRows(data, TODAY)[0]?.markers.map((marker) => marker.id)).toEqual(["a", "b"]);
  });
});

describe("timelineDates", () => {
  it("includes bars, ghosts, markers and marker ghosts, and no nulls", () => {
    const data = snapshot({ workItems: [project({ forecastEndDate: "2027-02-01" })], milestones: [milestone({ forecastDate: "2026-12-05" })] });
    const dates = timelineDates(buildTimelineRows(data, TODAY));
    expect(dates).toEqual(expect.arrayContaining(["2026-01-01", "2027-02-01", "2026-12-01", "2026-12-05", "2026-11-10"]));
    expect(dates.every((date) => date !== null)).toBe(true);
  });
});
