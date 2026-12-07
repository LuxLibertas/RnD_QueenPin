import { describe, expect, it } from "vitest";
import { analyseDependencies, describeLinks, knockOnFor, linkRefusal, wouldCreateCycle, type DependencyEnd, type DependencyFacts } from "./dependencies";
import type { MilestoneFacts, ObjectiveFacts, ProjectFacts } from "./portfolio";

const TODAY = "2026-11-02";

function milestoneEnd(id: string): DependencyEnd {
  return { kind: "milestone", id };
}

function itemEnd(id: string): DependencyEnd {
  return { kind: "workItem", id };
}

function dependency(blocker: DependencyEnd, blocked: DependencyEnd, type: DependencyFacts["type"] = "requires_completion"): DependencyFacts {
  return { id: `${blocker.id}-${blocked.id}`, type, blocker, blocked, note: "", blockerArchivedName: null };
}

function milestone(id: string, forecastDate: string | null, overrides: Partial<MilestoneFacts> = {}): MilestoneFacts {
  return { id, workItemId: "p", name: id, ownerId: null, isCritical: false, status: "in_progress", baselineDate: forecastDate, forecastDate, actualDate: null, ...overrides };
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
    baselineStartDate: "2026-12-01",
    baselineEndDate: "2027-06-01",
    forecastStartDate: "2026-12-01",
    forecastEndDate: "2027-06-01",
    actualStartDate: null,
    actualEndDate: null,
    ...overrides,
  };
}

function objective(id: string, targetDate: string | null): ObjectiveFacts {
  return { kind: "objective", id, name: id, ownerId: null, priority: "high", strategicImportance: "high", isCritical: false, createdAt: "2026-01-01T09:00:00.000Z", lastUpdatedAt: null, status: "active", targetDate, reviewDate: null };
}

function analyse(dependencies: DependencyFacts[], milestones: MilestoneFacts[], workItems: (ProjectFacts | ObjectiveFacts)[] = []) {
  return analyseDependencies({ dependencies, milestones, workItems }, TODAY);
}

describe("wouldCreateCycle", () => {
  const a = milestoneEnd("a");
  const b = milestoneEnd("b");
  const c = milestoneEnd("c");

  it("refuses something waiting on itself", () => {
    expect(wouldCreateCycle([], a, a)).toBe(true);
  });

  it("allows a plain new link", () => {
    expect(wouldCreateCycle([], a, b)).toBe(false);
  });

  it("refuses the reverse of an existing link", () => {
    expect(wouldCreateCycle([dependency(a, b)], b, a)).toBe(true);
  });

  it("refuses a loop through a longer chain", () => {
    expect(wouldCreateCycle([dependency(a, b), dependency(b, c)], c, a)).toBe(true);
  });

  it("allows a second route to the same place, which isn't a loop", () => {
    expect(wouldCreateCycle([dependency(a, b), dependency(b, c)], a, c)).toBe(false);
  });

  it("copes with a cycle already in the data", () => {
    expect(wouldCreateCycle([dependency(a, b), dependency(b, a)], a, c)).toBe(false);
  });

  it("treats a milestone and a work item with the same id as different things", () => {
    expect(wouldCreateCycle([], milestoneEnd("x"), itemEnd("x"))).toBe(false);
  });
});

