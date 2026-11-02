// The dashboard's answers on the seed, end to end through the real query. The KPI values are the
// ones the Phase 1 plan committed to.
import { describe, expect, it } from "vitest";
import { decisionsNeeded } from "@/domain/decisions-needed";
import { computeKpis, gatesAwaitingDecision, milestonesDueSoon, overdueMilestones } from "@/domain/kpis";
import { buildPortfolioRows, personLoads } from "@/domain/portfolio";
import { DEFAULT_SETTINGS } from "@/domain/settings";
import { getPortfolioSnapshot } from "@/server/queries/portfolio";
import { seedDatabase } from "@/server/seed/seed";
import { logChange } from "@/server/services/context";
import { createAllocation, createScenario } from "@/server/services/resources";
import { archiveWorkItem, createProject } from "@/server/services/work-items";
import { createTestDatabase } from "./helpers";

const ANCHOR = "2026-11-02";

function seeded() {
  const test = createTestDatabase();
  const summary = seedDatabase(test.db, ANCHOR);
  return { ...test, summary, snapshot: getPortfolioSnapshot(test.db) };
}

describe("KPIs on the seed", () => {
  it("matches the values in the plan", () => {
    const { snapshot } = seeded();
    expect(computeKpis(snapshot, ANCHOR, DEFAULT_SETTINGS)).toMatchObject({
      activeObjectives: 3,
      activeProjects: 4,
      milestonesDueSoon: 5,
      gatesAwaitingDecision: 4,
      overdueMilestones: 2,
    });
  });

  it("puts team utilisation over 100%, because leave cuts capacity while allocations continue", () => {
    const { snapshot } = seeded();
    expect(computeKpis(snapshot, ANCHOR, DEFAULT_SETTINGS).teamUtilisationPercent).toBeGreaterThan(100);
  });

  it("lists the same items its cards count", () => {
    const { snapshot } = seeded();
    expect(milestonesDueSoon(snapshot, ANCHOR, DEFAULT_SETTINGS).map((row) => row.name).sort()).toEqual([
      "10x runs complete",
      "12-week stability read-out",
      "Analytical package ready",
      "Expression data on shortlist",
      "First validated batch",
    ]);
    expect(overdueMilestones(snapshot, ANCHOR).map((row) => row.name).sort()).toEqual(["Cost model complete", "Draft kit protocol"]);
    expect(gatesAwaitingDecision(snapshot, ANCHOR, DEFAULT_SETTINGS).map((row) => row.name).sort()).toEqual([
      "Formulation go/no-go",
      "Kit release review",
      "Lead candidate selection",
      "Scale-up readiness",
    ]);
  });
});

describe("Q1: are we working on the right objectives?", () => {
  it("shows every objective, the one with no project included, ordered by priority", () => {
    const { snapshot } = seeded();
    const { objectives } = buildPortfolioRows(snapshot, ANCHOR, DEFAULT_SETTINGS);
    expect(objectives.map((row) => row.name)).toEqual([
      "Deliver a clinical-grade mRNA candidate",
      "Improve yield in difficult DNA constructs",
      "Predict mRNA stability from sequence",
    ]);
  });

  it("shows the DNA objective's moved target and its furthest criterion, with no overall percentage", () => {
    const { snapshot } = seeded();
    const row = buildPortfolioRows(snapshot, ANCHOR, DEFAULT_SETTINGS).objectives.find((item) => item.name.startsWith("Improve yield"));
    if (row?.progress.kind !== "objective") throw new Error("Expected an objective row");
    expect(row.progress.progress.anyTargetMoved).toBe(true);
    expect(row.progress.progress.furthestFromTarget?.metric).toBe("Full-length yield on GC-rich panel");
    expect(row.progress.progress.furthestFromTarget?.currentValue).toBe(41.5);
    expect(row.progress.progress.furthestFromTarget?.targetValue).toBe(60);
    expect(row.progress.progress.unmeasuredCount).toBe(1);
    expect(row.progress.confidence?.rating).toBe("medium");
  });

  it("uses confidence where the criterion isn't quantitative", () => {
    const { snapshot } = seeded();
    const row = buildPortfolioRows(snapshot, ANCHOR, DEFAULT_SETTINGS).objectives.find((item) => item.name.startsWith("Predict"));
    if (row?.progress.kind !== "objective") throw new Error("Expected an objective row");
    expect(row.progress.progress.furthestFromTarget).toBeNull();
    expect(row.progress.confidence).toMatchObject({ rating: "low", signalOn: "2026-09-13" });
    expect(row.progress.confidenceAgeDays).toBe(50);
    expect(row.isStale).toBe(true);
  });
});

