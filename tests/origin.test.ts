// Who made each change: a person in the app, or an AI through the MCP extension. Kept with the history, so it can't be edited later.
import { describe, expect, it } from "vitest";
import { EXPECTED_TRIGGERS } from "@/server/db/invariants";
import { exportDatabase } from "@/server/data-transfer/export-import";
import { openSqlite } from "@/server/db/client";
import { applyMigrations } from "@/server/db/migrate";
import { changeEvent, trendSnapshot } from "@/server/db/schema";
import { getProjectDetail } from "@/server/queries/details";
import { getActivity } from "@/server/queries/register";
import { listTrendRecords } from "@/server/queries/trends";
import { seedDatabase } from "@/server/seed/seed";
import { inTransaction } from "@/server/services/context";
import { createPerson } from "@/server/services/people";
import { takeSnapshot } from "@/server/services/trends";
import { createProject } from "@/server/services/work-items";
import { closeAfterTest, createTestDatabase, MIGRATIONS_DIR } from "./helpers";

const project = (name: string) => ({ name, ownerId: null, priority: "low" as const, strategicImportance: "low" as const });

function byBoth() {
  const test = createTestDatabase();
  const ai = { ...test.ctx, origin: "ai" as const };
  const byHand = createProject({ ...test.ctx, now: () => "2026-11-01T09:00:00.000Z" }, project("By hand"));
  const byAi = inTransaction({ ...ai, now: () => "2026-11-02T09:00:00.000Z" }, (tx) => createProject(tx, project("By AI")));
  return { ...test, ai, byHand, byAi };
}

describe("the origin of a change", () => {
  it("is a person unless the context says it's an AI, through nested transactions too", () => {
    const { db, byHand, byAi } = byBoth();
    const originsOf = (id: string) => new Set(db.select().from(changeEvent).all().filter((row) => row.entityId === id).map((row) => row.origin));
    expect(originsOf(byHand)).toEqual(new Set(["person"]));
    expect(originsOf(byAi)).toEqual(new Set(["ai"]));
  });

  it("is on a trend snapshot, which has no history entry of its own", () => {
    const { ctx, ai, db } = byBoth();
    createPerson(ctx, { name: "Pat", role: "", capacityMfte: 1000 });
    takeSnapshot(ctx, "2026-11-02");
    takeSnapshot(ai, "2026-11-10");
    expect(db.select({ origin: trendSnapshot.origin }).from(trendSnapshot).all()).toEqual([{ origin: "person" }, { origin: "ai" }]);
    expect(listTrendRecords(db).map((record) => record.isByAi)).toEqual([false, true]);
  });

  it("can only be one of the two", () => {
    const { sqlite } = createTestDatabase();
    const insert = sqlite.prepare(`INSERT INTO change_event (id, occurred_at, entity_type, entity_id, action, summary, origin) VALUES ('x', '2026-01-01', 'person', 'p', 'a', 's', ?)`);
    expect(() => insert.run("robot")).toThrow(/CHECK/);
    expect(() => insert.run(null)).toThrow(/NOT NULL/);
  });

  it("can't be changed afterwards", () => {
    const { sqlite } = byBoth();
    expect(() => sqlite.prepare(`UPDATE change_event SET origin = 'person'`).run()).toThrow(/permanent|append|history|can't/i);
  });
});

describe("reading it back", () => {
  it("shows on an item's history", () => {
    const { db, byHand, byAi } = byBoth();
    expect(getProjectDetail(db, byHand)?.changes.map((change) => change.isByAi)).toEqual([false]);
    expect(getProjectDetail(db, byAi)?.changes.map((change) => change.isByAi)).toEqual([true]);
  });

  it("filters Activity, and the total follows the filter", () => {
    const { db, byHand, byAi } = byBoth();
    const ids = (origin: "person" | "ai" | null) => getActivity(db, 10, origin).entries.map((entry) => entry.entityId);
    expect(ids(null)).toEqual([byAi, byHand]);
    expect(ids("person")).toEqual([byHand]);
    expect(ids("ai")).toEqual([byAi]);
    expect(getActivity(db, 10, "ai").total).toBe(1);
    expect(getActivity(db, 10, null).total).toBe(2);
  });

  it("has something to show in the demo data", () => {
    const { db } = createTestDatabase();
    seedDatabase(db, "2026-11-02");
    expect(getActivity(db, 1000, "ai").total).toBeGreaterThan(0);
    expect(getActivity(db, 1000, "person").total).toBeGreaterThan(getActivity(db, 1000, "ai").total);
  });
});

describe("upgrading a 0.1.0 database", () => {
  it("keeps every history row as it was, marked as a person's, with every rule still in place", () => {
    const sqlite = closeAfterTest(openSqlite(":memory:"));
    applyMigrations(sqlite, MIGRATIONS_DIR, "0012_automatic_backups");
    sqlite.exec(`
      INSERT INTO work_item (id, kind, name, status, priority, strategic_importance, created_at) VALUES ('w', 'project', 'Kit', 'active', 'low', 'low', '2026-01-01T00:00:00.000Z');
      INSERT INTO change_event (id, occurred_at, entity_type, entity_id, work_item_id, action, summary, is_significant) VALUES ('c1', '2026-01-01T00:00:00.000Z', 'project', 'w', 'w', 'created', 'Created "Kit"', 1), ('c2', '2026-01-02T00:00:00.000Z', 'project', 'w', 'w', 'renamed', 'Renamed', 0);
      INSERT INTO trend_snapshot (id, taken_on, metrics_version, payload, created_at) VALUES ('t', '2026-01-03', 1, '{}', '2026-01-03T00:00:00.000Z');
    `);
    const rows = (table: string) => sqlite.prepare(`SELECT rowid, * FROM ${table} ORDER BY rowid`).all() as object[];
    const before = { events: rows("change_event"), snapshots: rows("trend_snapshot") };
    applyMigrations(sqlite, MIGRATIONS_DIR);
    expect(rows("change_event")).toEqual(before.events.map((row) => ({ ...row, origin: "person" })));
    expect(rows("trend_snapshot")).toEqual(before.snapshots.map((row) => ({ ...row, origin: "person" })));
    const triggers = (sqlite.prepare(`SELECT name FROM sqlite_master WHERE type = 'trigger'`).all() as { name: string }[]).map((row) => row.name);
    expect(triggers).toEqual(expect.arrayContaining([...EXPECTED_TRIGGERS]));
    expect(() => exportDatabase(sqlite, MIGRATIONS_DIR)).not.toThrow();
  });
});
