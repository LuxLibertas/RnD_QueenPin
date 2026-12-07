import { describe, expect, it } from "vitest";
import type { LinkFacts } from "./dependencies";
import { buildDsm, cellKey, isOnTrace, positionIn, rippleOnShow, traceFrom, worstState, type DsmInput, type DsmModel } from "./dsm";
import type { TimelineMarker, TimelineRow } from "./timeline";

const TODAY = "2026-12-07";

function marker(id: string, date: string, overrides: Partial<TimelineMarker> = {}): TimelineMarker {
  return { kind: "milestone", id, name: id, date, baselineDate: null, isCritical: false, isOverdue: false, isFinished: false, milestoneStatus: "in_progress", outcome: null, couldSlipTo: null, canMove: true, baseline: date, ...overrides };
}

function row(id: string, start: string, end: string, markers: TimelineMarker[] = [], overrides: Partial<TimelineRow> = {}): TimelineRow {
  return { id, kind: "project", name: id, status: "active", barStart: start, barEnd: end, isOpenEnded: false, ghostStart: null, ghostEnd: null, markers, baselineStart: start, baselineEnd: end, canMoveBar: true, canMoveEnd: true, earliestEnd: start, ...overrides };
}

const ms = (id: string) => ({ kind: "milestone" as const, id });
const wi = (id: string) => ({ kind: "workItem" as const, id });

let linkCounter = 0;
function link(blocker: LinkFacts["blocker"], blocked: LinkFacts["blocked"], state: LinkFacts["state"] = "pending"): LinkFacts {
  linkCounter += 1;
  return { id: `l${linkCounter}`, type: "requires_completion", blocker, blocked, state };
}

// a (Jan) has m1; b (Feb) has m2 and m3; c (Mar) stands alone.
const ROWS = [row("b", "2027-02-01", "2027-03-01", [marker("m2", "2027-02-10"), marker("m3", "2027-02-20")]), row("a", "2027-01-01", "2027-02-01", [marker("m1", "2027-01-15")]), row("c", "2027-03-01", "2027-04-01")];
const PARENTS = new Map([
  ["m1", "a"],
  ["m2", "b"],
  ["m3", "b"],
  ["undated", "c"],
]);

function build(links: LinkFacts[], overrides: Partial<DsmInput> = {}): DsmModel {
  return buildDsm({ rows: ROWS, links, milestoneParents: PARENTS, expanded: new Set(), order: "plan", onlyLinked: false, today: TODAY, ...overrides });
}

const keys = (model: DsmModel) => model.elements.map((element) => element.key);
const cellAt = (model: DsmModel, rowKey: string, colKey: string) => {
  const row = keys(model).indexOf(rowKey);
  const col = keys(model).indexOf(colKey);
  return model.cells.find((cell) => cellKey(cell.row, cell.col) === cellKey(row, col)) ?? null;
};