describe("analyseDependencies", () => {
  it("reports a later blocker as a knock-on, and doesn't change anything", () => {
    const blocked = milestone("b", "2026-11-10");
    const analysis = analyse([dependency(milestoneEnd("a"), milestoneEnd("b"))], [milestone("a", "2026-11-20"), blocked]);
    expect(knockOnFor(analysis, milestoneEnd("b"))).toMatchObject({ ownDate: "2026-11-10", couldSlipTo: "2026-11-20", daysLater: 10 });
    expect(blocked.forecastDate).toBe("2026-11-10");
  });

  it("reports no knock-on when the blocker lands in time", () => {
    const analysis = analyse([dependency(milestoneEnd("a"), milestoneEnd("b"))], [milestone("a", "2026-11-05"), milestone("b", "2026-11-10")]);
    expect(knockOnFor(analysis, milestoneEnd("b"))).toMatchObject({ couldSlipTo: null, daysLater: 0 });
  });

  it("names a slipping blocker even when it doesn't push this date", () => {
    const late = milestone("a", "2026-11-05", { baselineDate: "2026-11-01" });
    const analysis = analyse([dependency(milestoneEnd("a"), milestoneEnd("b"))], [late, milestone("b", "2026-11-10")]);
    expect(knockOnFor(analysis, milestoneEnd("b"))?.slippingBlockers.map((row) => row.name)).toEqual(["a"]);
  });

  it("treats an overdue blocker as landing today at the earliest", () => {
    const analysis = analyse([dependency(milestoneEnd("a"), milestoneEnd("b"))], [milestone("a", "2026-10-01"), milestone("b", "2026-10-20")]);
    expect(knockOnFor(analysis, milestoneEnd("b"))?.couldSlipTo).toBe(TODAY);
  });

  it("carries through a chain", () => {
    const analysis = analyse(
      [dependency(milestoneEnd("a"), milestoneEnd("b")), dependency(milestoneEnd("b"), milestoneEnd("c"))],
      [milestone("a", "2026-12-20"), milestone("b", "2026-11-10"), milestone("c", "2026-11-15")],
    );
    expect(knockOnFor(analysis, milestoneEnd("c"))).toMatchObject({ couldSlipTo: "2026-12-20", daysLater: 35 });
  });

  it("takes the latest of several blockers, and lists it first", () => {
    const analysis = analyse(
      [dependency(milestoneEnd("early"), milestoneEnd("b")), dependency(milestoneEnd("late"), milestoneEnd("b"))],
      [milestone("early", "2026-11-20"), milestone("late", "2026-12-20"), milestone("b", "2026-11-10")],
    );
    const knockOn = knockOnFor(analysis, milestoneEnd("b"));
    expect(knockOn?.couldSlipTo).toBe("2026-12-20");
    expect(knockOn?.blockers.map((row) => row.name)).toEqual(["late", "early"]);
  });

  it("ignores a finished blocker", () => {
    const done = milestone("a", "2026-12-20", { status: "completed", actualDate: "2026-10-01" });
    const analysis = analyse([dependency(milestoneEnd("a"), milestoneEnd("b"))], [done, milestone("b", "2026-11-10")]);
    expect(knockOnFor(analysis, milestoneEnd("b"))).toMatchObject({ couldSlipTo: null, blockers: [] });
  });

  it("doesn't count a finished blocker against something already past its date", () => {
    const done = milestone("a", "2026-10-30", { status: "completed", actualDate: "2026-10-30" });
    const analysis = analyse([dependency(milestoneEnd("a"), milestoneEnd("b"))], [done, milestone("b", "2026-10-20")]);
    expect(knockOnFor(analysis, milestoneEnd("b"))).toMatchObject({ couldSlipTo: null, blockers: [] });
  });

  it.each([
    ["cancelled", project("blocker", { status: "cancelled", forecastEndDate: "2027-01-15" })],
    ["finished", project("blocker", { status: "completed", forecastEndDate: "2027-01-15" })],
  ])("doesn't let a %s project hold anything up", (_label, blocker) => {
    const analysis = analyse([dependency(itemEnd("blocker"), milestoneEnd("b"))], [milestone("b", "2026-11-10")], [blocker]);
    expect(knockOnFor(analysis, milestoneEnd("b"))).toMatchObject({ couldSlipTo: null, blockers: [] });
  });

  it("doesn't let an abandoned objective hold anything up", () => {
    const abandoned = { ...objective("o", "2027-01-15"), status: "abandoned" as const };
    const analysis = analyse([dependency(itemEnd("o"), milestoneEnd("b"))], [milestone("b", "2026-11-10")], [abandoned]);
    expect(knockOnFor(analysis, milestoneEnd("b"))).toMatchObject({ couldSlipTo: null, blockers: [] });
  });

  it("doesn't let a milestone on stopped work hold anything up", () => {
    const orphaned = milestone("a", "2027-01-15", { workItemId: "stopped" });
    const analysis = analyse([dependency(milestoneEnd("a"), milestoneEnd("b"))], [orphaned, milestone("b", "2026-11-10")], [project("stopped", { status: "cancelled" })]);
    expect(knockOnFor(analysis, milestoneEnd("b"))).toMatchObject({ couldSlipTo: null, blockers: [] });
  });

  it("reports nothing for stopped work that was waiting", () => {
    const analysis = analyse([dependency(milestoneEnd("a"), itemEnd("p"))], [milestone("a", "2027-01-15")], [project("p", { status: "cancelled" })]);
    expect(knockOnFor(analysis, itemEnd("p"))).toBeNull();
  });

  it("warns about a cancelled project still being waited on", () => {
    const analysis = analyse([dependency(itemEnd("blocker"), milestoneEnd("b"))], [milestone("b", "2026-11-10")], [project("blocker", { status: "cancelled" })]);
    expect(knockOnFor(analysis, milestoneEnd("b"))?.stoppedBlockers).toEqual([{ end: itemEnd("blocker"), name: "blocker", stoppedAs: "cancelled", stoppedParentName: null }]);
  });

  it("warns about an abandoned objective still being waited on", () => {
    const abandoned = { ...objective("o", null), status: "abandoned" as const };
    const analysis = analyse([dependency(itemEnd("o"), milestoneEnd("b"))], [milestone("b", "2026-11-10")], [abandoned]);
    expect(knockOnFor(analysis, milestoneEnd("b"))?.stoppedBlockers[0]?.stoppedAs).toBe("abandoned");
  });

  it("warns about an open milestone whose work was cancelled, and names the work", () => {
    const orphaned = milestone("a", "2027-01-15", { workItemId: "stopped" });
    const analysis = analyse([dependency(milestoneEnd("a"), milestoneEnd("b"))], [orphaned, milestone("b", "2026-11-10")], [project("stopped", { name: "Kit", status: "cancelled" })]);
    expect(knockOnFor(analysis, milestoneEnd("b"))?.stoppedBlockers[0]).toMatchObject({ name: "a", stoppedAs: "cancelled", stoppedParentName: "Kit" });
  });

  it("doesn't warn about a milestone delivered before its work was cancelled", () => {
    const delivered = milestone("a", "2026-10-01", { workItemId: "stopped", status: "completed", actualDate: "2026-10-01" });
    const analysis = analyse([dependency(milestoneEnd("a"), milestoneEnd("b"))], [delivered, milestone("b", "2026-11-10")], [project("stopped", { status: "cancelled" })]);
    expect(knockOnFor(analysis, milestoneEnd("b"))?.stoppedBlockers).toEqual([]);
  });

  it("doesn't warn about work that finished, because that delivered", () => {
    const analysis = analyse([dependency(itemEnd("blocker"), milestoneEnd("b"))], [milestone("b", "2026-11-10")], [project("blocker", { status: "completed" })]);
    expect(knockOnFor(analysis, milestoneEnd("b"))?.stoppedBlockers).toEqual([]);
  });

  it("doesn't warn when a requires_start dependency was met before the work was cancelled", () => {
    const blocker = project("blocker", { status: "cancelled", actualStartDate: "2026-10-01" });
    const analysis = analyse([dependency(itemEnd("blocker"), milestoneEnd("b"), "requires_start")], [milestone("b", "2026-11-10")], [blocker]);
    expect(knockOnFor(analysis, milestoneEnd("b"))?.stoppedBlockers).toEqual([]);
  });

  it("warns about an archived blocker, which would otherwise vanish without a word", () => {
    const link = { ...dependency(milestoneEnd("gone"), milestoneEnd("b")), blockerArchivedName: "Old milestone" };
    const analysis = analyse([link], [milestone("b", "2026-11-10")]);
    expect(knockOnFor(analysis, milestoneEnd("b"))?.stoppedBlockers[0]).toMatchObject({ name: "Old milestone", stoppedAs: "archived" });
  });

  it("ignores a finished item that was waiting", () => {
    const done = milestone("b", "2026-11-10", { status: "completed", actualDate: "2026-11-01" });
    const analysis = analyse([dependency(milestoneEnd("a"), milestoneEnd("b"))], [milestone("a", "2026-12-20"), done]);
    expect(knockOnFor(analysis, milestoneEnd("b"))).toBeNull();
  });

  it("counts requires_start as met once started", () => {
    const analysis = analyse(
      [dependency(itemEnd("started"), milestoneEnd("b"), "requires_start")],
      [milestone("b", "2026-11-10")],
      [project("started", { actualStartDate: "2026-10-01" })],
    );
    expect(knockOnFor(analysis, milestoneEnd("b"))).toMatchObject({ couldSlipTo: null, blockers: [] });
  });

  it("doesn't count a started blocker against something already past its date", () => {
    const analysis = analyse(
      [dependency(itemEnd("started"), milestoneEnd("b"), "requires_start")],
      [milestone("b", "2026-10-20")],
      [project("started", { actualStartDate: "2026-10-30" })],
    );
    expect(knockOnFor(analysis, milestoneEnd("b"))).toMatchObject({ couldSlipTo: null, blockers: [] });
  });

  it("uses the start date for requires_start until it starts", () => {
    const analysis = analyse([dependency(itemEnd("later"), milestoneEnd("b"), "requires_start")], [milestone("b", "2026-11-10")], [project("later", { forecastStartDate: "2026-12-01" })]);
    expect(knockOnFor(analysis, milestoneEnd("b"))?.couldSlipTo).toBe("2026-12-01");
  });

  it("uses the end date for requires_completion on a project", () => {
    const analysis = analyse([dependency(itemEnd("p"), milestoneEnd("b"))], [milestone("b", "2026-11-10")], [project("p", { forecastEndDate: "2027-01-15" })]);
    expect(knockOnFor(analysis, milestoneEnd("b"))?.couldSlipTo).toBe("2027-01-15");
  });

  it("reports a project slipping from its baseline as a slipping blocker", () => {
    const analysis = analyse([dependency(itemEnd("p"), milestoneEnd("b"))], [milestone("b", "2027-12-01")], [project("p", { forecastEndDate: "2027-06-11" })]);
    expect(knockOnFor(analysis, milestoneEnd("b"))?.slippingBlockers[0]).toMatchObject({ name: "p", slipDays: 10 });
  });

  it("measures an unstarted project waiting on something by its start, and a started one by its end", () => {
    const blocker = milestone("a", "2026-12-15");
    const dependencies = (id: string) => [dependency(milestoneEnd("a"), itemEnd(id))];
    expect(knockOnFor(analyse(dependencies("p"), [blocker], [project("p")]), itemEnd("p"))).toMatchObject({ ownDate: "2026-12-01", couldSlipTo: "2026-12-15" });
    expect(knockOnFor(analyse(dependencies("p"), [blocker], [project("p", { actualStartDate: "2026-10-01" })]), itemEnd("p"))).toMatchObject({ ownDate: "2027-06-01", couldSlipTo: null });
  });

  it("copes with an objective waiting on a milestone, measured against its target", () => {
    const analysis = analyse([dependency(milestoneEnd("a"), itemEnd("o"))], [milestone("a", "2027-01-15")], [objective("o", "2026-12-01")]);
    expect(knockOnFor(analysis, itemEnd("o"))).toMatchObject({ couldSlipTo: "2027-01-15", daysLater: 45 });
  });

  it("copes with no dates on either side", () => {
    const analysis = analyse([dependency(milestoneEnd("a"), milestoneEnd("b"))], [milestone("a", null), milestone("b", null)]);
    expect(knockOnFor(analysis, milestoneEnd("b"))).toMatchObject({ couldSlipTo: null, daysLater: 0 });
  });

  it("doesn't hang on a cycle already in the data", () => {
    const analysis = analyse([dependency(milestoneEnd("a"), milestoneEnd("b")), dependency(milestoneEnd("b"), milestoneEnd("a"))], [milestone("a", "2026-11-10"), milestone("b", "2026-11-20")]);
    expect(analysis.size).toBe(2);
  });

  it("ignores a link to something no longer in the active portfolio", () => {
    const analysis = analyse([dependency(milestoneEnd("gone"), milestoneEnd("b"))], [milestone("b", "2026-11-10")]);
    expect(knockOnFor(analysis, milestoneEnd("b"))).toMatchObject({ couldSlipTo: null, blockers: [] });
  });

  it("returns nothing for items with no dependencies", () => {
    expect(knockOnFor(analyse([], [milestone("a", "2026-11-10")]), milestoneEnd("a"))).toBeNull();
  });
});

