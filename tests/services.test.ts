import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { changeEvent, gate, gateCriterion, gateDecision, milestone, objectiveVersion, rebaseline, workItem } from "@/server/db/schema";
import { DomainError } from "@/server/services/context";
import { addGateCriterion, createGate, lockGateCriteria, moveGate, recordGateDecision } from "@/server/services/gates";
import { commitMilestoneBaseline, createMilestone, moveMilestoneForecast, rebaselineMilestone } from "@/server/services/milestones";
import { addEvidence } from "@/server/services/register";
import { archiveWorkItem, createObjective, createProject, reviseObjective } from "@/server/services/work-items";
import { seedDatabase } from "@/server/seed/seed";
import { createTestDatabase } from "./helpers";

function setup() {
  const test = createTestDatabase();
  const projectId = createProject(test.ctx, { name: "P", ownerId: null, priority: "high", strategicImportance: "high" });
  return { ...test, projectId };
}

describe("milestones", () => {
  it("moves the forecast without touching the baseline", () => {
    const { ctx, db, projectId } = setup();
    const id = createMilestone(ctx, { workItemId: projectId, name: "M", baselineDate: "2026-03-01" });
    moveMilestoneForecast(ctx, id, "2026-04-15", "Slipped");
    const row = db.select().from(milestone).where(eq(milestone.id, id)).get();
    expect(row?.baselineDate).toBe("2026-03-01");
    expect(row?.forecastDate).toBe("2026-04-15");
  });

  it("re-baselines with a logged reason", () => {
    const { ctx, db, projectId } = setup();
    const id = createMilestone(ctx, { workItemId: projectId, name: "M", baselineDate: "2026-03-01" });
    rebaselineMilestone(ctx, id, "2026-05-01", "Scope added");
    expect(db.select().from(milestone).where(eq(milestone.id, id)).get()?.baselineDate).toBe("2026-05-01");
    const log = db.select().from(rebaseline).where(eq(rebaseline.milestoneId, id)).all();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ oldDate: "2026-03-01", newDate: "2026-05-01", reason: "Scope added" });
  });

  it("refuses a re-baseline with no reason, no baseline or no change", () => {
    const { ctx, projectId } = setup();
    const committed = createMilestone(ctx, { workItemId: projectId, name: "A", baselineDate: "2026-03-01" });
    const tentative = createMilestone(ctx, { workItemId: projectId, name: "B" });
    expect(() => rebaselineMilestone(ctx, committed, "2026-04-01", "  ")).toThrow(DomainError);
    expect(() => rebaselineMilestone(ctx, committed, "2026-03-01", "Why")).toThrow(DomainError);
    expect(() => rebaselineMilestone(ctx, tentative, "2026-04-01", "Why")).toThrow(DomainError);
  });

  it("commits a tentative milestone once only", () => {
    const { ctx, db, projectId } = setup();
    const id = createMilestone(ctx, { workItemId: projectId, name: "M", forecastDate: "2026-06-01" });
    commitMilestoneBaseline(ctx, id, "2026-06-15");
    const row = db.select().from(milestone).where(eq(milestone.id, id)).get();
    expect(row).toMatchObject({ baselineDate: "2026-06-15", forecastDate: "2026-06-01" });
    expect(() => commitMilestoneBaseline(ctx, id, "2026-07-01")).toThrow(DomainError);
  });

  it("rolls the whole change back if the logged event fails", () => {
    const { ctx, db, projectId } = setup();
    const id = createMilestone(ctx, { workItemId: projectId, name: "M", baselineDate: "2026-03-01" });
    const failingIds = {
      ...ctx,
      newId: (() => {
        let calls = 0;
        return () => {
          calls += 1;
          if (calls === 2) throw new Error("boom");
          return ctx.newId();
        };
      })(),
    };
    expect(() => rebaselineMilestone(failingIds, id, "2026-05-01", "Scope")).toThrow("boom");
    expect(db.select().from(milestone).where(eq(milestone.id, id)).get()?.baselineDate).toBe("2026-03-01");
    expect(db.select().from(rebaseline).all()).toHaveLength(0);
  });
});

