import { describe, expect, it } from "vitest";
import { NO_MONEY } from "./finance";
import { decisionsNeeded } from "./decisions-needed";
import type { DecisionFacts } from "./gate-status";
import { computeKpis, gatesAwaitingDecision } from "./kpis";
import type { GateFacts, MilestoneFacts, ObjectiveFacts, PortfolioSnapshot, ProjectFacts } from "./portfolio";
import { buildPortfolioRows, isCurrentWork, latestSignal } from "./portfolio";
import { DEFAULT_SETTINGS } from "./settings";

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
    createdAt: "2026-01-01T09:00:00.000Z",
    lastUpdatedAt: "2026-11-01T09:00:00.000Z",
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

function gate(overrides: Partial<GateFacts> = {}): GateFacts {
  return { id: "g", workItemId: "p", name: "Gate", decisionOwnerId: null, baselineDate: null, forecastDate: "2026-11-12", decisions: [], conditions: [], linkedMilestoneIds: [], ...overrides };
}

function milestone(overrides: Partial<MilestoneFacts> = {}): MilestoneFacts {
  return { id: "m", workItemId: "p", name: "Milestone", ownerId: null, isCritical: false, status: "in_progress", baselineDate: null, forecastDate: "2026-11-12", actualDate: null, ...overrides };
}

function snapshot(overrides: Partial<PortfolioSnapshot> = {}): PortfolioSnapshot {
  return { people: [], workItems: [project()], milestones: [], gates: [], signals: [], criteria: {}, projectObjectiveLinks: [], archivedPeopleNames: {}, risks: [], dependencies: [], personSkills: [], requiredSkills: [], approaches: [], allocations: [], unavailability: [], requirements: [], money: NO_MONEY, ...overrides };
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
    createdAt: "2026-01-01T09:00:00.000Z",
    lastUpdatedAt: "2026-11-01T09:00:00.000Z",
    status: "active",
    targetDate: null,
    reviewDate: null,
    ...overrides,
  };
}

function decision(overrides: Partial<DecisionFacts> & { id: string }): DecisionFacts {
  return { outcome: "go", decidedOn: "2026-10-01", nextReviewDate: null, supersedesId: null, createdAt: "2026-10-01T09:00:00.000Z", ...overrides };
}