describe("describeLinks", () => {
  function stateOf(dependencies: DependencyFacts[], milestones: MilestoneFacts[], workItems: (ProjectFacts | ObjectiveFacts)[] = []) {
    const data = { dependencies, milestones, workItems };
    return describeLinks(data, analyseDependencies(data, TODAY)).map((link) => link.state);
  }

  const link = dependency(milestoneEnd("a"), milestoneEnd("b"));

  it("says when a blocker is pushing what waits on it", () => {
    expect(stateOf([link], [milestone("a", "2026-11-20"), milestone("b", "2026-11-10")])).toEqual(["knock_on"]);
  });

  it("says when a blocker is on course", () => {
    expect(stateOf([link], [milestone("a", "2026-11-05"), milestone("b", "2026-11-10")])).toEqual(["pending"]);
  });

  it("doesn't call it a knock-on when the blocker lands on the very date", () => {
    expect(stateOf([link], [milestone("a", "2026-11-10"), milestone("b", "2026-11-10")])).toEqual(["pending"]);
  });

  it("says when it's met", () => {
    expect(stateOf([link], [milestone("a", "2026-11-05", { status: "completed", actualDate: "2026-11-01" }), milestone("b", "2026-11-10")])).toEqual(["met"]);
  });

  it("treats a finished waiter as met, with nothing left to push", () => {
    expect(stateOf([link], [milestone("a", "2026-11-20"), milestone("b", "2026-11-10", { status: "completed", actualDate: "2026-11-01" })])).toEqual(["met"]);
  });

  it("says when the blocker has stopped", () => {
    expect(stateOf([dependency(itemEnd("blocker"), milestoneEnd("b"))], [milestone("b", "2026-11-10")], [project("blocker", { status: "cancelled" })])).toEqual(["stopped"]);
  });

  it("copes with no dates", () => {
    expect(stateOf([link], [milestone("a", null), milestone("b", null)])).toEqual(["pending"]);
  });
});

