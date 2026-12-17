import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { backupDatabase, InvalidDataFileError, listBackups, migrateWithBackup, restoreDatabase, validateDatabaseFile } from "@/server/data-transfer/backup";
import { exportDatabase, ImportRejectedError, importIntoEmptyDatabase, parseExport, serialiseExport } from "@/server/data-transfer/export-import";
import { isDatabaseEmpty } from "@/server/data-transfer/tables";
import { createDatabase, openSqlite, type Sqlite } from "@/server/db/client";
import { applyMigrations, pendingMigrations } from "@/server/db/migrate";
import { settings } from "@/server/db/schema";
import { getSettings } from "@/server/queries/settings";
import { seedDatabase } from "@/server/seed/seed";
import { closeAfterTest, createTempDir, MIGRATIONS_DIR } from "./helpers";

const ANCHOR = "2026-11-02";

function newFileDatabase(dir: string, name = "rnd.sqlite"): { sqlite: Sqlite; dbPath: string } {
  const dbPath = path.join(dir, name);
  const sqlite = closeAfterTest(openSqlite(dbPath));
  applyMigrations(sqlite, MIGRATIONS_DIR);
  return { sqlite, dbPath };
}

function options(dir: string, dbPath: string, closeCurrent: () => void = () => {}) {
  return { dbPath, backupDir: path.join(dir, "backups"), migrationsDir: MIGRATIONS_DIR, closeCurrent };
}

function tablesOnly(file: ReturnType<typeof exportDatabase>): string {
  return JSON.stringify(file.tables);
}

function schemaDump(sqlite: Sqlite): unknown[] {
  return sqlite.prepare(`SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name`).all();
}

