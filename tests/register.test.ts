import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { changeEvent, risk } from "@/server/db/schema";
import { getActivity, getDecisionLog, getRiskRegister } from "@/server/queries/register";
import { seedDatabase } from "@/server/seed/seed";
import { DomainError } from "@/server/services/context";
import { archiveGate, createGate, recordGateDecision } from "@/server/services/gates";
import { archiveRisk, closeRisk, createRisk, recordDecision, unarchiveRisk, updateRisk } from "@/server/services/register";
import { archiveWorkItem, createProject } from "@/server/services/work-items";
import { createTestDatabase } from "./helpers";

const BASE = { description: "Supplier may fail", probability: 2, impact: 3, ownerId: null, mitigation: "", status: "open" as const, reviewDate: null };

function setup() {
  const test = createTestDatabase();
  const workItemId = createProject(test.ctx, { name: "P", ownerId: null, priority: "high", strategicImportance: "high", baselineStartDate: "2026-01-01", baselineEndDate: "2027-01-01" });
  const riskId = createRisk(test.ctx, { workItemId, description: BASE.description, probability: 2, impact: 3 });
  const events = () => test.db.select().from(changeEvent).where(eq(changeEvent.entityId, riskId)).all();
  const row = () => test.db.select().from(risk).where(eq(risk.id, riskId)).get();
  return { ...test, workItemId, riskId, events, row };
}

describe("updateRisk", () => {
  it("logs each real change in words", () => {
    const { ctx, riskId, events } = setup();
    updateRisk(ctx, riskId, { ...BASE, probability: 4, impact: 5, status: "mitigating", reviewDate: "2026-12-14", mitigation: "Second source" });
    expect(events().at(-1)?.summary).toBe('Risk "Supplier may fail": score 6 to 20 (4 × 5), status Open to Mitigating, review 14 Dec 2026, mitigation updated');
  });

  it("treats rewording alone as insignificant, so it doesn't reset the work's age", () => {
    const { ctx, riskId, events } = setup();
    updateRisk(ctx, riskId, { ...BASE, description: "A supplier may fail" });
    expect(events().at(-1)).toMatchObject({ action: "reworded", isSignificant: 0 });
  });

  it("logs nothing when nothing changed", () => {
    const { ctx, riskId, events } = setup();
    const before = events().length;
    updateRisk(ctx, riskId, BASE);
    expect(events()).toHaveLength(before);
  });

  it("keeps the range check at the database, whatever the form sends", () => {
    const { ctx, riskId } = setup();
    expect(() => updateRisk(ctx, riskId, { ...BASE, probability: 6 })).toThrow(/CHECK/);
  });

  it("refuses to change an archived risk", () => {
    const { ctx, riskId } = setup();
    archiveRisk(ctx, riskId, "Duplicate");
    expect(() => updateRisk(ctx, riskId, { ...BASE, probability: 5 })).toThrow(DomainError);
  });
});

describe("closeRisk", () => {
  it("closes with its reason on record", () => {
    const { ctx, riskId, row, events } = setup();
    closeRisk(ctx, riskId, "Supplier qualified");
    expect(row()?.status).toBe("closed");
    expect(events().at(-1)?.summary).toBe('Closed risk "Supplier may fail": Supplier qualified');
  });

  it("refuses to close twice, and a closed risk can be reopened by editing", () => {
    const { ctx, riskId, row } = setup();
    closeRisk(ctx, riskId, "Done");
    expect(() => closeRisk(ctx, riskId, "Again")).toThrow(DomainError);
    updateRisk(ctx, riskId, { ...BASE, status: "open" });
    expect(row()?.status).toBe("open");
  });
});

describe("archiving a risk", () => {
  it("keeps it on the register's archived list, and it can come back", () => {
    const { ctx, db, riskId, row, events } = setup();
    archiveRisk(ctx, riskId, "Duplicate");
    expect(row()?.archivedAt).not.toBeNull();
    expect(getRiskRegister(db)[0]?.isArchived).toBe(true);
    unarchiveRisk(ctx, riskId);
    expect(getRiskRegister(db)[0]?.isArchived).toBe(false);
    expect(events().map((event) => event.action)).toEqual(["created", "archived", "unarchived"]);
  });

  it("is a no-op to bring back something not archived", () => {
    const { ctx, riskId, events } = setup();
    const before = events().length;
    unarchiveRisk(ctx, riskId);
    expect(events()).toHaveLength(before);
  });
});

