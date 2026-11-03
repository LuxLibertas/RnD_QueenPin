import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { resourceConsumption } from "@/domain/resource-consumption";
import { actualConsumption, changeEvent } from "@/server/db/schema";
import { getConsumptionFacts } from "@/server/queries/consumption";
import { seedDatabase } from "@/server/seed/seed";
import { recordActual } from "@/server/services/actuals";
import { DomainError } from "@/server/services/context";
import { createPerson } from "@/server/services/people";
import { createAllocation } from "@/server/services/resources";
import { archiveWorkItem, createProject } from "@/server/services/work-items";
import { createTestDatabase } from "./helpers";

const TODAY = "2026-11-16";

function fixture() {
  const test = createTestDatabase();
  const pat = createPerson(test.ctx, { name: "Pat", role: "", capacityMfte: 1000 });
  const kit = createProject(test.ctx, { name: "Kit", ownerId: null, priority: "low", strategicImportance: "low" });
  createAllocation(test.ctx, { personId: pat, workItemId: kit, startDate: "2026-01-01", endDate: null, mfte: 500 });
  return { ...test, pat, kit };
}

describe("recording what was really spent", () => {
  it("stores the month as its first day, whichever day it was given", () => {
    const { ctx, db, pat, kit } = fixture();
    recordActual(ctx, { personId: pat, workItemId: kit, month: "2026-10-17", mfte: 300, today: TODAY });
    expect(db.select({ month: actualConsumption.month }).from(actualConsumption).all()).toEqual([{ month: "2026-10-01" }]);
  });

  it("logs it in words, without making the work look freshly updated", () => {
    const { ctx, db, pat, kit } = fixture();
    recordActual(ctx, { personId: pat, workItemId: kit, month: "2026-10-01", mfte: 300, note: "Off sick", today: TODAY });
    const entry = db.select().from(changeEvent).where(eq(changeEvent.action, "actual recorded")).get();
    expect(entry).toMatchObject({ summary: 'Pat really spent 0.3 FTE on "Kit" in Oct 2026: Off sick', isSignificant: 0 });
  });

  it("allows this month, and refuses one that hasn't happened", () => {
    const { ctx, pat, kit } = fixture();
    expect(() => recordActual(ctx, { personId: pat, workItemId: kit, month: "2026-11-01", mfte: 300, today: TODAY })).not.toThrow();
    expect(() => recordActual(ctx, { personId: pat, workItemId: kit, month: "2026-12-01", mfte: 300, today: TODAY })).toThrow(DomainError);
  });

  it("keeps both records when corrected, and the report reads the newer", () => {
    const { ctx, db, pat, kit } = fixture();
    recordActual(ctx, { personId: pat, workItemId: kit, month: "2026-10-01", mfte: 300, today: TODAY });
    recordActual(ctx, { personId: pat, workItemId: kit, month: "2026-10-01", mfte: 200, today: TODAY });
    recordActual(ctx, { personId: pat, workItemId: kit, month: "2026-10-01", mfte: 100, today: TODAY });
    expect(db.select().from(actualConsumption).all()).toHaveLength(3);
    const { work, months } = resourceConsumption(getConsumptionFacts(db), TODAY, 2);
    expect(months[0]?.month).toBe("2026-10-01");
    expect(work[0]?.months[0]).toMatchObject({ plannedMfte: 500, actualMfte: 100, isCorrected: true });
  });

  it("adds nothing when the same thing is said again", () => {
    const { ctx, db, pat, kit } = fixture();
    const record = () => recordActual(ctx, { personId: pat, workItemId: kit, month: "2026-10-01", mfte: 300, today: TODAY });
    record();
    record();
    expect(db.select().from(actualConsumption).all()).toHaveLength(1);
  });

  it("keeps separate records per person, work item and month", () => {
    const { ctx, db, pat, kit } = fixture();
    const other = createProject(ctx, { name: "Other", ownerId: null, priority: "low", strategicImportance: "low" });
    recordActual(ctx, { personId: pat, workItemId: kit, month: "2026-10-01", mfte: 300, today: TODAY });
    recordActual(ctx, { personId: pat, workItemId: other, month: "2026-10-01", mfte: 300, today: TODAY });
    recordActual(ctx, { personId: pat, workItemId: kit, month: "2026-09-01", mfte: 300, today: TODAY });
    expect(db.select({ supersedesId: actualConsumption.supersedesId }).from(actualConsumption).all()).toEqual([{ supersedesId: null }, { supersedesId: null }, { supersedesId: null }]);
  });

  it("still reports work since archived, because that time was spent", () => {
    const { ctx, db, kit } = fixture();
    archiveWorkItem(ctx, kit, "Finished with it");
    const { work } = resourceConsumption(getConsumptionFacts(db), TODAY, 2);
    expect(work[0]).toMatchObject({ name: "Kit", isArchived: true, isCurrent: false });
    expect(work[0]?.months[0]?.plannedMfte).toBe(500);
  });

  it("ignores what-if rows", () => {
    const { ctx, db, sqlite, pat, kit } = fixture();
    sqlite.prepare(`INSERT INTO scenario (id, name, created_at) VALUES ('s', 'What if', '2026-01-01T00:00:00.000Z')`).run();
    createAllocation(ctx, { personId: pat, workItemId: kit, scenarioId: "s", startDate: "2026-01-01", endDate: null, mfte: 900 });
    expect(resourceConsumption(getConsumptionFacts(db), TODAY, 2).work[0]?.months[0]?.plannedMfte).toBe(500);
  });
});

