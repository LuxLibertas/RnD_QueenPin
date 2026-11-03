import { describe, expect, it } from "vitest";
import { isDatabaseEmpty } from "@/server/data-transfer/tables";
import { changeEvent, trendSnapshot } from "@/server/db/schema";
import { isTrendSnapshotDue, listTrendRecords } from "@/server/queries/trends";
import { seedDatabase } from "@/server/seed/seed";
import { DomainError } from "@/server/services/context";
import { createPerson } from "@/server/services/people";
import { createAllocation } from "@/server/services/resources";
import { saveSettings } from "@/server/services/settings";
import { takeSnapshot, takeSnapshotIfDue } from "@/server/services/trends";
import { createProject } from "@/server/services/work-items";
import { DEFAULT_SETTINGS } from "@/domain/settings";
import { createTestDatabase } from "./helpers";

const TODAY = "2026-11-16";

function fixture() {
  const test = createTestDatabase();
  const pat = createPerson(test.ctx, { name: "Pat", role: "", capacityMfte: 1000 });
  const kit = createProject(test.ctx, { name: "Kit", ownerId: null, priority: "low", strategicImportance: "low" });
  createAllocation(test.ctx, { personId: pat, workItemId: kit, startDate: "2026-01-01", endDate: null, mfte: 500 });
  return { ...test, pat, kit };
}

describe("taking a snapshot", () => {
  it("freezes the figures as they stand, and reads them back", () => {
    const { ctx, db } = fixture();
    takeSnapshot(ctx, TODAY);
    const [record] = listTrendRecords(db);
    expect(record?.takenOn).toBe(TODAY);
    expect(record?.metrics.kpis.teamUtilisationPercent).toBe(50);
  });

  it("isn't changed by what happens later, names included", () => {
    const { ctx, db, sqlite, kit } = fixture();
    takeSnapshot(ctx, TODAY);
    sqlite.prepare(`UPDATE work_item SET name = 'Renamed' WHERE id = ?`).run(kit);
    expect(listTrendRecords(db)[0]?.metrics.work[0]?.name).toBe("Kit");
  });

  it("writes no history entry, because nobody changed anything", () => {
    const { ctx, db } = fixture();
    const before = db.select().from(changeEvent).all().length;
    takeSnapshot(ctx, TODAY);
    expect(db.select().from(changeEvent).all()).toHaveLength(before);
  });

  it("refuses a second one for a day, with a message", () => {
    const { ctx } = fixture();
    takeSnapshot(ctx, TODAY);
    expect(() => takeSnapshot(ctx, TODAY)).toThrow(DomainError);
  });

  it("refuses with nothing to record", () => {
    const { ctx } = createTestDatabase();
    expect(() => takeSnapshot(ctx, TODAY)).toThrow(DomainError);
  });
});

describe("the snapshot on opening the app", () => {
  it("takes one when none exists, then not again until the interval has passed", () => {
    const { ctx, db } = fixture();
    expect(takeSnapshotIfDue(ctx, TODAY)).toBe(true);
    expect(takeSnapshotIfDue(ctx, TODAY)).toBe(false);
    expect(takeSnapshotIfDue(ctx, "2026-11-22")).toBe(false);
    expect(takeSnapshotIfDue(ctx, "2026-11-23")).toBe(true);
    expect(db.select().from(trendSnapshot).all()).toHaveLength(2);
  });

  it("follows the interval in Settings", () => {
    const { ctx, db } = fixture();
    saveSettings(ctx, { ...DEFAULT_SETTINGS, snapshotIntervalDays: 2 });
    takeSnapshotIfDue(ctx, TODAY);
    expect(isTrendSnapshotDue(db, "2026-11-17")).toBe(false);
    expect(isTrendSnapshotDue(db, "2026-11-18")).toBe(true);
  });

  it("agrees with the check the layout makes", () => {
    const { ctx, db } = fixture();
    expect(isTrendSnapshotDue(db, TODAY)).toBe(true);
    takeSnapshotIfDue(ctx, TODAY);
    expect(isTrendSnapshotDue(db, TODAY)).toBe(false);
  });

  it("leaves an empty database empty, because an import needs that", () => {
    const { ctx, db, sqlite } = createTestDatabase();
    expect(isTrendSnapshotDue(db, TODAY)).toBe(false);
    expect(takeSnapshotIfDue(ctx, TODAY)).toBe(false);
    expect(isDatabaseEmpty(sqlite)).toBe(true);
  });
});

describe("reading snapshots back", () => {
  it("refuses a payload that isn't what it should be, rather than showing nonsense", () => {
    const { sqlite, db } = createTestDatabase();
    sqlite.prepare(`INSERT INTO trend_snapshot (id, taken_on, metrics_version, payload, created_at) VALUES ('a', ?, 1, '{"kpis":{}}', ?)`).run(TODAY, "2026-11-16T09:00:00.000Z");
    expect(() => listTrendRecords(db)).toThrow();
  });

  it("refuses a version it can't read", () => {
    const { sqlite, db } = createTestDatabase();
    sqlite.prepare(`INSERT INTO trend_snapshot (id, taken_on, metrics_version, payload, created_at) VALUES ('a', ?, 99, '{}', ?)`).run(TODAY, "2026-11-16T09:00:00.000Z");
    expect(() => listTrendRecords(db)).toThrow(/version 99/);
  });
});

describe("the database's own rules, against direct SQL", () => {
  it("refuses a payload that isn't JSON, an impossible date, and a second one for a day", () => {
    const { sqlite } = createTestDatabase();
    const insert = sqlite.prepare(`INSERT INTO trend_snapshot (id, taken_on, metrics_version, payload, created_at) VALUES (?, ?, 1, ?, '2026-11-16T09:00:00.000Z')`);
    expect(() => insert.run("a", TODAY, "not json")).toThrow(/CHECK/);
    expect(() => insert.run("b", "2026-02-30", "{}")).toThrow(/CHECK/);
    insert.run("c", TODAY, "{}");
    expect(() => insert.run("d", TODAY, "{}")).toThrow(/cannot be replaced/);
  });
});

describe("the seed", () => {
  it("has a run of snapshots ending on its anchor, so a seeded app isn't due one", () => {
    const { db } = createTestDatabase();
    seedDatabase(db, TODAY);
    const records = listTrendRecords(db);
    expect(records.length).toBeGreaterThan(2);
    expect(records.at(-1)?.takenOn).toBe(TODAY);
    expect(isTrendSnapshotDue(db, TODAY)).toBe(false);
  });
});
