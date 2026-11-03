import { and, eq, isNull } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { allocation, changeEvent, requirement, workItem } from "@/server/db/schema";
import { DomainError } from "@/server/services/context";
import { createPerson } from "@/server/services/people";
import { createAllocation, createRequirement, setAllocationPeriod, setRequirementPeriod } from "@/server/services/resources";
import { archiveWorkItem, createProject } from "@/server/services/work-items";
import { createTestDatabase } from "./helpers";

const TODAY = "2026-11-16";

function fixture() {
  const test = createTestDatabase();
  const personId = createPerson(test.ctx, { name: "Pat", role: "", capacityMfte: 1000, notes: "", skills: [] });
  const workItemId = createProject(test.ctx, { name: "Kit", ownerId: null, priority: "medium", strategicImportance: "medium", status: "active", isCritical: false, description: "", deliverables: "" });
  const rows = () =>
    test.db
      .select({ startDate: allocation.startDate, endDate: allocation.endDate, mfte: allocation.mfte, note: allocation.note })
      .from(allocation)
      .where(and(eq(allocation.personId, personId), eq(allocation.workItemId, workItemId), isNull(allocation.scenarioId)))
      .orderBy(allocation.startDate)
      .all();
  return { ...test, personId, workItemId, rows };
}

describe("setAllocationPeriod", () => {
  it("records a future change and keeps what comes after it, note included", () => {
    const { ctx, personId, workItemId, rows } = fixture();
    createAllocation(ctx, { personId, workItemId, startDate: "2026-01-01", endDate: null, mfte: 500, note: "Agreed in January" });
    setAllocationPeriod(ctx, { personId, workItemId, startDate: "2027-01-01", endDate: "2027-03-31", mfte: 800, today: TODAY });
    expect(rows()).toEqual([
      { startDate: "2026-01-01", endDate: "2026-12-31", mfte: 500, note: "Agreed in January" },
      { startDate: "2027-01-01", endDate: "2027-03-31", mfte: 800, note: "" },
      { startDate: "2027-04-01", endDate: null, mfte: 500, note: "Agreed in January" },
    ]);
  });

  it("logs the change in words, in FTE rather than stored units", () => {
    const { ctx, db, personId, workItemId } = fixture();
    setAllocationPeriod(ctx, { personId, workItemId, startDate: "2027-01-01", endDate: null, mfte: 800, today: TODAY });
    const summaries = db.select({ summary: changeEvent.summary }).from(changeEvent).where(eq(changeEvent.entityType, "allocation")).all();
    expect(summaries).toEqual([{ summary: 'Pat on "Kit" set to 0.8 FTE from 1 Jan 2027' }]);
  });

  it("allows a change starting today, and refuses one reaching further back", () => {
    const { ctx, personId, workItemId, rows } = fixture();
    createAllocation(ctx, { personId, workItemId, startDate: "2026-01-01", endDate: null, mfte: 500 });
    expect(() => setAllocationPeriod(ctx, { personId, workItemId, startDate: "2026-11-15", endDate: null, mfte: 800, today: TODAY })).toThrow(DomainError);
    expect(rows()).toHaveLength(1);
    setAllocationPeriod(ctx, { personId, workItemId, startDate: TODAY, endDate: null, mfte: 800, today: TODAY });
    expect(rows().map((row) => row.mfte)).toEqual([500, 800]);
    expect(rows()[0]?.endDate).toBe("2026-11-15");
  });

  it("refuses a period that ends before it starts, with a message rather than a crash", () => {
    const { ctx, personId, workItemId } = fixture();
    expect(() => setAllocationPeriod(ctx, { personId, workItemId, startDate: "2027-02-01", endDate: "2027-01-01", mfte: 800, today: TODAY })).toThrow(DomainError);
  });

  it("logs nothing when the value already holds", () => {
    const { ctx, db, personId, workItemId } = fixture();
    createAllocation(ctx, { personId, workItemId, startDate: "2026-01-01", endDate: null, mfte: 500 });
    const before = db.select().from(changeEvent).all().length;
    setAllocationPeriod(ctx, { personId, workItemId, startDate: "2027-01-01", endDate: null, mfte: 500, today: TODAY });
    expect(db.select().from(changeEvent).all()).toHaveLength(before);
  });

  it("refuses archived work", () => {
    const { ctx, db, personId, workItemId } = fixture();
    archiveWorkItem(ctx, workItemId, "Stopped");
    expect(db.select({ archivedAt: workItem.archivedAt }).from(workItem).where(eq(workItem.id, workItemId)).get()?.archivedAt).not.toBeNull();
    expect(() => setAllocationPeriod(ctx, { personId, workItemId, startDate: TODAY, endDate: null, mfte: 500, today: TODAY })).toThrow(/archived/);
  });

  it("leaves scenario rows alone", () => {
    const { ctx, db, sqlite, personId, workItemId } = fixture();
    sqlite.prepare(`INSERT INTO scenario (id, name, created_at) VALUES ('s', 'What if', '2026-01-01T00:00:00.000Z')`).run();
    createAllocation(ctx, { personId, workItemId, scenarioId: "s", startDate: "2027-01-01", endDate: null, mfte: 100 });
    setAllocationPeriod(ctx, { personId, workItemId, startDate: "2027-01-01", endDate: null, mfte: 800, today: TODAY });
    expect(db.select({ mfte: allocation.mfte }).from(allocation).where(eq(allocation.scenarioId, "s")).all()).toEqual([{ mfte: 100 }]);
  });
});

describe("setRequirementPeriod", () => {
  it("changes the general requirement across the period and leaves skill requirements alone", () => {
    const { ctx, db, workItemId } = fixture();
    createRequirement(ctx, { workItemId, startDate: "2026-01-01", endDate: null, mfte: 1000 });
    createRequirement(ctx, { workItemId, skill: "LC-MS", startDate: "2026-01-01", endDate: null, mfte: 400 });
    setRequirementPeriod(ctx, { workItemId, startDate: "2027-01-01", endDate: "2027-01-31", mfte: 1500, today: TODAY });
    const general = db.select({ startDate: requirement.startDate, mfte: requirement.mfte }).from(requirement).where(isNull(requirement.skillId)).orderBy(requirement.startDate).all();
    expect(general).toEqual([
      { startDate: "2026-01-01", mfte: 1000 },
      { startDate: "2027-01-01", mfte: 1500 },
      { startDate: "2027-02-01", mfte: 1000 },
    ]);
    expect(db.select().from(requirement).all()).toHaveLength(4);
  });

  it("refuses a change reaching before today", () => {
    const { ctx, workItemId } = fixture();
    expect(() => setRequirementPeriod(ctx, { workItemId, startDate: "2026-11-15", endDate: null, mfte: 1500, today: TODAY })).toThrow(DomainError);
  });
});