describe("the database's own rules, against direct SQL", () => {
  const insert = `INSERT INTO actual_consumption (id, person_id, work_item_id, month, mfte, created_at) VALUES (?, ?, ?, ?, ?, '2026-01-01T00:00:00.000Z')`;

  it("refuses a month that isn't the first, an impossible date and a negative amount", () => {
    const { sqlite, pat, kit } = fixture();
    expect(() => sqlite.prepare(insert).run("a", pat, kit, "2026-10-15", 100)).toThrow(/CHECK/);
    expect(() => sqlite.prepare(insert).run("b", pat, kit, "2026-13-01", 100)).toThrow(/CHECK/);
    expect(() => sqlite.prepare(insert).run("c", pat, kit, "2026-10-01", -1)).toThrow(/CHECK/);
    expect(() => sqlite.prepare(insert).run("d", pat, kit, "2026-10-01", 100)).not.toThrow();
  });

  it("refuses two records superseding the same one", () => {
    const { sqlite, pat, kit } = fixture();
    sqlite.prepare(insert).run("first", pat, kit, "2026-10-01", 100);
    const supersede = sqlite.prepare(`INSERT INTO actual_consumption (id, person_id, work_item_id, month, mfte, supersedes_id, created_at) VALUES (?, ?, ?, '2026-10-01', 50, 'first', '2026-01-01T00:00:00.000Z')`);
    supersede.run("second", pat, kit);
    expect(() => supersede.run("third", pat, kit)).toThrow(/cannot be replaced/);
  });
});

describe("the seed", () => {
  it("has a month that went differently, corrected once and corrected twice", () => {
    const { db } = createTestDatabase();
    seedDatabase(db, TODAY);
    const { work } = resourceConsumption(getConsumptionFacts(db), TODAY, 2);
    const corrected = work.flatMap((item) => item.months.filter((month) => month.isCorrected).map(() => item.name));
    expect(corrected.sort()).toEqual(["Enzymatic capping route", "mRNA lead molecule"]);
    const mrna = work.find((item) => item.name === "mRNA lead molecule");
    expect(mrna?.people.find((person) => person.personName === "Farid Nasser")?.months[0]).toMatchObject({ plannedMfte: 300, actualMfte: 450, isCorrected: true });
    expect(db.select().from(actualConsumption).all()).toHaveLength(3);
  });
});
