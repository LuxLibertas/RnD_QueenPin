import fs from "node:fs";
import path from "node:path";
import { eq, isNull } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { allocation, changeEvent, decisionLog, scenario, workItem } from "@/server/db/schema";
import { exportDatabase, importIntoEmptyDatabase, serialiseExport } from "@/server/data-transfer/export-import";
import { closeConnection, openSqlite } from "@/server/db/client";
import { getPortfolioSnapshot } from "@/server/queries/portfolio";
import { getScenario, listScenarios } from "@/server/queries/scenarios";
import { seedDatabase } from "@/server/seed/seed";
import { DomainError } from "@/server/services/context";
import { createPerson } from "@/server/services/people";
import { createAllocation, createScenario } from "@/server/services/resources";
import { addScenarioMove, discardScenario, promoteScenario, removeScenarioRow, setScenarioPeriod } from "@/server/services/scenarios";
import { archiveWorkItem, createProject } from "@/server/services/work-items";
import { closeAfterTest, createTempDir, createTestDatabase, MIGRATIONS_DIR } from "./helpers";

const TODAY = "2026-11-16";
const NOW = "2026-11-16T09:00:00.000Z";

function fixture() {
  const test = createTestDatabase();
  const pat = createPerson(test.ctx, { name: "Pat", role: "", capacityMfte: 1000 });
  const dna = createProject(test.ctx, { name: "DNA", ownerId: null, priority: "high", strategicImportance: "high" });
  const kit = createProject(test.ctx, { name: "Kit", ownerId: null, priority: "low", strategicImportance: "low" });
  createAllocation(test.ctx, { personId: pat, workItemId: dna, startDate: "2026-01-01", endDate: null, mfte: 600 });
  createAllocation(test.ctx, { personId: pat, workItemId: kit, startDate: "2026-01-01", endDate: null, mfte: 300 });
  const scenarioId = createScenario(test.ctx, { name: "Move Pat" });
  const realPlan = () =>
    test.db
      .select({ workItemId: allocation.workItemId, startDate: allocation.startDate, endDate: allocation.endDate, mfte: allocation.mfte })
      .from(allocation)
      .where(isNull(allocation.scenarioId))
      .orderBy(allocation.workItemId, allocation.startDate)
      .all();
  const lines = () => getScenario(test.db, scenarioId)?.lines ?? [];
  const move = (mfte = 200) => addScenarioMove(test.ctx, { scenarioId, personId: pat, fromWorkItemId: kit, toWorkItemId: dna, startDate: "2026-12-01", endDate: "2027-02-28", mfte, today: TODAY });
  return { ...test, pat, dna, kit, scenarioId, realPlan, lines, move };
}

