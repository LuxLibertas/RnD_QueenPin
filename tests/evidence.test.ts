import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { changeEvent, evidenceLink, gate } from "@/server/db/schema";
import { listEvidence, listEvidenceTargets } from "@/server/queries/evidence";
import { getPortfolioSnapshot } from "@/server/queries/portfolio";
import { seedDatabase } from "@/server/seed/seed";
import { DomainError } from "@/server/services/context";
import { createGate } from "@/server/services/gates";
import { addEvidence, archiveEvidence, linkEvidence, unarchiveEvidence, updateEvidence } from "@/server/services/register";
import { archiveWorkItem, createHypothesis, createObjective, createProject } from "@/server/services/work-items";
import { createTestDatabase } from "./helpers";

const TODAY = "2026-11-16";

function fixture() {
  const test = createTestDatabase();
  const kit = createProject(test.ctx, { name: "Kit", ownerId: null, priority: "low", strategicImportance: "low" });
  const other = createProject(test.ctx, { name: "Other", ownerId: null, priority: "low", strategicImportance: "low" });
  const evidenceId = addEvidence(test.ctx, { kind: "summary", title: "Run 1", recordedOn: TODAY, targets: [{ workItemId: kit }] });
  const record = () => listEvidence(test.db).find((row) => row.id === evidenceId);
  return { ...test, kit, other, evidenceId, record };
}

describe("correcting evidence", () => {
  it("changes the record and logs it against the work, without making that work look updated", () => {
    const { ctx, db, kit, evidenceId, record } = fixture();
    const significant = () => db.select().from(changeEvent).where(eq(changeEvent.workItemId, kit)).all().filter((row) => row.isSignificant === 1).length;
    const before = significant();
    updateEvidence(ctx, evidenceId, { kind: "file", title: "Run 1, corrected", uri: "S:\\run1.xlsx", summary: "Held up", recordedOn: "2026-11-01" });
    expect(record()).toMatchObject({ kind: "file", title: "Run 1, corrected", uri: "S:\\run1.xlsx", summary: "Held up", recordedOn: "2026-11-01" });
    expect(significant()).toBe(before);
    expect(db.select({ summary: changeEvent.summary }).from(changeEvent).all().map((row) => row.summary)).toContain("Corrected evidence: Run 1, corrected");
  });

  it("refuses an archived record", () => {
    const { ctx, evidenceId } = fixture();
    archiveEvidence(ctx, evidenceId, "Wrong run");
    expect(() => updateEvidence(ctx, evidenceId, { kind: "summary", title: "x", uri: null, summary: "", recordedOn: TODAY })).toThrow(/archived/);
  });
});

describe("archiving evidence", () => {
  it("hides nothing from the repository, keeps its links, and logs on all the work it supports", () => {
    const { ctx, db, kit, other, evidenceId, record } = fixture();
    linkEvidence(ctx, evidenceId, { workItemId: other });
    archiveEvidence(ctx, evidenceId, "Wrong run");
    expect(record()).toMatchObject({ isArchived: true });
    expect(record()?.supports).toHaveLength(2);
    for (const workItemId of [kit, other]) {
      const summaries = db.select({ summary: changeEvent.summary }).from(changeEvent).where(eq(changeEvent.workItemId, workItemId)).all().map((row) => row.summary);
      expect(summaries).toContain('Archived evidence "Run 1": Wrong run');
    }
  });

  it("stops counting towards an approach, and counts again when brought back", () => {
    const { ctx, db } = fixture();
    const objective = createObjective(ctx, { name: "Goal", ownerId: null, priority: "low", strategicImportance: "low", description: "", rationale: "", targetOutcome: "", criteria: [] });
    const hypothesisId = createHypothesis(ctx, { objectiveId: objective.id, statement: "An idea" });
    const id = addEvidence(ctx, { kind: "summary", title: "For the idea", recordedOn: TODAY, targets: [{ hypothesisId }] });
    const dates = () => getPortfolioSnapshot(db).approaches.find((row) => row.id === hypothesisId)?.evidenceDates;
    expect(dates()).toEqual([TODAY]);
    archiveEvidence(ctx, id, "Wrong");
    expect(dates()).toEqual([]);
    unarchiveEvidence(ctx, id);
    expect(dates()).toEqual([TODAY]);
  });

  it("does nothing when already in that state", () => {
    const { ctx, db, evidenceId } = fixture();
    unarchiveEvidence(ctx, evidenceId);
    archiveEvidence(ctx, evidenceId, "Once");
    const before = db.select().from(changeEvent).all().length;
    archiveEvidence(ctx, evidenceId, "Twice");
    expect(db.select().from(changeEvent).all()).toHaveLength(before);
  });
});