describe("export → wipe → import", () => {
  it("reproduces identical data and an identical schema", () => {
    const dir = createTempDir();
    const { sqlite, dbPath } = newFileDatabase(dir);
    seedDatabase(createDatabase(sqlite), ANCHOR);
    const before = exportDatabase(sqlite, MIGRATIONS_DIR);
    const schemaBefore = schemaDump(sqlite);
    sqlite.close();

    fs.rmSync(dbPath);
    const fresh = openSqlite(dbPath);
    applyMigrations(fresh, MIGRATIONS_DIR);
    fresh.close();

    importIntoEmptyDatabase(parseExport(serialiseExport(before)), options(dir, dbPath));

    const reopened = closeAfterTest(openSqlite(dbPath));
    const after = exportDatabase(reopened, MIGRATIONS_DIR);
    expect(tablesOnly(after)).toBe(tablesOnly(before));
    expect(schemaDump(reopened)).toEqual(schemaBefore);
    expect(reopened.pragma("foreign_key_check")).toEqual([]);
  });

  it("is byte-stable when serialised, apart from the export time", () => {
    const dir = createTempDir();
    const { sqlite, dbPath } = newFileDatabase(dir);
    seedDatabase(createDatabase(sqlite), ANCHOR);
    const first = exportDatabase(sqlite, MIGRATIONS_DIR);
    sqlite.close();
    fs.rmSync(dbPath);
    importIntoEmptyDatabase(first, options(dir, dbPath));
    const reopened = closeAfterTest(openSqlite(dbPath));
    const second = exportDatabase(reopened, MIGRATIONS_DIR);
    expect(serialiseExport({ ...second, exportedAt: "x" })).toBe(serialiseExport({ ...first, exportedAt: "x" }));
  });

  /** Read straight from SQLite, so a bug in the export's own table listing can't hide from these tests. */
  function allUserTables(sqlite: Sqlite): string[] {
    const rows = sqlite.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`).all() as { name: string }[];
    return rows.map((row) => row.name).sort();
  }

  it("covers every table except migration tracking", () => {
    const dir = createTempDir();
    const { sqlite } = newFileDatabase(dir);
    const exported = exportDatabase(sqlite, MIGRATIONS_DIR);
    const expected = allUserTables(sqlite).filter((table) => table !== "__migrations");
    expect(Object.keys(exported.tables).sort()).toEqual(expected);
    expect(expected.length).toBeGreaterThanOrEqual(30);
  });

  it("exports every row of every table", () => {
    const dir = createTempDir();
    const { sqlite } = newFileDatabase(dir);
    seedDatabase(createDatabase(sqlite), ANCHOR);
    const exported = exportDatabase(sqlite, MIGRATIONS_DIR);
    for (const table of allUserTables(sqlite).filter((name) => name !== "__migrations")) {
      const { count } = sqlite.prepare(`SELECT COUNT(*) AS count FROM "${table}"`).get() as { count: number };
      expect(exported.tables[table]?.length, table).toBe(count);
    }
  });

  it("populates every table in the seed except settings, so the round trip truly covers them", () => {
    const dir = createTempDir();
    const { sqlite } = newFileDatabase(dir);
    seedDatabase(createDatabase(sqlite), ANCHOR);
    const empty = allUserTables(sqlite)
      .filter((table) => table !== "__migrations")
      .filter((table) => !sqlite.prepare(`SELECT 1 FROM "${table}" LIMIT 1`).get());
    expect(empty).toEqual(["settings"]);
  });

  it("keeps decimals and a saved settings row exact", () => {
    const dir = createTempDir();
    const { sqlite, dbPath } = newFileDatabase(dir);
    createDatabase(sqlite)
      .insert(settings)
      .values({
        id: 1,
        capacityDisplay: "hours_per_week",
        standardHoursPerWeek: 37.5,
        milestoneLookaheadDays: 14,
        gateLookaheadDays: 21,
        staleAfterDays: 45,
        maxSimultaneousPriorities: 2,
        overAllocationTolerancePercent: 0.1,
        criticalRiskScore: 12,
        backupDir: "D:\\backups",
      })
      .run();
    const before = exportDatabase(sqlite, MIGRATIONS_DIR);
    sqlite.close();
    fs.rmSync(dbPath);
    importIntoEmptyDatabase(before, options(dir, dbPath));
    const reopened = closeAfterTest(openSqlite(dbPath));
    expect(exportDatabase(reopened, MIGRATIONS_DIR).tables.settings).toEqual(before.tables.settings);
    expect((before.tables.settings?.[0] as { over_allocation_tolerance_percent: number }).over_allocation_tolerance_percent).toBe(0.1);
  });

  it("round-trips an empty database", () => {
    const dir = createTempDir();
    const { sqlite, dbPath } = newFileDatabase(dir);
    const before = exportDatabase(sqlite, MIGRATIONS_DIR);
    sqlite.close();
    importIntoEmptyDatabase(before, options(dir, dbPath));
    const reopened = closeAfterTest(openSqlite(dbPath));
    expect(isDatabaseEmpty(reopened)).toBe(true);
  });

  it("imports an export from an older schema, then migrates it forward", () => {
    const dir = createTempDir();
    // An export taken before the triggers migration: the initial schema only.
    const older = closeAfterTest(openSqlite(path.join(dir, "older.sqlite")));
    applyMigrations(older, MIGRATIONS_DIR, "0000_initial_schema");
    older.prepare(`INSERT INTO person (id, name, capacity_mfte, created_at) VALUES ('p1', 'Old', 1000, '2020-01-01T00:00:00.000Z')`).run();
    const exported = exportDatabase(older, MIGRATIONS_DIR);
    expect(exported.schemaVersion).toBe("0000_initial_schema");

    const dbPath = path.join(dir, "rnd.sqlite");
    importIntoEmptyDatabase(exported, options(dir, dbPath));
    const reopened = closeAfterTest(openSqlite(dbPath));
    expect(pendingMigrations(reopened, MIGRATIONS_DIR)).toEqual([]);
    expect(reopened.prepare(`SELECT name FROM person`).get()).toEqual({ name: "Old" });
    expect(() => reopened.prepare(`DELETE FROM person`).run()).toThrow(/cannot be deleted/);
  });
});

describe("upgrading older data", () => {
  it("gives a settings row saved before the Phase 1 columns their defaults, keeping what was saved", () => {
    const dir = createTempDir();
    const older = closeAfterTest(openSqlite(path.join(dir, "older.sqlite")));
    applyMigrations(older, MIGRATIONS_DIR, "0001_history_triggers");
    older
      .prepare(
        `INSERT INTO settings (id, capacity_display, standard_hours_per_week, milestone_lookahead_days, gate_lookahead_days, stale_after_days, max_simultaneous_priorities, over_allocation_tolerance_percent, critical_risk_score)
         VALUES (1, 'hours_per_week', 37.5, 14, 21, 45, 2, 5, 12)`,
      )
      .run();
    const exported = exportDatabase(older, MIGRATIONS_DIR);

    const dbPath = path.join(dir, "rnd.sqlite");
    importIntoEmptyDatabase(exported, options(dir, dbPath));
    const upgraded = closeAfterTest(openSqlite(dbPath));
    expect(getSettings(createDatabase(upgraded))).toMatchObject({
      capacityDisplay: "hours_per_week",
      standardHoursPerWeek: 37.5,
      gateLookaheadDays: 21,
      utilisationWindowDays: 28,
      hotspotMinEvents: 3,
      hotspotWindowDays: 7,
    });
  });

  it("migrates a saved settings row in place to the automatic backup columns, keeping what was saved", () => {
    const dir = createTempDir();
    const sqlite = closeAfterTest(openSqlite(path.join(dir, "rnd.sqlite")));
    applyMigrations(sqlite, MIGRATIONS_DIR, "0011_finance_history");
    sqlite
      .prepare(
        `INSERT INTO settings (id, capacity_display, standard_hours_per_week, milestone_lookahead_days, gate_lookahead_days, stale_after_days, max_simultaneous_priorities, over_allocation_tolerance_percent, critical_risk_score, backup_dir, currency, budget_tolerance_percent)
         VALUES (1, 'fte_percent', 40, 30, 30, 30, 3, 0, 15, 'D:\\Backups', 'EUR', 8)`,
      )
      .run();

    applyMigrations(sqlite, MIGRATIONS_DIR);

    expect(getSettings(createDatabase(sqlite))).toMatchObject({
      backupDir: "D:\\Backups",
      currency: "EUR",
      budgetTolerancePercent: 8,
      autoBackupIntervalDays: 1,
      autoBackupsKept: 14,
    });
    expect(() => sqlite.prepare(`UPDATE settings SET auto_backups_kept = 0`).run()).toThrow(/CHECK constraint failed/);
    expect(() => sqlite.prepare(`UPDATE settings SET auto_backup_interval_days = -1`).run()).toThrow(/CHECK constraint failed/);
  });
});

describe("import safety", () => {
  it("refuses a database that already holds data, and leaves it untouched", () => {
    const dir = createTempDir();
    const { sqlite, dbPath } = newFileDatabase(dir);
    seedDatabase(createDatabase(sqlite), ANCHOR);
    const exported = exportDatabase(sqlite, MIGRATIONS_DIR);
    expect(() => importIntoEmptyDatabase(exported, options(dir, dbPath))).toThrow(ImportRejectedError);
    expect(tablesOnly(exportDatabase(sqlite, MIGRATIONS_DIR))).toBe(tablesOnly(exported));
  });

  it.each([
    ["invalid JSON", "{not json"],
    ["the wrong format", JSON.stringify({ format: "other", formatVersion: 1, schemaVersion: "x", exportedAt: "x", tables: {} })],
    ["non-scalar values", JSON.stringify({ format: "rnd-portfolio-export", formatVersion: 1, schemaVersion: "x", exportedAt: "x", tables: { person: [{ id: { a: 1 } }] } })],
  ])("rejects %s", (_label, text) => {
    expect(() => parseExport(text)).toThrow(ImportRejectedError);
  });

  function exportWith(mutate: (tables: ReturnType<typeof exportDatabase>["tables"]) => void) {
    const dir = createTempDir();
    const source = closeAfterTest(openSqlite(path.join(dir, "source.sqlite")));
    applyMigrations(source, MIGRATIONS_DIR);
    seedDatabase(createDatabase(source), ANCHOR);
    const exported = exportDatabase(source, MIGRATIONS_DIR);
    mutate(exported.tables);
    return { dir, exported, dbPath: path.join(dir, "rnd.sqlite") };
  }

  it("rejects a newer schema", () => {
    const { dir, exported, dbPath } = exportWith(() => {});
    expect(() => importIntoEmptyDatabase({ ...exported, schemaVersion: "9999_future" }, options(dir, dbPath))).toThrow(/newer version/);
  });

  it("rejects an unknown table, without using its name in any SQL", () => {
    const { dir, exported, dbPath } = exportWith((tables) => {
      tables['person"; DROP TABLE person; --'] = [];
    });
    expect(() => importIntoEmptyDatabase(exported, options(dir, dbPath))).toThrow(/doesn't match schema/);
  });

  it("rejects a missing table", () => {
    const { dir, exported, dbPath } = exportWith((tables) => {
      delete tables.gate_decision;
    });
    expect(() => importIntoEmptyDatabase(exported, options(dir, dbPath))).toThrow(/gate_decision/);
  });

  it("rejects a row with unknown columns", () => {
    const { dir, exported, dbPath } = exportWith((tables) => {
      (tables.person as Record<string, unknown>[])[0] = { evil: 1 };
    });
    expect(() => importIntoEmptyDatabase(exported, options(dir, dbPath))).toThrow(/doesn't match its columns/);
  });

  it("rejects a broken foreign key, and rolls everything back", () => {
    const { dir, exported, dbPath } = exportWith((tables) => {
      (tables.milestone as Record<string, unknown>[])[0]!.work_item_id = "missing";
    });
    expect(() => importIntoEmptyDatabase(exported, options(dir, dbPath))).toThrow(ImportRejectedError);
    expect(fs.existsSync(dbPath)).toBe(false);
    expect(fs.existsSync(`${dbPath}.importing`)).toBe(false);
  });

  it("rejects data that breaks a CHECK rule", () => {
    const { dir, exported, dbPath } = exportWith((tables) => {
      (tables.milestone as Record<string, unknown>[])[0]!.baseline_date = "2026-02-30";
    });
    expect(() => importIntoEmptyDatabase(exported, options(dir, dbPath))).toThrow(ImportRejectedError);
  });

  it("leaves an empty current database in place when an import fails", () => {
    const { dir, exported, dbPath } = exportWith((tables) => {
      (tables.milestone as Record<string, unknown>[])[0]!.work_item_id = "missing";
    });
    const current = openSqlite(dbPath);
    applyMigrations(current, MIGRATIONS_DIR);
    current.close();
    expect(() => importIntoEmptyDatabase(exported, options(dir, dbPath))).toThrow(ImportRejectedError);
    const reopened = closeAfterTest(openSqlite(dbPath));
    expect(isDatabaseEmpty(reopened)).toBe(true);
    expect(pendingMigrations(reopened, MIGRATIONS_DIR)).toEqual([]);
  });

  it("closes the app's connection only after every check has passed", () => {
    const { dir, exported, dbPath } = exportWith((tables) => {
      (tables.milestone as Record<string, unknown>[])[0]!.work_item_id = "missing";
    });
    let closed = false;
    expect(() => importIntoEmptyDatabase(exported, options(dir, dbPath, () => { closed = true; }))).toThrow(ImportRejectedError);
    expect(closed).toBe(false);
  });
});

describe("backup", () => {
  it("writes a complete, valid copy, and listing finds it", async () => {
    const dir = createTempDir();
    const { sqlite } = newFileDatabase(dir);
    seedDatabase(createDatabase(sqlite), ANCHOR);
    const backupDir = path.join(dir, "backups");
    const backupPath = await backupDatabase(sqlite, backupDir, "manual");
    expect(() => validateDatabaseFile(backupPath, MIGRATIONS_DIR)).not.toThrow();
    const copy = closeAfterTest(openSqlite(backupPath));
    expect(tablesOnly(exportDatabase(copy, MIGRATIONS_DIR))).toBe(tablesOnly(exportDatabase(sqlite, MIGRATIONS_DIR)));
    expect(listBackups(backupDir).map((backup) => backup.filePath)).toEqual([backupPath]);
  });

  it("never overwrites: two backups in the same second get different names", async () => {
    const dir = createTempDir();
    const { sqlite } = newFileDatabase(dir);
    const backupDir = path.join(dir, "backups");
    const first = await backupDatabase(sqlite, backupDir, "manual");
    const second = await backupDatabase(sqlite, backupDir, "manual");
    expect(first).not.toBe(second);
    expect(fs.existsSync(first) && fs.existsSync(second)).toBe(true);
  });

  it("lists nothing for a missing directory, rather than failing", () => {
    expect(listBackups(path.join(createTempDir(), "none"))).toEqual([]);
  });
});

describe("restore", () => {
  it("brings the data back, after taking a safety backup of the current state", async () => {
    const dir = createTempDir();
    const { sqlite, dbPath } = newFileDatabase(dir);
    seedDatabase(createDatabase(sqlite), ANCHOR);
    const original = tablesOnly(exportDatabase(sqlite, MIGRATIONS_DIR));
    const backupPath = await backupDatabase(sqlite, path.join(dir, "backups"), "manual");

    sqlite.prepare(`UPDATE person SET name = 'Changed after backup'`).run();
    const changed = tablesOnly(exportDatabase(sqlite, MIGRATIONS_DIR));
    expect(changed).not.toBe(original);

    const { safetyBackupPath } = await restoreDatabase(backupPath, options(dir, dbPath, () => sqlite.close()));

    const restored = closeAfterTest(openSqlite(dbPath));
    expect(tablesOnly(exportDatabase(restored, MIGRATIONS_DIR))).toBe(original);
    const safety = closeAfterTest(openSqlite(safetyBackupPath as string));
    expect(tablesOnly(exportDatabase(safety, MIGRATIONS_DIR))).toBe(changed);
    expect(fs.existsSync(backupPath)).toBe(true);
  });

  it("restores from an older schema and migrates it forward", async () => {
    const dir = createTempDir();
    const { sqlite, dbPath } = newFileDatabase(dir);
    const older = closeAfterTest(openSqlite(path.join(dir, "older.sqlite")));
    applyMigrations(older, MIGRATIONS_DIR, "0000_initial_schema");
    older.close();
    await restoreDatabase(path.join(dir, "older.sqlite"), options(dir, dbPath, () => sqlite.close()));
    const restored = closeAfterTest(openSqlite(dbPath));
    expect(pendingMigrations(restored, MIGRATIONS_DIR)).toEqual([]);
  });

  it("leaves the live database alone when the file can't be brought up to date", async () => {
    const dir = createTempDir();
    const { sqlite, dbPath } = newFileDatabase(dir);
    seedDatabase(createDatabase(sqlite), ANCHOR);
    const original = tablesOnly(exportDatabase(sqlite, MIGRATIONS_DIR));
    const { sqlite: source, dbPath: sourcePath } = newFileDatabase(dir, "source.sqlite");
    source.close();

    const brokenDir = path.join(dir, "broken-migrations");
    fs.cpSync(MIGRATIONS_DIR, brokenDir, { recursive: true });
    fs.writeFileSync(path.join(brokenDir, "9999_broken.sql"), "THIS IS NOT SQL;");
    const journalPath = path.join(brokenDir, "meta", "_journal.json");
    const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as { entries: { tag: string }[] };
    journal.entries.push({ tag: "9999_broken" });
    fs.writeFileSync(journalPath, JSON.stringify(journal));

    let closedCurrent = false;
    await expect(
      restoreDatabase(sourcePath, {
        ...options(dir, dbPath),
        migrationsDir: brokenDir,
        closeCurrent: () => {
          closedCurrent = true;
        },
      }),
    ).rejects.toThrow();

    expect(closedCurrent).toBe(false);
    expect(fs.existsSync(`${dbPath}.restoring`)).toBe(false);
    expect(tablesOnly(exportDatabase(sqlite, MIGRATIONS_DIR))).toBe(original);
  });

  it("restores when no current database exists", async () => {
    const dir = createTempDir();
    const { sqlite, dbPath: sourcePath } = newFileDatabase(dir, "source.sqlite");
    sqlite.close();
    const dbPath = path.join(dir, "rnd.sqlite");
    const { safetyBackupPath } = await restoreDatabase(sourcePath, options(dir, dbPath));
    expect(safetyBackupPath).toBeNull();
    expect(fs.existsSync(dbPath)).toBe(true);
  });

  describe.each([
    ["a file that isn't a database", (file: string) => fs.writeFileSync(file, "this is not a database, just a text file with enough bytes to read a header from. ".repeat(20))],
    ["a truncated database", (file: string) => {
      const source = openSqlite(`${file}.source`);
      applyMigrations(source, MIGRATIONS_DIR);
      seedDatabase(createDatabase(source), ANCHOR);
      source.close();
      const bytes = fs.readFileSync(`${file}.source`);
      fs.writeFileSync(file, bytes.subarray(0, Math.floor(bytes.length / 2)));
    }],
    ["a SQLite database from another app", (file: string) => {
      const other = openSqlite(file);
      other.exec(`CREATE TABLE something_else (id INTEGER)`);
      other.close();
    }],
    ["a database from a newer app version", (file: string) => {
      const newer = openSqlite(file);
      applyMigrations(newer, MIGRATIONS_DIR);
      newer.prepare(`INSERT INTO __migrations (tag, applied_at) VALUES ('9999_future', 'x')`).run();
      newer.close();
    }],
  ])("given %s", (_label, createBadFile) => {
    it("refuses it and leaves the current database open and unchanged", async () => {
      const dir = createTempDir();
      const { sqlite, dbPath } = newFileDatabase(dir);
      seedDatabase(createDatabase(sqlite), ANCHOR);
      const original = tablesOnly(exportDatabase(sqlite, MIGRATIONS_DIR));
      const bad = path.join(dir, "bad.sqlite");
      createBadFile(bad);

      await expect(restoreDatabase(bad, options(dir, dbPath, () => sqlite.close()))).rejects.toThrow(InvalidDataFileError);

      expect(sqlite.open).toBe(true);
      expect(tablesOnly(exportDatabase(sqlite, MIGRATIONS_DIR))).toBe(original);
      expect(fs.existsSync(`${dbPath}.restoring`)).toBe(false);
    });
  });
});

describe("migrations", () => {
  it("applies in order, records each one, and is idempotent", () => {
    const sqlite = closeAfterTest(openSqlite(":memory:"));
    const first = applyMigrations(sqlite, MIGRATIONS_DIR);
    expect(first.length).toBeGreaterThanOrEqual(2);
    expect(applyMigrations(sqlite, MIGRATIONS_DIR)).toEqual([]);
    expect(sqlite.pragma("foreign_keys", { simple: true })).toBe(1);
  });

  it("stops at a named migration when asked", () => {
    const sqlite = closeAfterTest(openSqlite(":memory:"));
    expect(applyMigrations(sqlite, MIGRATIONS_DIR, "0000_initial_schema")).toEqual(["0000_initial_schema"]);
    expect(pendingMigrations(sqlite, MIGRATIONS_DIR)).not.toEqual([]);
  });

  it("refuses a database from a newer version of the app", () => {
    const sqlite = closeAfterTest(openSqlite(":memory:"));
    applyMigrations(sqlite, MIGRATIONS_DIR);
    sqlite.prepare(`INSERT INTO __migrations (tag, applied_at) VALUES ('9999_future', 'x')`).run();
    expect(() => pendingMigrations(sqlite, MIGRATIONS_DIR)).toThrow(/newer version/);
  });

  it("backs up a database holding data before migrating it, but not an empty one", async () => {
    const dir = createTempDir();
    const backupDir = path.join(dir, "backups");

    const emptyDb = closeAfterTest(openSqlite(path.join(dir, "empty.sqlite")));
    applyMigrations(emptyDb, MIGRATIONS_DIR, "0000_initial_schema");
    const emptyResult = await migrateWithBackup(emptyDb, { migrationsDir: MIGRATIONS_DIR, backupDir });
    expect(emptyResult.backupPath).toBeNull();

    const full = closeAfterTest(openSqlite(path.join(dir, "full.sqlite")));
    applyMigrations(full, MIGRATIONS_DIR, "0000_initial_schema");
    full.prepare(`INSERT INTO person (id, name, capacity_mfte, created_at) VALUES ('p1', 'X', 1000, '2026-01-01T00:00:00.000Z')`).run();
    const fullResult = await migrateWithBackup(full, { migrationsDir: MIGRATIONS_DIR, backupDir });
    expect(fullResult.backupPath).not.toBeNull();
    expect(fs.existsSync(fullResult.backupPath as string)).toBe(true);
    expect(fullResult.applied).toContain("0001_history_triggers");
  });

  it("does nothing, and takes no backup, when already up to date", async () => {
    const dir = createTempDir();
    const { sqlite } = newFileDatabase(dir);
    seedDatabase(createDatabase(sqlite), ANCHOR);
    const result = await migrateWithBackup(sqlite, { migrationsDir: MIGRATIONS_DIR, backupDir: path.join(dir, "backups") });
    expect(result).toEqual({ applied: [], backupPath: null });
  });
});