describe("Q2: which projects are progressing, delayed or blocked?", () => {
  function projectRow(name: string) {
    const { snapshot } = seeded();
    const row = buildPortfolioRows(snapshot, ANCHOR, DEFAULT_SETTINGS).projects.find((item) => item.name === name);
    if (row?.progress.kind !== "project") throw new Error(`Expected a project row for ${name}`);
    return { row, progress: row.progress };
  }

  it("reads the mRNA project as on track and on schedule", () => {
    const { row, progress } = projectRow("mRNA lead molecule");
    expect(row.status).toBe("active");
    expect(progress.health?.rating).toBe("on_track");
    expect(progress.schedule).toMatchObject({ basis: "critical_milestones", slipDays: 0 });
  });

  it("reads the LNP project as at risk, with its real slip", () => {
    const { progress } = projectRow("LNP formulation optimisation");
    expect(progress.health?.rating).toBe("at_risk");
    expect(progress.schedule).toMatchObject({ basis: "critical_milestones", slipDays: 21 });
  });

  it("reads the kit project as blocked and off track", () => {
    const { row, progress } = projectRow("GC-rich assembly kit");
    expect(row.status).toBe("blocked");
    expect(progress.health?.rating).toBe("off_track");
    expect(progress.schedule).toMatchObject({ slipDays: 30 });
  });

  it("flags the kit project as under-resourced, and the others not", () => {
    expect(projectRow("GC-rich assembly kit").row.resources).toMatchObject({ allocatedMfte: 500, requiredMfte: 1500, isUnderResourced: true });
    expect(projectRow("mRNA lead molecule").row.resources.isUnderResourced).toBe(false);
    expect(projectRow("LNP formulation optimisation").row.resources.isUnderResourced).toBe(false);
  });
});

describe("Q3: what's next?", () => {
  it("names the next event per item, with overdue ones first", () => {
    const { snapshot } = seeded();
    const { projects, objectives } = buildPortfolioRows(snapshot, ANCHOR, DEFAULT_SETTINGS);
    const next = (name: string) => [...projects, ...objectives].find((row) => row.name === name)?.nextEvent;
    expect(next("GC-rich assembly kit")).toMatchObject({ name: "Draft kit protocol", isOverdue: true });
    expect(next("LNP formulation optimisation")).toMatchObject({ kind: "gate", name: "Formulation go/no-go", isOverdue: true });
    expect(next("Improve yield in difficult DNA constructs")).toMatchObject({ kind: "milestone", name: "10x runs complete", isOverdue: false });
  });
});

describe("Q7: what decisions do I need to make?", () => {
  it("leads with the overdue gate, and explains that its evidence is late", () => {
    const { snapshot } = seeded();
    const [first] = decisionsNeeded(snapshot, ANCHOR, DEFAULT_SETTINGS);
    expect(first).toMatchObject({ kind: "gate", title: "Formulation go/no-go", isOverdue: true });
    expect(first?.why).toContain("overdue by 5 days");
    expect(first?.why).toContain("12-week stability read-out");
  });

  it("lists the upcoming gates and the open condition, soonest first, but nothing beyond the look-ahead", () => {
    const { snapshot } = seeded();
    const titles = decisionsNeeded(snapshot, ANCHOR, DEFAULT_SETTINGS).map((item) => item.title);
    expect(titles).toEqual([
      "Formulation go/no-go",
      "Scale-up readiness",
      "Kit release review",
      "Lead candidate selection",
      "Qualify a second cellulose supplier",
    ]);
  });

  it("explains the open condition, and leaves out the one already met", () => {
    const { snapshot } = seeded();
    const items = decisionsNeeded(snapshot, ANCHOR, DEFAULT_SETTINGS);
    expect(items.find((item) => item.kind === "condition")).toMatchObject({ gateName: "Process lock review", isOverdue: false });
    expect(items.some((item) => item.title.startsWith("Document the clean-up"))).toBe(false);
  });
});