describe("buildDsm", () => {
  it("keeps the timeline's order in plan order, one element per collapsed item", () => {
    expect(keys(build([]))).toEqual(["workItem:b", "workItem:a", "workItem:c"]);
  });

  it("puts what waits in the row and what it waits on in the column", () => {
    const model = build([link(wi("a"), wi("b"))]);
    expect(model.cells).toEqual([expect.objectContaining({ row: 0, col: 1 })]);
  });

  it("rolls a collapsed item's milestone links up to the item", () => {
    const model = build([link(ms("m1"), ms("m2")), link(ms("m1"), ms("m3"), "knock_on")]);
    const cell = cellAt(model, "workItem:b", "workItem:a");
    expect(cell?.links).toHaveLength(2);
    expect(cell?.state).toBe("knock_on");
  });

  it("shows milestones as their own rows once their item is expanded", () => {
    const model = build([link(ms("m1"), ms("m2"))], { expanded: new Set(["b"]) });
    expect(keys(model)).toEqual(["workItem:b", "milestone:m2", "milestone:m3", "workItem:a", "workItem:c"]);
    expect(cellAt(model, "milestone:m2", "workItem:a")).not.toBeNull();
  });

  it("rolls up a milestone that has no row of its own, such as one without a date", () => {
    const model = build([link(ms("undated"), wi("a"))]);
    expect(cellAt(model, "workItem:a", "workItem:c")).not.toBeNull();
  });

  it("counts links inside a collapsed item rather than drawing them on the diagonal", () => {
    const model = build([link(ms("m2"), ms("m3"))]);
    expect(model.cells).toEqual([]);
    expect(model.elements.find((element) => element.key === "workItem:b")?.internalLinks).toBe(1);
  });

  it("leaves out links to anything not on show", () => {
    expect(build([link(wi("gone"), wi("a")), link(ms("unknown"), wi("a"))]).cells).toEqual([]);
  });

  it("can't expand an item with no dated milestones", () => {
    const model = build([], { expanded: new Set(["c"]) });
    expect(model.elements.find((element) => element.key === "workItem:c")?.isExpanded).toBe(false);
  });

  it("sorts by start date, milestones among items, in date order", () => {
    const model = build([], { order: "date", expanded: new Set(["a", "b"]) });
    expect(keys(model)).toEqual(["workItem:a", "milestone:m1", "workItem:b", "milestone:m2", "milestone:m3", "workItem:c"]);
  });

  it("sorts by flow so everything sits below the diagonal when there's no loop", () => {
    // c waits on b, b waits on a: flow order is a, b, c whatever the plan order.
    const model = build([link(wi("b"), wi("c")), link(wi("a"), wi("b"))], { order: "flow" });
    expect(keys(model)).toEqual(["workItem:a", "workItem:b", "workItem:c"]);
    expect(model.cells.every((cell) => cell.col < cell.row)).toBe(true);
    expect(model.summary.againstOrder).toBe(0);
    expect(model.summary.stages).toBe(3);
  });

  it("finds coupled work, which only shows once milestones roll up", () => {
    // b's m2 waits on a's m1, and a waits on b's m3: no loop among milestones, but a and b need each other.
    const links = [link(ms("m1"), ms("m2")), link(ms("m3"), wi("a"))];
    const collapsed = build(links, { order: "flow" });
    expect(collapsed.summary.coupledGroups).toBe(1);
    expect(collapsed.elements.filter((element) => element.coupledGroup === 1).map((element) => element.key)).toEqual(["workItem:a", "workItem:b"]);
    expect(collapsed.summary.againstOrder).toBe(1);

    const expanded = build(links, { order: "flow", expanded: new Set(["a", "b"]) });
    expect(expanded.summary.coupledGroups).toBe(0);
    expect(expanded.summary.againstOrder).toBe(0);
  });

  it("hides unlinked work on request, keeping a linked milestone's parent as its heading", () => {
    const model = build([link(ms("m1"), ms("m2"))], { expanded: new Set(["b"]), onlyLinked: true });
    expect(keys(model)).toEqual(["workItem:b", "milestone:m2", "workItem:a"]);
  });

  it("summarises links, states and the work most waited on", () => {
    const model = build([link(wi("a"), wi("b"), "knock_on"), link(wi("a"), wi("c"), "stopped"), link(wi("b"), wi("c"), "met")]);
    expect(model.summary).toMatchObject({ links: 3, knockOns: 1, stopped: 1, crossWork: 3, coupledGroups: 0, mostWaitedOn: { key: "workItem:a", count: 2 } });
  });

  it("names nothing as most waited on when nothing is waited on by more than one", () => {
    expect(build([link(wi("a"), wi("b")), link(wi("b"), wi("c"))]).summary.mostWaitedOn).toBeNull();
  });

  it("has nothing to summarise for an unlinked or empty portfolio", () => {
    expect(build([]).summary).toEqual({ links: 0, knockOns: 0, stopped: 0, againstOrder: 0, crossWork: 0, coupledGroups: 0, stages: 0, mostWaitedOn: null });
    const empty = buildDsm({ rows: [], links: [], milestoneParents: new Map(), expanded: new Set(), order: "flow", onlyLinked: true, today: TODAY });
    expect(empty.elements).toEqual([]);
    expect(empty.window).toEqual({ start: TODAY, end: TODAY });
  });

  it("counts a loop as one stage", () => {
    // c waits on the loop of a and b's halves, so there are two stages, not three.
    const model = build([link(ms("m1"), ms("m2")), link(ms("m3"), wi("a")), link(wi("b"), wi("c"))], { order: "flow" });
    expect(model.summary.stages).toBe(2);
  });

  it("spans a window over everything on show and today", () => {
    expect(build([]).window).toEqual({ start: "2026-12-07", end: "2027-04-01" });
  });
});

