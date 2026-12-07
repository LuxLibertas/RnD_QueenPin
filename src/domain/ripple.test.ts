import { describe, expect, it } from "vitest";
import type { DependencyEnd, DependencyFacts } from "./dependencies";
import type { MilestoneFacts, ObjectiveFacts, ProjectFacts } from "./portfolio";
import { rippleOf, withSlip } from "./ripple";

const TODAY = "2026-12-07";

const ms = (id: string): DependencyEnd => ({ kind: "milestone", id });
const wi = (id: string): DependencyEnd => ({ kind: "workItem", id });

function dependency(blocker: DependencyEnd, blocked: DependencyEnd, type: DependencyFacts["type"] = "requires_completion"): DependencyFacts {
  return { id: `${blocker.id}-${blocked.id}`, type, blocker, blocked, note: "", blockerArchivedName: null };
}

function milestone(id: string, date: string, overrides: Partial<MilestoneFacts> = {}): MilestoneFacts {
  return { id, workItemId: "p", name: id, ownerId: null, isCritical: false, status: "in_progress", baselineDate: date, forecastDate: null, actualDate: null, ...overrides };
}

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
    baselineStartDate: "2027-01-01",
    baselineEndDate: "2027-03-01",
    forecastStartDate: null,
    forecastEndDate: null,
    actualStartDate: null,
    actualEndDate: null,
    ...overrides,
  };
}

function objective(id: string, targetDate: string | null): ObjectiveFacts {
  return { kind: "objective", id, name: id, ownerId: null, priority: "high", strategicImportance: "high", isCritical: false, createdAt: "2026-01-01T09:00:00.000Z", lastUpdatedAt: null, status: "active", targetDate, reviewDate: null };
}

describe("rippleOf", () => {
  // a (20 Dec) -> b (24 Dec) -> c (10 Jan). Each waits for the one before to finish.
  const chain = {
    dependencies: [dependency(ms("a"), ms("b")), dependency(ms("b"), ms("c"))],
    milestones: [milestone("a", "2026-12-20"), milestone("b", "2026-12-24"), milestone("c", "2027-01-10")],
    workItems: [],
  };

  it("pushes what waits, through chains, as far as each one's slack allows", () => {
    const effects = rippleOf(chain, ms("a"), 14, TODAY);
    // a lands 3 Jan, which pushes b from 24 Dec to 3 Jan. c at 10 Jan still has room.
    expect(effects).toEqual([{ end: ms("b"), name: "b", from: "2026-12-24", to: "2027-01-03", days: 10 }]);
  });

  it("reaches further with a longer slip, latest knock-on first", () => {
    const effects = rippleOf(chain, ms("a"), 28, TODAY);
    expect(effects.map((effect) => [effect.name, effect.to, effect.days])).toEqual([
      ["b", "2027-01-17", 24],
      ["c", "2027-01-17", 7],
    ]);
  });

  it("starts from where something is already held, not from its own date", () => {
    // b's own date is 1 Dec, already past, so it's held until a's 20 Dec. Slipping a moves it from there.
    const held = { ...chain, milestones: [milestone("a", "2026-12-20"), milestone("b", "2026-12-01"), milestone("c", "2027-01-10")] };
    const [effect] = rippleOf(held, ms("a"), 7, TODAY);
    expect(effect).toMatchObject({ name: "b", from: "2026-12-20", to: "2026-12-27", days: 7 });
  });

  it("moves nothing when the slipped date is still in the past", () => {
    const overdue = { ...chain, milestones: [milestone("a", "2026-11-01"), milestone("b", "2026-12-24"), milestone("c", "2027-01-10")] };
    expect(rippleOf(overdue, ms("a"), 7, TODAY)).toEqual([]);
  });

  it("ignores finished work, which can't slip, and slips of no days", () => {
    const done = { ...chain, milestones: [milestone("a", "2026-12-20", { status: "completed", actualDate: "2026-12-01" }), milestone("b", "2026-12-24"), milestone("c", "2027-01-10")] };
    expect(rippleOf(done, ms("a"), 30, TODAY)).toEqual([]);
    expect(rippleOf(chain, ms("a"), 0, TODAY)).toEqual([]);
    expect(rippleOf(chain, ms("a"), -5, TODAY)).toEqual([]);
    expect(rippleOf(chain, ms("a"), 2.5, TODAY)).toEqual([]);
  });

  it("follows a project that hasn't started on a start dependency", () => {
    const graph = { dependencies: [dependency(wi("p"), wi("q"), "requires_start")], milestones: [], workItems: [project("p"), project("q", { baselineStartDate: "2027-01-05", baselineEndDate: "2027-05-01" })] };
    expect(rippleOf(graph, wi("p"), 10, TODAY)).toEqual([{ end: wi("q"), name: "q", from: "2027-01-05", to: "2027-01-11", days: 6 }]);
  });

  it("carries a work item's open milestones with it, and reports what waits on them but not the milestones", () => {
    // Project p holds milestone a, which x in another project waits on. p's own b waits on a too.
    const graph = {
      dependencies: [dependency(ms("a"), ms("x")), dependency(ms("a"), ms("b"))],
      milestones: [milestone("a", "2026-12-20"), milestone("b", "2026-12-21"), milestone("x", "2026-12-22", { workItemId: "q" })],
      workItems: [project("p", { actualStartDate: "2026-11-01" }), project("q")],
    };
    expect(rippleOf(graph, wi("p"), 14, TODAY)).toEqual([{ end: ms("x"), name: "x", from: "2026-12-22", to: "2027-01-03", days: 12 }]);
  });

  it("doesn't report the slipped item itself, even when it waits on something", () => {
    const effects = rippleOf(chain, ms("b"), 30, TODAY);
    expect(effects.map((effect) => effect.name)).toEqual(["c"]);
  });
});