describe("the snapshot", () => {
  it("counts people against their allocations, with someone over capacity", () => {
    const { snapshot, summary } = seeded();
    const load = personLoads(snapshot, ANCHOR, DEFAULT_SETTINGS).get(summary.people.chiara as string);
    expect(load?.allocatedMfte).toBe(1300);
    expect(load?.utilisationPercent).toBeCloseTo(130);
  });

  it("reduces someone's capacity for their leave", () => {
    const { snapshot, summary } = seeded();
    const daniel = personLoads(snapshot, ANCHOR, DEFAULT_SETTINGS).get(summary.people.daniel as string);
    expect(daniel?.effectiveCapacityMfte).toBeLessThan(1000);
    expect(daniel?.utilisationPercent).toBeGreaterThan(90);
  });

  it("takes only the current version's criteria", () => {
    const { snapshot, summary } = seeded();
    const criteria = snapshot.criteria[summary.objectives.dna as string] ?? [];
    expect(criteria.map((row) => row.metric)).toEqual(["Full-length yield on GC-rich panel", "Sequence fidelity", "Reagent cost per reaction"]);
    expect(criteria[0]?.targetHistory).toEqual([40, 60, 60]);
    expect(criteria[0]?.targetValue).toBe(60);
  });

  it("leaves out what-if allocations", () => {
    const { db, ctx, snapshot, summary } = seeded();
    const scenarioId = createScenario(ctx, { name: "S" });
    createAllocation(ctx, { personId: summary.people.elena as string, workItemId: summary.projects.kit as string, scenarioId, startDate: ANCHOR, endDate: null, mfte: 900 });
    expect(getPortfolioSnapshot(db).allocations).toEqual(snapshot.allocations);
  });

  it("drops an archived item, its milestones, its gates and allocations to it", () => {
    const { db, ctx, summary } = seeded();
    const before = getPortfolioSnapshot(db);
    archiveWorkItem(ctx, summary.projects.kit as string, "Stopped");
    const after = getPortfolioSnapshot(db);
    expect(after.workItems).toHaveLength(before.workItems.length - 1);
    expect(after.milestones.some((row) => row.workItemId === summary.projects.kit)).toBe(false);
    expect(after.gates.some((row) => row.workItemId === summary.projects.kit)).toBe(false);
    expect(after.allocations.some((row) => row.workItemId === summary.projects.kit)).toBe(false);
  });

  it("works out last updated from significant changes only", () => {
    const { db, ctx } = seeded();
    const at = (now: string) => ({ ...ctx, now: () => now });
    const projectId = createProject(at("2030-01-01T09:00:00.000Z"), { name: "New", ownerId: null, priority: "low", strategicImportance: "low" });
    const lastUpdated = () => getPortfolioSnapshot(db).workItems.find((row) => row.id === projectId)?.lastUpdatedAt;
    expect(lastUpdated()).toBe("2030-01-01T09:00:00.000Z");

    logChange(at("2030-02-01T09:00:00.000Z"), { entityType: "project", entityId: projectId, workItemId: projectId, action: "renamed", summary: "Typo", isSignificant: false });
    expect(lastUpdated()).toBe("2030-01-01T09:00:00.000Z");

    logChange(at("2030-03-01T09:00:00.000Z"), { entityType: "project", entityId: projectId, workItemId: projectId, action: "status_changed", summary: "Held" });
    expect(lastUpdated()).toBe("2030-03-01T09:00:00.000Z");
  });

  it("is empty, without failing, on an empty database", () => {
    const { db } = createTestDatabase();
    const snapshot = getPortfolioSnapshot(db);
    expect(snapshot.workItems).toEqual([]);
    expect(buildPortfolioRows(snapshot, ANCHOR, DEFAULT_SETTINGS)).toEqual({ objectives: [], projects: [] });
    expect(decisionsNeeded(snapshot, ANCHOR, DEFAULT_SETTINGS)).toEqual([]);
  });
});