describe("a scenario's moves", () => {
  it("writes absolute rows and leaves the real plan alone", () => {
    const { move, lines, realPlan, dna, kit } = fixture();
    const before = realPlan();
    move();
    expect(lines().map((line) => [line.workItemId, line.mfte])).toEqual(
      expect.arrayContaining([
        [dna, 800],
        [kit, 100],
      ]),
    );
    expect(realPlan()).toEqual(before);
  });

  it("stacks a second move on what the scenario already says", () => {
    const { move, lines, dna, kit } = fixture();
    move(100);
    move(100);
    expect(lines().find((line) => line.workItemId === dna)?.mfte).toBe(800);
    expect(lines().find((line) => line.workItemId === kit)?.mfte).toBe(100);
  });

  it("refuses to move more than there is, and says what there is", () => {
    const { move, lines } = fixture();
    expect(() => move(400)).toThrow(/Pat has 0\.3 FTE on "Kit" on 1 Dec 2026, less than the 0\.4 FTE to move/);
    expect(lines()).toEqual([]);
  });

  it("counts earlier moves when checking there's enough to move", () => {
    const { move } = fixture();
    move(200);
    expect(() => move(200)).toThrow(/0\.1 FTE on "Kit"/);
  });

  it("refuses a move to the same work, nothing at all, or before today", () => {
    const { ctx, scenarioId, pat, kit, dna } = fixture();
    const attempt = (overrides: object) => () => addScenarioMove(ctx, { scenarioId, personId: pat, fromWorkItemId: kit, toWorkItemId: dna, startDate: "2026-12-01", endDate: null, mfte: 100, today: TODAY, ...overrides });
    expect(attempt({ toWorkItemId: kit })).toThrow(DomainError);
    expect(attempt({ mfte: 0 })).toThrow(DomainError);
    expect(attempt({ startDate: "2026-11-15" })).toThrow(/before today/);
  });

  it("refuses a move touching archived work", () => {
    const { ctx, scenarioId, pat, kit, dna } = fixture();
    archiveWorkItem(ctx, kit, "Done with it");
    expect(() => addScenarioMove(ctx, { scenarioId, personId: pat, fromWorkItemId: kit, toWorkItemId: dna, startDate: "2026-12-01", endDate: null, mfte: 100, today: TODAY })).toThrow(/archived/);
  });

  it("names the scenario in history, and doesn't count as an update to the work", () => {
    const { db, move, dna } = fixture();
    const latest = () => db.select().from(changeEvent).where(eq(changeEvent.workItemId, dna)).all().filter((row) => row.isSignificant === 1).length;
    const before = latest();
    move();
    expect(latest()).toBe(before);
    const summaries = db.select({ summary: changeEvent.summary }).from(changeEvent).where(eq(changeEvent.entityType, "scenario")).all().map((row) => row.summary);
    expect(summaries).toContain('In scenario "Move Pat": Pat moves 0.2 FTE from "Kit" to "DNA" from 1 Dec 2026 to 28 Feb 2027');
  });

  it("names the scenario when a row is added directly too, so it can't read as the plan", () => {
    const { ctx, db, scenarioId, pat, dna } = fixture();
    createAllocation(ctx, { personId: pat, workItemId: dna, scenarioId, startDate: "2027-01-01", endDate: null, mfte: 100 });
    const summaries = db.select({ summary: changeEvent.summary }).from(changeEvent).all().map((row) => row.summary);
    expect(summaries).toContain('In scenario "Move Pat": allocated Pat to "DNA" at 0.1 FTE from 1 Jan 2027');
  });

  it("keeps a zero as removed", () => {
    const { ctx, scenarioId, pat, kit, lines } = fixture();
    setScenarioPeriod(ctx, { scenarioId, personId: pat, workItemId: kit, startDate: "2027-01-01", endDate: null, mfte: 0, today: TODAY });
    expect(lines()[0]).toMatchObject({ mfte: 0, startDate: "2027-01-01" });
  });

  it("can take a line back out", () => {
    const { ctx, scenarioId, move, lines } = fixture();
    move();
    const [first] = lines();
    removeScenarioRow(ctx, scenarioId, first?.id as string);
    expect(lines()).toHaveLength(1);
    expect(() => removeScenarioRow(ctx, scenarioId, "nonsense")).toThrow(DomainError);
  });

  it("is invisible to everything that reads the real plan", () => {
    const { db, move } = fixture();
    const before = getPortfolioSnapshot(db).allocations;
    move();
    expect(getPortfolioSnapshot(db).allocations).toEqual(before);
  });
});