describe("withSlip", () => {
  it("moves a project that hasn't started whole, and one under way only at its end", () => {
    const [notStarted] = withSlip({ dependencies: [], milestones: [], workItems: [project("p")] }, wi("p"), 7).workItems as ProjectFacts[];
    expect(notStarted).toMatchObject({ forecastStartDate: "2027-01-08", forecastEndDate: "2027-03-08", baselineStartDate: "2027-01-01" });
    const [started] = withSlip({ dependencies: [], milestones: [], workItems: [project("p", { actualStartDate: "2026-11-01" })] }, wi("p"), 7).workItems as ProjectFacts[];
    expect(started).toMatchObject({ forecastStartDate: null, forecastEndDate: "2027-03-08" });
  });

  it("moves an objective's target, and leaves one without a target alone", () => {
    const graph = { dependencies: [], milestones: [], workItems: [objective("o", "2027-06-01"), objective("n", null)] };
    expect(withSlip(graph, wi("o"), 1).workItems[0]).toMatchObject({ targetDate: "2027-06-02" });
    expect(withSlip(graph, wi("n"), 1).workItems[1]).toMatchObject({ targetDate: null });
  });

  it("moves a work item's open milestones by the same amount, and leaves finished ones on record", () => {
    const graph = { dependencies: [], milestones: [milestone("open", "2027-01-10"), milestone("done", "2026-11-10", { status: "completed", actualDate: "2026-11-10" }), milestone("other", "2027-01-10", { workItemId: "q" })], workItems: [project("p"), project("q")] };
    const slipped = withSlip(graph, wi("p"), 7);
    expect(slipped.milestones.map((milestone) => milestone.forecastDate)).toEqual(["2027-01-17", null, null]);
  });

  it("leaves finished projects and everything else untouched", () => {
    const finished = project("p", { actualStartDate: "2026-01-01", actualEndDate: "2026-06-01" });
    const graph = { dependencies: [], milestones: [milestone("m", "2027-01-01")], workItems: [finished] };
    const slipped = withSlip(graph, wi("p"), 7);
    expect(slipped.workItems[0]).toBe(finished);
    expect(slipped.milestones[0]).toBe(graph.milestones[0]);
  });
});