describe("linking evidence", () => {
  it("adds a link and logs it on the new work", () => {
    const { ctx, db, other, evidenceId, record } = fixture();
    linkEvidence(ctx, evidenceId, { workItemId: other });
    expect(record()?.supports.map((support) => support.name).sort()).toEqual(["Kit", "Other"]);
    expect(db.select().from(changeEvent).where(eq(changeEvent.workItemId, other)).all().map((row) => row.summary)).toContain("Linked evidence: Run 1");
  });

  it("locks a gate's criteria, as adding evidence does", () => {
    const { ctx, db, kit, evidenceId } = fixture();
    const gateId = createGate(ctx, { workItemId: kit, name: "Review", decisionOwnerId: null, criteria: ["Works"] });
    linkEvidence(ctx, evidenceId, { gateId });
    expect(db.select({ lockedAt: gate.criteriaLockedAt }).from(gate).where(eq(gate.id, gateId)).get()?.lockedAt).not.toBeNull();
  });

  it("refuses a repeat link, with a message rather than a database error", () => {
    const { ctx, kit, evidenceId } = fixture();
    expect(() => linkEvidence(ctx, evidenceId, { workItemId: kit })).toThrow(DomainError);
  });

  it("refuses archived evidence, and a target that doesn't exist", () => {
    const { ctx, other, evidenceId } = fixture();
    expect(() => linkEvidence(ctx, evidenceId, { gateId: "missing" })).toThrow(DomainError);
    archiveEvidence(ctx, evidenceId, "Wrong");
    expect(() => linkEvidence(ctx, evidenceId, { workItemId: other })).toThrow(/archived/);
  });

  it("gives no service that removes a link", async () => {
    const register = await import("@/server/services/register");
    expect(Object.keys(register).filter((name) => /unlink/i.test(name))).toEqual([]);
  });
});

describe("listEvidence", () => {
  it("names what each record supports, and where an approach lives", () => {
    const { ctx, db } = fixture();
    const objective = createObjective(ctx, { name: "Goal", ownerId: null, priority: "low", strategicImportance: "low", description: "", rationale: "", targetOutcome: "", criteria: [] });
    const hypothesisId = createHypothesis(ctx, { objectiveId: objective.id, statement: "An idea" });
    const id = addEvidence(ctx, { kind: "summary", title: "For the idea", recordedOn: TODAY, targets: [{ hypothesisId }] });
    expect(listEvidence(db).find((row) => row.id === id)?.supports).toEqual([{ type: "hypothesis", id: hypothesisId, name: "An idea", objectiveId: objective.id }]);
  });

  it("is empty for an empty database", () => {
    const { db } = createTestDatabase();
    expect(listEvidence(db)).toEqual([]);
    expect(listEvidenceTargets(db)).toEqual([]);
  });

  it("keeps a link's record after its work is archived, and stops offering that work as a target", () => {
    const { ctx, db, kit, evidenceId, record } = fixture();
    archiveWorkItem(ctx, kit, "Stopped");
    expect(record()?.supports).toHaveLength(1);
    expect(listEvidenceTargets(db).some((target) => target.value === `workItemId:${kit}`)).toBe(false);
    expect(db.select().from(evidenceLink).where(eq(evidenceLink.evidenceId, evidenceId)).all()).toHaveLength(1);
  });
});

describe("the seed", () => {
  it("has evidence with a file reference, and something archived", () => {
    const { db } = createTestDatabase();
    seedDatabase(db, TODAY);
    const rows = listEvidence(db);
    expect(rows.some((row) => row.uri?.startsWith("file:"))).toBe(true);
    expect(rows.some((row) => row.isArchived)).toBe(true);
  });
});