describe("promoting a scenario", () => {
  it("changes the real plan from its dates on, and what follows carries on", () => {
    const { ctx, move, realPlan, scenarioId, dna } = fixture();
    move();
    promoteScenario(ctx, { scenarioId, rationale: "The kit can wait.", decidedById: null, today: TODAY });
    expect(realPlan().filter((row) => row.workItemId === dna)).toEqual([
      { workItemId: dna, startDate: "2026-01-01", endDate: "2026-11-30", mfte: 600 },
      { workItemId: dna, startDate: "2026-12-01", endDate: "2027-02-28", mfte: 800 },
      { workItemId: dna, startDate: "2027-03-01", endDate: null, mfte: 600 },
    ]);
  });

  it("records the decision with its rationale, settles the scenario and keeps its rows as the record", () => {
    const { ctx, db, move, scenarioId, lines } = fixture();
    move();
    const before = lines();
    promoteScenario(ctx, { scenarioId, rationale: "The kit can wait.", decidedById: null, today: TODAY });
    expect(db.select().from(decisionLog).all()).toMatchObject([{ category: "resources", title: 'Promoted scenario "Move Pat"', rationale: "The kit can wait.", decidedOn: TODAY }]);
    expect(db.select().from(scenario).where(eq(scenario.id, scenarioId)).get()).toMatchObject({ status: "promoted" });
    expect(lines()).toEqual(before);
  });

  it("is all or nothing: a failure part-way leaves the plan and the scenario as they were", () => {
    const { ctx, db, sqlite, move, realPlan, scenarioId } = fixture();
    move();
    const before = realPlan();
    // Makes the last step of the transaction fail, after the plan has already changed.
    sqlite.exec(`CREATE TRIGGER fail_decision BEFORE INSERT ON decision_log BEGIN SELECT RAISE(ABORT, 'boom'); END`);
    expect(() => promoteScenario(ctx, { scenarioId, rationale: "Why", decidedById: null, today: TODAY })).toThrow(/boom/);
    expect(realPlan()).toEqual(before);
    expect(db.select().from(scenario).where(eq(scenario.id, scenarioId)).get()).toMatchObject({ status: "open", resolvedAt: null });
  });

  it("can't reach the past, and works from today on a row that began earlier", () => {
    const { ctx, sqlite, realPlan, scenarioId, pat, dna } = fixture();
    sqlite.prepare(`INSERT INTO allocation (id, person_id, work_item_id, scenario_id, start_date, end_date, mfte, created_at) VALUES ('old', ?, ?, ?, '2026-10-01', NULL, 900, ?)`).run(pat, dna, scenarioId, NOW);
    promoteScenario(ctx, { scenarioId, rationale: "Why", decidedById: null, today: TODAY });
    expect(realPlan().filter((row) => row.workItemId === dna)).toEqual([
      { workItemId: dna, startDate: "2026-01-01", endDate: "2026-11-15", mfte: 600 },
      { workItemId: dna, startDate: TODAY, endDate: null, mfte: 900 },
    ]);
  });

  it("skips work archived since, and refuses when nothing would change", () => {
    const { ctx, scenarioId, pat, kit } = fixture();
    setScenarioPeriod(ctx, { scenarioId, personId: pat, workItemId: kit, startDate: "2027-01-01", endDate: null, mfte: 100, today: TODAY });
    archiveWorkItem(ctx, kit, "Stopped");
    expect(() => promoteScenario(ctx, { scenarioId, rationale: "Why", decidedById: null, today: TODAY })).toThrow(/Nothing in this scenario/);
  });

  it("is final: a settled scenario can't be promoted, discarded or edited", () => {
    const { ctx, scenarioId, move, lines, pat, kit } = fixture();
    move();
    promoteScenario(ctx, { scenarioId, rationale: "Why", decidedById: null, today: TODAY });
    expect(() => promoteScenario(ctx, { scenarioId, rationale: "Again", decidedById: null, today: TODAY })).toThrow(/can no longer change/);
    expect(() => discardScenario(ctx, { scenarioId, reason: null })).toThrow(/can no longer change/);
    expect(() => setScenarioPeriod(ctx, { scenarioId, personId: pat, workItemId: kit, startDate: TODAY, endDate: null, mfte: 1, today: TODAY })).toThrow(/can no longer change/);
    expect(() => removeScenarioRow(ctx, scenarioId, lines()[0]?.id as string)).toThrow(/can no longer change/);
  });
});

describe("discarding a scenario", () => {
  it("leaves the plan alone and keeps the rows, with the reason on record", () => {
    const { ctx, db, move, realPlan, lines, scenarioId } = fixture();
    move();
    const before = realPlan();
    discardScenario(ctx, { scenarioId, reason: "Too much churn" });
    expect(realPlan()).toEqual(before);
    expect(lines()).toHaveLength(2);
    expect(listScenarios(db)[0]).toMatchObject({ status: "discarded", lineCount: 2 });
    expect(db.select({ summary: changeEvent.summary }).from(changeEvent).all().map((row) => row.summary)).toContain('Discarded scenario "Move Pat": Too much churn');
  });
});