describe("objectives", () => {
  const substance = { description: "D", rationale: "R", targetOutcome: "T", criteria: [{ metric: "Yield", unit: "%", baselineValue: 10, targetValue: 40 }] };
  const fields = { name: "O", ownerId: null, priority: "high" as const, strategicImportance: "high" as const };

  it("can exist with no project", () => {
    const { ctx, db } = createTestDatabase();
    const created = createObjective(ctx, { ...fields, ...substance });
    expect(db.select().from(workItem).where(eq(workItem.id, created.id)).get()?.kind).toBe("objective");
  });

  it("revising adds a version and keeps the old one", () => {
    const { ctx, db } = createTestDatabase();
    const created = createObjective(ctx, { ...fields, ...substance });
    const next = reviseObjective(ctx, created.id, { ...substance, targetOutcome: "T2" }, "Evidence changed");
    expect(next.versionNo).toBe(2);
    const versions = db.select().from(objectiveVersion).where(eq(objectiveVersion.objectiveId, created.id)).all();
    expect(versions.map((version) => version.targetOutcome)).toEqual(["T", "T2"]);
  });

  it("keeps the version a gate was created against, so moved goalposts show", () => {
    const { ctx, db } = createTestDatabase();
    const created = createObjective(ctx, { ...fields, ...substance });
    const gateId = createGate(ctx, { workItemId: created.id, name: "G" });
    reviseObjective(ctx, created.id, { ...substance, targetOutcome: "T2" }, null);
    expect(db.select().from(gate).where(eq(gate.id, gateId)).get()?.objectiveVersionId).toBe(created.versionId);
  });
});