describe("decisionsNeeded", () => {
  it("says why a gate is listed", () => {
    const [item] = decisionsNeeded(snapshot({ gates: [gate()] }), TODAY, DEFAULT_SETTINGS);
    expect(item).toMatchObject({ kind: "gate", title: "Gate", workItemName: "Project", isOverdue: false, why: "Decision due in 10 days" });
  });

  it("says when a decision is overdue", () => {
    const [item] = decisionsNeeded(snapshot({ gates: [gate({ forecastDate: "2026-10-28" })] }), TODAY, DEFAULT_SETTINGS);
    expect(item).toMatchObject({ isOverdue: true, why: "Decision overdue by 5 days" });
  });

  it("gets singular days and today right", () => {
    const why = (forecastDate: string) => decisionsNeeded(snapshot({ gates: [gate({ forecastDate })] }), TODAY, DEFAULT_SETTINGS)[0]?.why;
    expect(why("2026-11-03")).toBe("Decision due in 1 day");
    expect(why("2026-11-01")).toBe("Decision overdue by 1 day");
    expect(why(TODAY)).toBe("Decision due today");
  });

  it("explains a deferred gate through its review date", () => {
    const deferred = gate({ decisions: [decision({ id: "d", outcome: "defer", nextReviewDate: "2026-11-05" })] });
    expect(decisionsNeeded(snapshot({ gates: [deferred] }), TODAY, DEFAULT_SETTINGS)[0]?.why).toBe("Deferred, and the review is due in 3 days");
  });

  it("warns when a linked milestone won't be ready for the decision", () => {
    const late = milestone({ name: "Stability read-out", forecastDate: "2026-11-16" });
    const items = decisionsNeeded(snapshot({ milestones: [late], gates: [gate({ forecastDate: "2026-10-28", linkedMilestoneIds: ["m"] })] }), TODAY, DEFAULT_SETTINGS);
    expect(items[0]?.why).toBe(`Decision overdue by 5 days. Linked milestone "Stability read-out" isn't expected until 19 days after this date`);
  });

  it("doesn't warn about a linked milestone that's on time or finished", () => {
    const onTime = milestone({ forecastDate: "2026-11-01" });
    const finished = milestone({ id: "n", status: "completed", forecastDate: "2026-12-30", actualDate: "2026-11-01" });
    const items = decisionsNeeded(snapshot({ milestones: [onTime, finished], gates: [gate({ linkedMilestoneIds: ["m", "n"] })] }), TODAY, DEFAULT_SETTINGS);
    expect(items[0]?.why).toBe("Decision due in 10 days");
  });

  it("leaves out gates beyond the look-ahead, and decided gates", () => {
    const beyond = gate({ id: "far", forecastDate: "2027-01-01" });
    const decided = gate({ id: "done", decisions: [decision({ id: "d" })] });
    expect(decisionsNeeded(snapshot({ gates: [beyond, decided] }), TODAY, DEFAULT_SETTINGS)).toEqual([]);
  });

  it("respects the look-ahead from Settings, not a fixed number", () => {
    const shortWindow = { ...DEFAULT_SETTINGS, gateLookaheadDays: 5 };
    expect(decisionsNeeded(snapshot({ gates: [gate()] }), TODAY, shortWindow)).toEqual([]);
  });

  it("lists open conditions on the current decision, and says where they're from", () => {
    const decided = gate({
      decisions: [decision({ id: "d", outcome: "conditional_go" })],
      conditions: [
        { id: "c1", decisionId: "d", description: "Second supplier", status: "open", dueDate: "2026-10-30" },
        { id: "c2", decisionId: "d", description: "Already met", status: "met", dueDate: "2026-10-30" },
        { id: "c4", decisionId: "d", description: "Far off", status: "open", dueDate: "2027-06-01" },
      ],
    });
    const items = decisionsNeeded(snapshot({ gates: [decided] }), TODAY, DEFAULT_SETTINGS);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "condition", title: "Second supplier", gateId: "g", isOverdue: true });
    expect(items[0]?.why).toBe(`Condition on the CONDITIONAL GO at "Gate", overdue by 3 days`);
  });

  it("always lists an open condition with no due date, after the dated ones, and says it has none", () => {
    const decided = gate({
      decisions: [decision({ id: "d", outcome: "conditional_go" })],
      conditions: [
        { id: "c1", decisionId: "d", description: "Undated", status: "open", dueDate: null },
        { id: "c2", decisionId: "d", description: "Dated", status: "open", dueDate: "2026-11-20" },
        { id: "c3", decisionId: "d", description: "Undated but met", status: "met", dueDate: null },
      ],
    });
    const items = decisionsNeeded(snapshot({ gates: [decided] }), TODAY, DEFAULT_SETTINGS);
    expect(items.map((item) => item.title)).toEqual(["Dated", "Undated"]);
    expect(items[1]).toMatchObject({ kind: "condition", date: null, isOverdue: false, why: `Condition on the CONDITIONAL GO at "Gate", with no due date` });
  });

  it("shows an undated condition whatever the look-ahead", () => {
    const decided = gate({ decisions: [decision({ id: "d", outcome: "conditional_go" })], conditions: [{ id: "c1", decisionId: "d", description: "Undated", status: "open", dueDate: null }] });
    expect(decisionsNeeded(snapshot({ gates: [decided] }), TODAY, { ...DEFAULT_SETTINGS, gateLookaheadDays: 0 }).map((item) => item.title)).toEqual(["Undated"]);
  });

  it("puts the most overdue first", () => {
    const items = decisionsNeeded(snapshot({ gates: [gate({ id: "soon", name: "Soon", forecastDate: "2026-11-10" }), gate({ id: "late", name: "Late", forecastDate: "2026-10-01" })] }), TODAY, DEFAULT_SETTINGS);
    expect(items.map((item) => item.title)).toEqual(["Late", "Soon"]);
  });

  it("is empty with nothing to decide", () => {
    expect(decisionsNeeded(snapshot(), TODAY, DEFAULT_SETTINGS)).toEqual([]);
  });
});