describe("what counts as started, and as slipping", () => {
  const TODAY = "2026-11-03";
  const start = { id: "d", type: "requires_start", blocker: { kind: "milestone", id: "a" }, blocked: { kind: "milestone", id: "b" }, note: "", blockerArchivedName: null } as const;
  const milestoneFact = (id: string, baselineDate: string, status: MilestoneFacts["status"] = "not_started"): MilestoneFacts => ({ id, workItemId: "none", name: id, ownerId: null, isCritical: false, status, baselineDate, forecastDate: baselineDate, actualDate: null });

  it("a milestone blocked before it began hasn't met a dependency on its start", () => {
    const analysis = analyseDependencies({ dependencies: [start], milestones: [milestoneFact("a", "2027-03-01", "blocked"), milestoneFact("b", "2027-01-01")], workItems: [] }, TODAY);
    expect(analysis.get("milestone:b")?.couldSlipTo).toBe("2027-03-01");
  });

  it("a milestone under way has", () => {
    const analysis = analyseDependencies({ dependencies: [start], milestones: [milestoneFact("a", "2027-03-01", "in_progress"), milestoneFact("b", "2027-01-01")], workItems: [] }, TODAY);
    expect(analysis.get("milestone:b")?.blockers).toEqual([]);
  });

  function projectFact(id: string, end: { baseline: string | null; forecast: string | null; actual?: string }): ProjectFacts {
    return { id, kind: "project", name: id, ownerId: null, priority: "high", strategicImportance: "high", isCritical: false, createdAt: "2026-01-01T00:00:00.000Z", lastUpdatedAt: null, status: "active", baselineStartDate: null, baselineEndDate: end.baseline, forecastStartDate: null, forecastEndDate: end.forecast, actualStartDate: null, actualEndDate: end.actual ?? null };
  }
  const slipping = (blocker: ProjectFacts) =>
    analyseDependencies(
      {
        dependencies: [{ id: "d", type: "requires_completion", blocker: { kind: "workItem", id: blocker.id }, blocked: { kind: "workItem", id: "waits" }, note: "", blockerArchivedName: null }],
        milestones: [],
        workItems: [blocker, projectFact("waits", { baseline: "2027-06-01", forecast: "2027-06-01" })],
      },
      TODAY,
    ).get("workItem:waits")?.slippingBlockers;

  it("a project past an unchanged forecast end is as late as a milestone would be", () => {
    expect(slipping(projectFact("late", { baseline: "2026-09-01", forecast: "2026-09-01" }))?.map((row) => [row.name, row.slipDays])).toEqual([["late", 63]]);
  });

  it("a project with a later forecast slips by the difference", () => {
    expect(slipping(projectFact("moved", { baseline: "2026-12-01", forecast: "2026-12-11" }))?.map((row) => row.slipDays)).toEqual([10]);
  });

  it("a project on its baseline isn't slipping", () => {
    expect(slipping(projectFact("fine", { baseline: "2026-12-01", forecast: "2026-12-01" }))).toEqual([]);
  });

  it("a project with no dates isn't slipping", () => {
    expect(slipping(projectFact("undated", { baseline: null, forecast: null }))).toEqual([]);
  });
});

describe("linkRefusal", () => {
  const existing = [dependency(milestoneEnd("a"), milestoneEnd("b")), dependency(milestoneEnd("b"), itemEnd("p"))];

  it("allows a new link that closes no loop", () => {
    expect(linkRefusal(existing, milestoneEnd("a"), itemEnd("q"))).toBeNull();
  });

  it("refuses a link from something to itself", () => {
    expect(linkRefusal([], itemEnd("p"), itemEnd("p"))).toBe("same_item");
  });

  it("refuses a link that already exists, whatever its type", () => {
    expect(linkRefusal(existing, milestoneEnd("a"), milestoneEnd("b"))).toBe("duplicate");
  });

  it("refuses a link that would close a loop, directly or through a chain", () => {
    expect(linkRefusal(existing, milestoneEnd("b"), milestoneEnd("a"))).toBe("loop");
    expect(linkRefusal(existing, itemEnd("p"), milestoneEnd("a"))).toBe("loop");
  });

  it("tells a work item from a milestone with the same id", () => {
    expect(linkRefusal(existing, itemEnd("a"), milestoneEnd("b"))).toBeNull();
  });
});
