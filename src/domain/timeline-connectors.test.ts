import { describe, expect, it } from "vitest";
import type { LinkFacts } from "./dependencies";
import { buildConnectors, connectorPath, rowsHeight, type TimelineMarker, type TimelineRow, type TimeScale } from "./timeline";

const SCALE: TimeScale = { zoom: "month", start: "2026-11-01", end: "2027-01-01", pxPerDay: 10, width: 610 };
const HEIGHTS = { row: 30, child: 20 };

function marker(id: string, date: string, kind: TimelineMarker["kind"] = "milestone"): TimelineMarker {
  return { kind, id, name: id, date, baselineDate: null, isCritical: true, isOverdue: false, isFinished: false, milestoneStatus: null, outcome: null, couldSlipTo: null, canMove: true, baseline: null };
}

function row(id: string, markers: TimelineMarker[] = [], overrides: Partial<TimelineRow> = {}): TimelineRow {
  return { id, kind: "project", name: id, status: "active", barStart: "2026-11-11", barEnd: "2026-12-01", isOpenEnded: false, ghostStart: null, ghostEnd: null, markers, baselineStart: null, baselineEnd: null, canMoveBar: true, canMoveEnd: true, earliestEnd: "2026-11-11", ...overrides };
}

function link(blocker: LinkFacts["blocker"], blocked: LinkFacts["blocked"], overrides: Partial<LinkFacts> = {}): LinkFacts {
  return { id: "l", type: "requires_completion", blocker, blocked, state: "pending", ...overrides };
}

const milestoneEnd = (id: string) => ({ kind: "milestone" as const, id });
const itemEnd = (id: string) => ({ kind: "workItem" as const, id });

describe("connectorPath", () => {
  it("is an elbow going forwards", () => {
    expect(connectorPath({ x: 0, y: 10 }, { x: 100, y: 50 })).toBe("M0 10 H90 V50 H100");
  });

  it("is an S going backwards, which is what a knock-on looks like", () => {
    expect(connectorPath({ x: 100, y: 10 }, { x: 0, y: 50 })).toBe("M100 10 H110 V30 H-10 V50 H0");
  });

  it("loops above the row when both ends are on it", () => {
    expect(connectorPath({ x: 0, y: 50 }, { x: 100, y: 50 })).toBe("M0 50 H10 V38 H90 V50 H100");
  });

  it("uses the S when the ends are too close for an elbow", () => {
    expect(connectorPath({ x: 0, y: 10 }, { x: 15, y: 50 })).toBe("M0 10 H10 V30 H5 V50 H15");
  });
});

describe("buildConnectors", () => {
  const rows = [row("a", [marker("m1", "2026-11-06")]), row("b", [marker("m2", "2026-11-21")])];

  it("joins markers on collapsed rows at their dates", () => {
    const [connector] = buildConnectors(rows, new Set(), [link(milestoneEnd("m1"), milestoneEnd("m2"))], SCALE, HEIGHTS);
    expect(connector?.path).toBe(connectorPath({ x: 50, y: 15 }, { x: 200, y: 45 }));
  });

  it("moves a line to the marker's own row when expanded, and everything below shifts down", () => {
    const [connector] = buildConnectors(rows, new Set(["a", "b"]), [link(milestoneEnd("m1"), milestoneEnd("m2"))], SCALE, HEIGHTS);
    // a: 0-30, m1: 30-50, b: 50-80, m2: 80-100.
    expect(connector?.path).toBe(connectorPath({ x: 50, y: 40 }, { x: 200, y: 90 }));
  });

  it("counts gates in the expanded rows, though lines can't start from them", () => {
    const withGate = [row("a", [marker("g", "2026-11-03", "gate"), marker("m1", "2026-11-06")]), row("b", [marker("m2", "2026-11-21")])];
    const [connector] = buildConnectors(withGate, new Set(["a"]), [link(milestoneEnd("m1"), milestoneEnd("m2"))], SCALE, HEIGHTS);
    // a: 0-30, g: 30-50, m1: 50-70, b: 70-100.
    expect(connector?.path).toBe(connectorPath({ x: 50, y: 60 }, { x: 200, y: 85 }));
  });

  it("starts from a bar's end for requires_completion, and its start for requires_start", () => {
    const [finish] = buildConnectors(rows, new Set(), [link(itemEnd("a"), milestoneEnd("m2"))], SCALE, HEIGHTS);
    expect(finish?.path).toBe(connectorPath({ x: 300, y: 15 }, { x: 200, y: 45 }));
    const [start] = buildConnectors(rows, new Set(), [link(itemEnd("a"), milestoneEnd("m2"), { type: "requires_start" })], SCALE, HEIGHTS);
    expect(start?.path).toBe(connectorPath({ x: 100, y: 15 }, { x: 200, y: 45 }));
  });

  it("ends at a bar's start", () => {
    const [connector] = buildConnectors(rows, new Set(), [link(milestoneEnd("m1"), itemEnd("b"))], SCALE, HEIGHTS);
    expect(connector?.path).toBe(connectorPath({ x: 50, y: 15 }, { x: 100, y: 45 }));
  });

  it("carries the link's state through", () => {
    expect(buildConnectors(rows, new Set(), [link(milestoneEnd("m1"), milestoneEnd("m2"), { state: "knock_on" })], SCALE, HEIGHTS)[0]?.state).toBe("knock_on");
  });

  it("draws nothing when either end is filtered out", () => {
    expect(buildConnectors(rows, new Set(), [link(milestoneEnd("gone"), milestoneEnd("m2"))], SCALE, HEIGHTS)).toEqual([]);
    expect(buildConnectors(rows, new Set(), [link(itemEnd("a"), itemEnd("gone"))], SCALE, HEIGHTS)).toEqual([]);
  });

  it("draws nothing from a bar with no date", () => {
    const blank = [row("a", [], { barStart: null, barEnd: null }), row("b", [marker("m2", "2026-11-21")])];
    expect(buildConnectors(blank, new Set(), [link(itemEnd("a"), milestoneEnd("m2"))], SCALE, HEIGHTS)).toEqual([]);
  });
});

describe("rowsHeight", () => {
  it("adds a child row per marker when expanded", () => {
    const rows = [row("a", [marker("m1", "2026-11-06"), marker("g", "2026-11-07", "gate")]), row("b")];
    expect(rowsHeight(rows, new Set(), HEIGHTS)).toBe(60);
    expect(rowsHeight(rows, new Set(["a"]), HEIGHTS)).toBe(100);
  });
});