describe("computeKpis", () => {
  it("is all zeros, with no utilisation figure, on an empty portfolio", () => {
    const empty = snapshot({ workItems: [] });
    expect(computeKpis(empty, TODAY, DEFAULT_SETTINGS)).toEqual({
      activeObjectives: 0,
      activeProjects: 0,
      milestonesDueSoon: 0,
      gatesAwaitingDecision: 0,
      overdueMilestones: 0,
      teamUtilisationPercent: null,
    });
  });

  it("counts a blocked project as active, but not an on-hold one", () => {
    const items = [project({ id: "a", status: "blocked" }), project({ id: "b", status: "on_hold" }), project({ id: "c", status: "active" })];
    expect(computeKpis(snapshot({ workItems: items }), TODAY, DEFAULT_SETTINGS).activeProjects).toBe(2);
  });

  it("counts the same gates as the filtered list its card opens", () => {
    const data = snapshot({ gates: [gate({ id: "a" }), gate({ id: "b", forecastDate: "2027-06-01" })] });
    expect(computeKpis(data, TODAY, DEFAULT_SETTINGS).gatesAwaitingDecision).toBe(gatesAwaitingDecision(data, TODAY, DEFAULT_SETTINGS).length);
  });
});

describe("buildPortfolioRows", () => {
  it("leaves out finished work", () => {
    const items = [project({ id: "a" }), project({ id: "b", status: "completed" }), project({ id: "c", status: "cancelled" }), project({ id: "d", status: "on_hold" })];
    expect(buildPortfolioRows(snapshot({ workItems: items }), TODAY, DEFAULT_SETTINGS).projects.map((row) => row.id)).toEqual(["a", "d"]);
  });

  it("orders by priority, then importance, then name", () => {
    const items = [
      project({ id: "low", name: "A", priority: "low" }),
      project({ id: "second", name: "Z", priority: "high", strategicImportance: "medium" }),
      project({ id: "first-b", name: "B", priority: "high" }),
      project({ id: "first-a", name: "A", priority: "high" }),
    ];
    expect(buildPortfolioRows(snapshot({ workItems: items }), TODAY, DEFAULT_SETTINGS).projects.map((row) => row.id)).toEqual(["first-a", "first-b", "second", "low"]);
  });

  it("shows the next event of that item only", () => {
    const data = snapshot({
      workItems: [project({ id: "a" }), project({ id: "b" })],
      milestones: [milestone({ id: "m1", workItemId: "b", forecastDate: "2026-11-05" })],
    });
    const rows = buildPortfolioRows(data, TODAY, DEFAULT_SETTINGS).projects;
    expect(rows.find((row) => row.id === "a")?.nextEvent).toBeNull();
    expect(rows.find((row) => row.id === "b")?.nextEvent?.id).toBe("m1");
  });

  describe("an objective's next event", () => {
    const linked = { projectId: "p", objectiveId: "o" };
    const nextOfObjective = (overrides: Partial<PortfolioSnapshot>) =>
      buildPortfolioRows(snapshot({ workItems: [objective(), project()], ...overrides }), TODAY, DEFAULT_SETTINGS).objectives[0];

    it("falls back to a linked project, and says which", () => {
      const row = nextOfObjective({ projectObjectiveLinks: [linked], milestones: [milestone({ id: "via" })] });
      expect(row?.nextEvent?.id).toBe("via");
      expect(row?.nextEventVia).toBe("Project");
    });

    it("prefers its own event, even when a linked project's is earlier", () => {
      const row = nextOfObjective({
        projectObjectiveLinks: [linked],
        milestones: [milestone({ id: "own", workItemId: "o", forecastDate: "2026-12-01" }), milestone({ id: "theirs", forecastDate: "2026-11-05" })],
      });
      expect(row?.nextEvent?.id).toBe("own");
      expect(row?.nextEventVia).toBeNull();
    });

    it("ignores unlinked projects", () => {
      expect(nextOfObjective({ milestones: [milestone({ id: "theirs" })] })?.nextEvent).toBeNull();
    });

    it("ignores finished linked projects", () => {
      const row = nextOfObjective({ workItems: [objective(), project({ status: "completed" })], projectObjectiveLinks: [linked], milestones: [milestone({ id: "theirs" })] });
      expect(row?.nextEvent).toBeNull();
    });

    it("doesn't apply to projects", () => {
      const data = snapshot({ workItems: [objective(), project()], projectObjectiveLinks: [linked], milestones: [milestone({ id: "own", workItemId: "o" })] });
      expect(buildPortfolioRows(data, TODAY, DEFAULT_SETTINGS).projects[0]?.nextEvent).toBeNull();
    });
  });

  it("marks stale work against the Settings threshold", () => {
    const old = project({ lastUpdatedAt: "2026-09-01T09:00:00.000Z" });
    expect(buildPortfolioRows(snapshot({ workItems: [old] }), TODAY, DEFAULT_SETTINGS).projects[0]?.isStale).toBe(true);
    expect(buildPortfolioRows(snapshot({ workItems: [old] }), TODAY, { ...DEFAULT_SETTINGS, staleAfterDays: 365 }).projects[0]?.isStale).toBe(false);
  });

  it("names an active owner, says when one has been archived, and says when there's none", () => {
    const owner = (ownerId: string | null) =>
      buildPortfolioRows(snapshot({ workItems: [project({ ownerId })], people: [{ id: "a", name: "Ann", role: "", capacityMfte: 1000 }], archivedPeopleNames: { b: "Bo" } }), TODAY, DEFAULT_SETTINGS).projects[0]?.ownerName;
    expect(owner("a")).toBe("Ann");
    expect(owner("b")).toBe("Bo (archived)");
    expect(owner(null)).toBeNull();
    expect(owner("unknown")).toBeNull();
  });

  it("copes with no owner, no signal and no dates", () => {
    const [row] = buildPortfolioRows(snapshot(), TODAY, DEFAULT_SETTINGS).projects;
    expect(row).toMatchObject({ ownerName: null, targetDate: null, nextEvent: null });
    expect(row?.progress).toMatchObject({ kind: "project", health: null, healthAgeDays: null, schedule: { basis: "not_set" } });
  });
});

describe("latestSignal", () => {
  const signal = (signalOn: string, createdAt: string, note: string) => ({ workItemId: "p", rating: "on_track" as const, note, signalOn, createdAt });

  it("uses the signal date, then when it was recorded", () => {
    const signals = [signal("2026-10-01", "2026-10-09T09:00:00.000Z", "backdated"), signal("2026-10-05", "2026-10-05T09:00:00.000Z", "newest")];
    expect(latestSignal(signals, "p")?.note).toBe("newest");
    const sameDay = [signal("2026-10-05", "2026-10-05T12:00:00.000Z", "later"), signal("2026-10-05", "2026-10-05T09:00:00.000Z", "earlier")];
    expect(latestSignal(sameDay, "p")?.note).toBe("later");
  });

  it("is null with none", () => {
    expect(latestSignal([], "p")).toBeNull();
  });
});

describe("isCurrentWork", () => {
  it.each(["achieved", "abandoned", "completed", "cancelled"] as const)("treats %s as finished", (status) => {
    expect(isCurrentWork({ status })).toBe(false);
  });

  it.each(["proposed", "active", "on_hold", "planned", "blocked"] as const)("treats %s as current", (status) => {
    expect(isCurrentWork({ status })).toBe(true);
  });
});