describe("gates", () => {
  it("locks criteria when the first evidence is linked", () => {
    const { ctx, db, projectId } = setup();
    const id = createGate(ctx, { workItemId: projectId, name: "G", criteria: ["C"] });
    addEvidence(ctx, { kind: "summary", title: "E", recordedOn: "2026-01-01", targets: [{ gateId: id }] });
    expect(db.select().from(gate).where(eq(gate.id, id)).get()?.criteriaLockedAt).not.toBeNull();
  });

  it("marks a post-lock change as post-hoc and demands a reason", () => {
    const { ctx, db, projectId } = setup();
    const id = createGate(ctx, { workItemId: projectId, name: "G", criteria: ["C"] });
    lockGateCriteria(ctx, id, "Explicit");
    expect(() => addGateCriterion(ctx, { gateId: id, description: "New" })).toThrow(DomainError);
    const criterion = addGateCriterion(ctx, { gateId: id, description: "New", postHocReason: "Assay changed" });
    expect(db.select().from(gateCriterion).where(eq(gateCriterion.id, criterion)).get()).toMatchObject({ isPostHoc: 1, postHocReason: "Assay changed" });
  });

  it("doesn't mark a pre-lock criterion as post-hoc", () => {
    const { ctx, db, projectId } = setup();
    const id = createGate(ctx, { workItemId: projectId, name: "G" });
    const criterion = addGateCriterion(ctx, { gateId: id, description: "C" });
    expect(db.select().from(gateCriterion).where(eq(gateCriterion.id, criterion)).get()?.isPostHoc).toBe(0);
  });

  it("allows DEFER then GO at the same gate", () => {
    const { ctx, db, projectId } = setup();
    const id = createGate(ctx, { workItemId: projectId, name: "G" });
    recordGateDecision(ctx, { gateId: id, outcome: "defer", rationale: "More data", decidedById: null, decidedOn: "2026-01-01" });
    recordGateDecision(ctx, { gateId: id, outcome: "go", rationale: "Data in", decidedById: null, decidedOn: "2026-02-01" });
    const outcomes = db.select().from(gateDecision).where(eq(gateDecision.gateId, id)).all().map((row) => row.outcome);
    expect(outcomes).toEqual(["defer", "go"]);
  });

  it("ties conditions to CONDITIONAL GO, in both directions", () => {
    const { ctx, projectId } = setup();
    const id = createGate(ctx, { workItemId: projectId, name: "G" });
    const base = { gateId: id, rationale: "R", decidedById: null, decidedOn: "2026-01-01" };
    expect(() => recordGateDecision(ctx, { ...base, outcome: "conditional_go" })).toThrow(DomainError);
    expect(() => recordGateDecision(ctx, { ...base, outcome: "go", conditions: [{ description: "C" }] })).toThrow(DomainError);
  });

  it("corrects a decision by superseding it, leaving the original in place", () => {
    const { ctx, db, projectId } = setup();
    const id = createGate(ctx, { workItemId: projectId, name: "G" });
    const first = recordGateDecision(ctx, { gateId: id, outcome: "go", rationale: "Typo", decidedById: null, decidedOn: "2026-01-01" });
    recordGateDecision(ctx, { gateId: id, outcome: "go", rationale: "Fixed", decidedById: null, decidedOn: "2026-01-01", correction: { supersedesId: first.id, reason: "Typo" } });
    const rows = db.select().from(gateDecision).where(eq(gateDecision.gateId, id)).all();
    expect(rows.map((row) => row.rationale)).toEqual(["Typo", "Fixed"]);
    expect(rows[1]?.supersedesId).toBe(first.id);
  });

  it("keeps a gate and its decisions when moved to another item, or when its parent is archived", () => {
    const { ctx, db, projectId } = setup();
    const other = createProject(ctx, { name: "Q", ownerId: null, priority: "low", strategicImportance: "low" });
    const id = createGate(ctx, { workItemId: projectId, name: "G" });
    recordGateDecision(ctx, { gateId: id, outcome: "go", rationale: "R", decidedById: null, decidedOn: "2026-01-01" });
    moveGate(ctx, id, other, "Restructure");
    archiveWorkItem(ctx, projectId, "Stopped");
    archiveWorkItem(ctx, other, "Stopped");
    expect(db.select().from(gate).where(eq(gate.id, id)).get()?.workItemId).toBe(other);
    expect(db.select().from(gateDecision).where(eq(gateDecision.gateId, id)).all()).toHaveLength(1);
  });
});

describe("evidence", () => {
  it("must support something", () => {
    const { ctx } = createTestDatabase();
    expect(() => addEvidence(ctx, { kind: "summary", title: "E", recordedOn: "2026-01-01", targets: [] })).toThrow(DomainError);
  });
});

describe("change log wording", () => {
  it("reads as prose: no stored codes, no internal units, no raw dates", () => {
    const { sqlite, db } = createTestDatabase();
    seedDatabase(db, "2026-11-02");
    const summaries = (sqlite.prepare(`SELECT summary FROM change_event`).all() as { summary: string }[]).map((row) => row.summary);
    expect(summaries.length).toBeGreaterThan(100);
    expect(summaries.filter((summary) => /mFTE|on_track|at_risk|off_track|not_started|in_progress|on_hold|conditional_go|no_go|\d{4}-\d{2}-\d{2}/.test(summary))).toEqual([]);
  });
});

describe("change log", () => {
  it("records each change with its work item", () => {
    const { ctx, db, projectId } = setup();
    const id = createMilestone(ctx, { workItemId: projectId, name: "M", baselineDate: "2026-03-01" });
    moveMilestoneForecast(ctx, id, "2026-04-01", "Slipped");
    const events = db.select().from(changeEvent).where(eq(changeEvent.entityId, id)).all();
    expect(events.map((event) => event.action)).toEqual(["created", "forecast_moved"]);
    expect(events.every((event) => event.workItemId === projectId)).toBe(true);
    expect(events[1]?.summary).toContain("Slipped");
  });
});