describe("worstState", () => {
  it("ranks stopped over knock-on over pending over met", () => {
    const states = (values: LinkFacts["state"][]) => worstState(values.map((state) => link(wi("x"), wi("y"), state)));
    expect(states(["met", "pending"])).toBe("pending");
    expect(states(["knock_on", "stopped", "pending"])).toBe("stopped");
    expect(states(["met"])).toBe("met");
  });
});

describe("positionIn", () => {
  const window = { start: "2027-01-01", end: "2027-01-11" };

  it("is a fraction of the window, held inside it", () => {
    expect(positionIn(window, "2027-01-06")).toBe(0.5);
    expect(positionIn(window, "2026-12-01")).toBe(0);
    expect(positionIn(window, "2027-03-01")).toBe(1);
  });

  it("puts everything in the middle of a window one day long", () => {
    expect(positionIn({ start: "2027-01-01", end: "2027-01-01" }, "2027-01-01")).toBe(0.5);
  });
});

describe("tracing", () => {
  // c waits on b, b waits on a, and d (not linked to the chain) waits on a too.
  const rows = [row("a", "2027-01-01", "2027-02-01"), row("b", "2027-02-01", "2027-03-01"), row("c", "2027-03-01", "2027-04-01"), row("d", "2027-03-01", "2027-04-01")];
  const model = buildDsm({ rows, links: [link(wi("a"), wi("b")), link(wi("b"), wi("c")), link(wi("a"), wi("d"))], milestoneParents: new Map(), expanded: new Set(), order: "plan", onlyLinked: false, today: TODAY });

  it("follows chains both ways from the selected element", () => {
    const trace = traceFrom(model, "workItem:b");
    expect([...trace.upstream]).toEqual(["workItem:a"]);
    expect([...trace.downstream]).toEqual(["workItem:c"]);
    expect([...traceFrom(model, "workItem:a").downstream].sort()).toEqual(["workItem:b", "workItem:c", "workItem:d"]);
  });

  it("marks only the links on those chains", () => {
    const trace = traceFrom(model, "workItem:b");
    expect(isOnTrace("workItem:b", "workItem:a", "workItem:b", trace)).toBe(true);
    expect(isOnTrace("workItem:c", "workItem:b", "workItem:b", trace)).toBe(true);
    expect(isOnTrace("workItem:d", "workItem:a", "workItem:b", trace)).toBe(false);
  });

  it("is empty for something not on show", () => {
    const trace = traceFrom(model, "workItem:missing");
    expect(trace.upstream.size + trace.downstream.size).toBe(0);
  });

  it("stops at a loop instead of going round it", () => {
    const looped = buildDsm({ rows: rows.slice(0, 2), links: [link(wi("a"), wi("b")), link(wi("b"), wi("a"))], milestoneParents: new Map(), expanded: new Set(), order: "flow", onlyLinked: false, today: TODAY });
    const trace = traceFrom(looped, "workItem:a");
    expect([...trace.upstream]).toEqual(["workItem:b"]);
    expect([...trace.downstream]).toEqual(["workItem:b"]);
  });
});

describe("rippleOnShow", () => {
  const elements = [{ key: "workItem:a" }, { key: "workItem:b" }, { key: "milestone:m2" }];
  const parents = new Map([
    ["m1", "a"],
    ["m2", "b"],
    ["m3", "b"],
  ]);

  it("rolls a milestone without a row up to its item, which takes its largest delay", () => {
    const days = rippleOnShow(elements, parents, [{ end: ms("m1"), days: 3 }, { end: wi("a"), days: 9 }, { end: ms("m1"), days: 5 }], "workItem:x");
    expect(days.get("workItem:a")).toBe(9);
  });

  it("keeps a milestone with its own row on that row", () => {
    const days = rippleOnShow(elements, parents, [{ end: ms("m2"), days: 4 }, { end: ms("m3"), days: 2 }], "workItem:x");
    expect(days.get("milestone:m2")).toBe(4);
    expect(days.get("workItem:b")).toBe(2);
  });

  it("leaves out the slipped element and anything not on show", () => {
    const days = rippleOnShow(elements, parents, [{ end: wi("a"), days: 4 }, { end: wi("gone"), days: 4 }, { end: ms("orphan"), days: 4 }], "workItem:a");
    expect(days.size).toBe(0);
  });
});