describe("getRiskRegister", () => {
  it("leaves out risks whose work has been archived", () => {
    const { ctx, db, workItemId } = setup();
    archiveWorkItem(ctx, workItemId, "Stopped");
    expect(getRiskRegister(db)).toEqual([]);
  });

  it("names the work and the owner", () => {
    const { db } = createTestDatabase();
    seedDatabase(db, "2026-11-02");
    const row = getRiskRegister(db).find((item) => item.description.startsWith("All LC-MS"));
    expect(row).toMatchObject({ probability: 4, impact: 5, ownerName: "Michal", workItem: { name: "mRNA lead molecule" } });
  });
});

describe("getDecisionLog", () => {
  it("reads decisions and gate decisions together, newest first, with no copies", () => {
    const { ctx, db, workItemId } = setup();
    const gateId = createGate(ctx, { workItemId, name: "G" });
    recordGateDecision(ctx, { gateId, outcome: "go", rationale: "Good", decidedById: null, decidedOn: "2026-10-01" });
    recordDecision(ctx, { workItemId, category: "scope", title: "Cut it", rationale: "Time", decidedById: null, decidedOn: "2026-11-01" });
    expect(getDecisionLog(db).map((row) => [row.kind, row.title, row.workItemName])).toEqual([
      ["log", "Cut it", "P"],
      ["gate", "G", "P"],
    ]);
  });

  it("keeps a corrected record, marked, beside its correction", () => {
    const { ctx, db, workItemId } = setup();
    const first = recordDecision(ctx, { workItemId, category: "scope", title: "First", rationale: "A", decidedById: null, decidedOn: "2026-10-01" });
    recordDecision(ctx, { workItemId, category: "scope", title: "Second", rationale: "B", decidedById: null, decidedOn: "2026-10-02", correction: { supersedesId: first, reason: "Wrong call" } });
    const log = getDecisionLog(db);
    expect(log.find((row) => row.title === "First")).toMatchObject({ isCorrected: true, correctionReason: null });
    expect(log.find((row) => row.title === "Second")).toMatchObject({ isCorrected: false, correctionReason: "Wrong call" });
  });

  it("puts a correction above what it replaced, even on the same date", () => {
    const { ctx, db, workItemId } = setup();
    const first = recordDecision(ctx, { workItemId, category: "scope", title: "First", rationale: "A", decidedById: null, decidedOn: "2026-10-01" });
    const later = { ...ctx, now: () => "2099-01-01T00:00:00.000Z" };
    recordDecision(later, { workItemId, category: "scope", title: "Second", rationale: "B", decidedById: null, decidedOn: "2026-10-01", correction: { supersedesId: first, reason: "Oops" } });
    expect(getDecisionLog(db).map((row) => row.title)).toEqual(["Second", "First"]);
  });

  it("keeps decisions when the gate or the work is archived, and says so", () => {
    const { ctx, db, workItemId } = setup();
    const gateId = createGate(ctx, { workItemId, name: "G" });
    recordGateDecision(ctx, { gateId, outcome: "go", rationale: "Good", decidedById: null, decidedOn: "2026-10-01" });
    expect(getDecisionLog(db)[0]?.isArchivedSource).toBe(false);
    archiveGate(ctx, gateId, "Restructured");
    expect(getDecisionLog(db)[0]).toMatchObject({ title: "G", isArchivedSource: true });
  });

  it("copes with a decision about nothing in particular", () => {
    const { ctx, db } = setup();
    recordDecision(ctx, { category: "other", title: "Portfolio call", rationale: "Why", decidedById: null, decidedOn: "2026-10-01" });
    expect(getDecisionLog(db)[0]).toMatchObject({ workItem: null, workItemName: null, isArchivedSource: false });
  });
});

describe("getActivity", () => {
  it("gives the newest first, up to the limit, and says how many there are", () => {
    const { ctx, db, riskId } = setup();
    closeRisk({ ...ctx, now: () => "2099-01-01T00:00:00.000Z" }, riskId, "Done");
    const page = getActivity(db, 1);
    expect(page.entries).toHaveLength(1);
    expect(page.total).toBeGreaterThan(1);
    expect(page.entries[0]?.summary).toContain("Closed risk");
    expect(page.entries[0]?.workItem?.name).toBe("P");
  });

  it("is empty on an empty database", () => {
    expect(getActivity(createTestDatabase().db, 10)).toEqual({ entries: [], total: 0 });
  });
});