describe("the database's own rules, against direct SQL", () => {
  function settled() {
    const test = fixture();
    test.move();
    const [line] = test.lines();
    discardScenario(test.ctx, { scenarioId: test.scenarioId, reason: null });
    return { ...test, lineId: line?.id as string };
  }

  it("refuses deleting a scenario, even one still open", () => {
    const { sqlite, scenarioId } = fixture();
    expect(() => sqlite.prepare(`DELETE FROM scenario WHERE id = ?`).run(scenarioId)).toThrow(/discard it instead/);
  });

  it("refuses reopening or renaming a settled scenario", () => {
    const { sqlite, scenarioId } = settled();
    expect(() => sqlite.prepare(`UPDATE scenario SET status = 'open', resolved_at = NULL WHERE id = ?`).run(scenarioId)).toThrow(/final/);
    expect(() => sqlite.prepare(`UPDATE scenario SET name = 'Rewritten' WHERE id = ?`).run(scenarioId)).toThrow(/final/);
  });

  it("refuses resolving a scenario without a date, or dating one still open", () => {
    const { sqlite, scenarioId } = fixture();
    expect(() => sqlite.prepare(`UPDATE scenario SET status = 'promoted' WHERE id = ?`).run(scenarioId)).toThrow(/resolved date/);
    expect(() => sqlite.prepare(`UPDATE scenario SET resolved_at = ? WHERE id = ?`).run(NOW, scenarioId)).toThrow(/resolved date/);
  });

  it("refuses changing or deleting a settled scenario's rows", () => {
    const { sqlite, lineId } = settled();
    expect(() => sqlite.prepare(`UPDATE allocation SET mfte = 1 WHERE id = ?`).run(lineId)).toThrow(/can no longer change/);
    expect(() => sqlite.prepare(`DELETE FROM allocation WHERE id = ?`).run(lineId)).toThrow(/can no longer change/);
    expect(() => sqlite.prepare(`UPDATE allocation SET scenario_id = NULL WHERE id = ?`).run(lineId)).toThrow(/can no longer change/);
  });

  it("refuses adding a row to a settled scenario, moving one into it, or replacing one", () => {
    const { sqlite, scenarioId, lineId, pat, dna, ctx } = settled();
    const insert = sqlite.prepare(`INSERT OR REPLACE INTO allocation (id, person_id, work_item_id, scenario_id, start_date, end_date, mfte, created_at) VALUES (?, ?, ?, ?, '2030-01-01', NULL, 100, ?)`);
    expect(() => insert.run("new", pat, dna, scenarioId, "2099-01-01T00:00:00.000Z")).toThrow(/can no longer change/);
    expect(() => insert.run(lineId, pat, dna, scenarioId, "2000-01-01T00:00:00.000Z")).toThrow(/can no longer change/);
    const other = createScenario(ctx, { name: "Other" });
    sqlite.prepare(`INSERT INTO allocation (id, person_id, work_item_id, scenario_id, start_date, end_date, mfte, created_at) VALUES ('mover', ?, ?, ?, '2030-01-01', NULL, 100, ?)`).run(pat, dna, other, NOW);
    expect(() => sqlite.prepare(`UPDATE allocation SET scenario_id = ? WHERE id = 'mover'`).run(scenarioId)).toThrow(/can no longer change/);
  });

  it("still lets an open scenario change, and the real plan", () => {
    const { sqlite, ctx, pat, dna } = settled();
    const open = createScenario(ctx, { name: "Still open" });
    sqlite.prepare(`INSERT INTO allocation (id, person_id, work_item_id, scenario_id, start_date, end_date, mfte, created_at) VALUES ('ok', ?, ?, ?, '2030-01-01', NULL, 100, ?)`).run(pat, dna, open, NOW);
    expect(() => sqlite.prepare(`UPDATE allocation SET mfte = 200 WHERE id = 'ok'`).run()).not.toThrow();
    expect(() => sqlite.prepare(`DELETE FROM allocation WHERE id = 'ok'`).run()).not.toThrow();
    expect(() => sqlite.prepare(`UPDATE allocation SET note = 'Fine' WHERE scenario_id IS NULL`).run()).not.toThrow();
    expect(() => sqlite.prepare(`UPDATE work_item SET name = name`).run()).not.toThrow();
    expect(sqlite.prepare(`SELECT COUNT(*) AS count FROM work_item`).get()).toEqual({ count: 2 });
  });
});

describe("export and import", () => {
  it("carries promoted and discarded scenarios, despite the rule that freezes their rows", () => {
    const { sqlite, ctx, db, scenarioId, move } = fixture();
    move();
    promoteScenario(ctx, { scenarioId, rationale: "Why", decidedById: null, today: TODAY });
    const discarded = createScenario(ctx, { name: "Second thoughts" });
    discardScenario(ctx, { scenarioId: discarded, reason: null });
    expect(db.select().from(workItem).all()).toHaveLength(2);

    const exported = exportDatabase(sqlite, MIGRATIONS_DIR);
    const dir = createTempDir();
    const dbPath = path.join(dir, "imported.sqlite");
    importIntoEmptyDatabase(JSON.parse(serialiseExport(exported)), { dbPath, backupDir: dir, migrationsDir: MIGRATIONS_DIR, closeCurrent: closeConnection });
    expect(fs.existsSync(dbPath)).toBe(true);

    const reopened = closeAfterTest(openSqlite(dbPath));
    const again = exportDatabase(reopened, MIGRATIONS_DIR);
    expect(again.tables).toEqual(exported.tables);
    expect(again.tables.scenario).toHaveLength(2);
  });
});

describe("the seed", () => {
  it("has an open scenario to try and a discarded one on record", () => {
    const { db } = createTestDatabase();
    seedDatabase(db, "2026-11-02");
    expect(listScenarios(db).map((row) => row.status)).toEqual(["open", "discarded"]);
  });
});
