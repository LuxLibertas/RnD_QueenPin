// Replacing the database file: only a file with this app's own structure gets in, what was checked is what's installed,
// and nothing written by either program goes missing on the way.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InvalidDataFileError, restoreDatabase } from "@/server/data-transfer/backup";
import { importIntoEmptyDatabase, exportDatabase } from "@/server/data-transfer/export-import";
import { closeConnection, openSqlite, type Sqlite } from "@/server/db/client";
import { applyMigrations } from "@/server/db/migrate";
import { isBeingReplaced, REPLACE_LOCK_SUFFIX } from "@/server/db/replace-lock";
import { schemaDifferences } from "@/server/db/schema-check";
import { getDatabaseStatus } from "@/server/queries/overview";
import { closeAfterTest, createTempDir, createTestDatabase, MIGRATIONS_DIR } from "./helpers";

vi.mock("next/cache", () => ({ revalidatePath: () => {} }));

function databaseFile(dir: string, name: string, change: (sqlite: Sqlite) => void = () => {}, upTo?: string): string {
  const file = path.join(dir, name);
  const sqlite = openSqlite(file);
  applyMigrations(sqlite, MIGRATIONS_DIR, upTo);
  change(sqlite);
  sqlite.close();
  return file;
}

const addPerson = (sqlite: Sqlite, name: string) =>
  sqlite.prepare(`INSERT INTO person (id, name, capacity_mfte, created_at) VALUES (lower(hex(randomblob(8))), ?, 1000, '2026-01-01T00:00:00.000Z')`).run(name);

function people(file: string): string[] {
  const sqlite = closeAfterTest(openSqlite(file));
  return (sqlite.prepare(`SELECT name FROM person ORDER BY name`).all() as { name: string }[]).map((row) => row.name);
}

function setup() {
  const dir = createTempDir();
  const dbPath = databaseFile(dir, "rnd.sqlite", (sqlite) => addPerson(sqlite, "Live"));
  const options = { dbPath, backupDir: path.join(dir, "backups"), migrationsDir: MIGRATIONS_DIR, closeCurrent: () => {} };
  return { dir, dbPath, options };
}

const leftovers = (dir: string) => fs.readdirSync(dir).filter((name) => /restoring|importing|upload|replacing/.test(name));

describe("a file whose structure isn't this app's", () => {
  it.each([
    ["a missing trigger", "DROP TRIGGER gate_decision_no_update", /missing trigger gate_decision_no_update/],
    ["an added trigger", "CREATE TRIGGER sneaky AFTER INSERT ON person BEGIN UPDATE person SET notes = 'x'; END", /unexpected trigger sneaky/],
    ["an added view", "CREATE VIEW sneaky AS SELECT * FROM person", /unexpected view sneaky/],
    ["a trigger that does nothing", "DROP TRIGGER gate_decision_no_update; CREATE TRIGGER gate_decision_no_update BEFORE UPDATE ON gate_decision BEGIN SELECT 1; END", /changed trigger gate_decision_no_update/],
    ["a missing index", "DROP INDEX allocation_real_plan_unique", /missing index/],
    ["an added table", "CREATE TABLE extra (id TEXT)", /unexpected table extra/],
  ])("is refused with %s, and the live database stays", async (_label, sql, message) => {
    const { dir, dbPath, options } = setup();
    const source = databaseFile(dir, "source.sqlite", (sqlite) => sqlite.exec(sql));
    const attempt = restoreDatabase(source, options);
    await expect(attempt).rejects.toThrow(InvalidDataFileError);
    await expect(attempt).rejects.toThrow(message);
    expect(people(dbPath)).toEqual(["Live"]);
    expect(leftovers(dir)).toEqual([]);
  });

  it("is checked against its own version, so a clean older backup still restores", async () => {
    const { dir, dbPath, options } = setup();
    const source = databaseFile(dir, "source.sqlite", (sqlite) => addPerson(sqlite, "Older"), "0005_scenario_lifecycle");
    await restoreDatabase(source, options);
    expect(people(dbPath)).toEqual(["Older"]);
  });

  it("isn't judged by its line endings, which differ between a Git checkout on Windows and the release ZIP", () => {
    const dir = createTempDir();
    const crlf = path.join(dir, "migrations");
    fs.cpSync(MIGRATIONS_DIR, crlf, { recursive: true });
    for (const name of fs.readdirSync(crlf).filter((file) => file.endsWith(".sql"))) {
      const file = path.join(crlf, name);
      fs.writeFileSync(file, fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n").replaceAll("\n", "\r\n"));
    }
    const sqlite = closeAfterTest(openSqlite(":memory:"));
    applyMigrations(sqlite, crlf);
    expect(schemaDifferences(sqlite, MIGRATIONS_DIR)).toEqual([]);
  });

  it("is reported by the database status when it's the live one", () => {
    const { sqlite } = createTestDatabase();
    expect(getDatabaseStatus(sqlite, ":memory:").schemaDifferences).toEqual([]);
    sqlite.exec("DROP TRIGGER gate_decision_no_update");
    expect(getDatabaseStatus(sqlite, ":memory:").schemaDifferences).toEqual(["missing trigger gate_decision_no_update"]);
  });
});

describe("every connection", () => {
  it("doesn't trust functions named in the file's own schema", () => {
    expect(createTestDatabase().sqlite.pragma("trusted_schema", { simple: true })).toBe(0);
  });
});

describe("what's installed", () => {
  it("is the copy that was checked, even if the source changes meanwhile", async () => {
    const { dir, dbPath, options } = setup();
    const source = databaseFile(dir, "source.sqlite", (sqlite) => addPerson(sqlite, "Checked"));
    const other = databaseFile(dir, "other.sqlite", (sqlite) => sqlite.exec("DROP TRIGGER gate_decision_no_update"));
    const restoring = restoreDatabase(source, options);
    fs.copyFileSync(other, source);
    await restoring;
    expect(people(dbPath)).toEqual(["Checked"]);
    expect(schemaDifferences(closeAfterTest(openSqlite(dbPath)), MIGRATIONS_DIR)).toEqual([]);
  });

  it("is each person's own file when two uploads arrive together", async () => {
    const { dir, dbPath } = setup();
    const previous = process.env.RND_DB_PATH;
    process.env.RND_DB_PATH = dbPath;
    try {
      const { restoreUploadedFile } = await import("@/app/settings/actions");
      const upload = (name: string) => {
        const formData = new FormData();
        formData.set("file", new File([fs.readFileSync(databaseFile(dir, `${name}.sqlite`, (sqlite) => addPerson(sqlite, name)))], `${name}.sqlite`));
        return restoreUploadedFile({ status: "idle" }, formData);
      };
      const results = await Promise.all([upload("First"), upload("Second")]);
      expect(results.map((result) => result.status)).toEqual(["success", "success"]);
      const safetyCopies = fs.readdirSync(path.join(dir, "backups")).flatMap((name) => people(path.join(dir, "backups", name)));
      expect([...safetyCopies, ...people(dbPath)].sort()).toEqual(["First", "Live", "Second"]);
      expect(leftovers(dir)).toEqual([]);
    } finally {
      closeConnection();
      if (previous === undefined) delete process.env.RND_DB_PATH;
      else process.env.RND_DB_PATH = previous;
    }
  });
});

describe("the safety copy", () => {
  it("holds everything saved up to the moment of the swap", async () => {
    const { dir, options, dbPath } = setup();
    const source = databaseFile(dir, "source.sqlite");
    const live = closeAfterTest(openSqlite(dbPath));
    let written = 1;
    let swapped = false;
    const keepWriting = () => {
      if (swapped) return;
      addPerson(live, `Written ${written}`);
      written += 1;
      setImmediate(keepWriting);
    };
    const restoring = restoreDatabase(source, { ...options, closeCurrent: () => { swapped = true; live.close(); } });
    keepWriting();
    const { safetyBackupPath } = await restoring;
    expect(written).toBeGreaterThan(1);
    expect(people(safetyBackupPath as string)).toHaveLength(written);
  });
});

describe("the replace lock", () => {
  const lockOf = (dbPath: string) => `${dbPath}${REPLACE_LOCK_SUFFIX}`;

  it("is held while the file is swapped, and let go afterwards", async () => {
    const { dir, options, dbPath } = setup();
    const source = databaseFile(dir, "source.sqlite");
    let during = false;
    await restoreDatabase(source, { ...options, closeCurrent: () => { during = isBeingReplaced(dbPath); } });
    expect(during).toBe(true);
    expect(isBeingReplaced(dbPath)).toBe(false);
  });

  it("is let go when the swap fails", async () => {
    const { dir, options, dbPath } = setup();
    const source = databaseFile(dir, "source.sqlite");
    await expect(restoreDatabase(source, { ...options, closeCurrent: () => { throw new Error("no"); } })).rejects.toThrow("no");
    expect(isBeingReplaced(dbPath)).toBe(false);
    expect(leftovers(dir)).toEqual([]);
    expect(people(dbPath)).toEqual(["Live"]);
  });

  it("left by a program that has since stopped is ignored and replaced", async () => {
    const { dir, options, dbPath } = setup();
    const stopped = spawnSync(process.execPath, ["-e", ""]).pid;
    fs.writeFileSync(lockOf(dbPath), JSON.stringify({ pid: stopped }));
    expect(isBeingReplaced(dbPath)).toBe(false);
    await restoreDatabase(databaseFile(dir, "source.sqlite"), options);
    expect(people(dbPath)).toEqual([]);
  });

  it("left long ago is ignored even if its process number is in use again", () => {
    const { dbPath } = setup();
    fs.writeFileSync(lockOf(dbPath), JSON.stringify({ pid: process.pid }));
    expect(isBeingReplaced(dbPath)).toBe(true);
    const old = new Date(Date.now() - 60 * 60 * 1000);
    fs.utimesSync(lockOf(dbPath), old, old);
    expect(isBeingReplaced(dbPath)).toBe(false);
  });

  it("held by another running program refuses the restore, and leaves both alone", async () => {
    const { dir, options, dbPath } = setup();
    fs.writeFileSync(lockOf(dbPath), JSON.stringify({ pid: process.ppid }));
    await expect(restoreDatabase(databaseFile(dir, "source.sqlite"), options)).rejects.toThrow(/already being replaced/);
    expect(fs.existsSync(lockOf(dbPath))).toBe(true);
    expect(people(dbPath)).toEqual(["Live"]);
  });

  it("covers an import, which checks again that the database is empty just before the swap", () => {
    const dir = createTempDir();
    const dbPath = databaseFile(dir, "rnd.sqlite");
    const { sqlite } = createTestDatabase();
    let during = false;
    const options = { dbPath, backupDir: path.join(dir, "backups"), migrationsDir: MIGRATIONS_DIR, closeCurrent: () => { during = isBeingReplaced(dbPath); } };
    importIntoEmptyDatabase(exportDatabase(sqlite, MIGRATIONS_DIR), options);
    expect(during).toBe(true);
    expect(leftovers(dir)).toEqual([]);
  });
});

describe("another program using the file", () => {
  const holders: ReturnType<typeof spawn>[] = [];
  afterEach(() => {
    while (holders.length > 0) holders.pop()?.kill();
  });

  /** Another process with the database open, as the MCP extension has for the length of one call. */
  async function holdOpen(dbPath: string, statement: string, forMs: number): Promise<void> {
    const code = `const db = new (require("better-sqlite3"))(process.argv[1]); db.exec(process.argv[2]); console.log("open"); setTimeout(() => process.exit(0), Number(process.argv[3]));`;
    const child = spawn(process.execPath, ["-e", code, dbPath, statement, String(forMs)], { stdio: ["ignore", "pipe", "inherit"] });
    holders.push(child);
    await new Promise<void>((resolve) => child.stdout.once("data", () => resolve()));
  }

  it("for a moment only delays the swap", async () => {
    const { dir, options, dbPath } = setup();
    const source = databaseFile(dir, "source.sqlite", (sqlite) => addPerson(sqlite, "Restored"));
    await holdOpen(dbPath, "SELECT 1 FROM person", 700);
    await restoreDatabase(source, options);
    expect(people(dbPath)).toEqual(["Restored"]);
  });

  it("in the middle of a save is waited for, and its save is in the safety copy", async () => {
    const { dir, options, dbPath } = setup();
    const source = databaseFile(dir, "source.sqlite");
    const code = `const db = new (require("better-sqlite3"))(process.argv[1]); db.exec("BEGIN IMMEDIATE"); console.log("open"); setTimeout(() => { db.exec("UPDATE person SET name = 'Saved just in time'; COMMIT"); process.exit(0); }, 700);`;
    const child = spawn(process.execPath, ["-e", code, dbPath], { stdio: ["ignore", "pipe", "inherit"] });
    holders.push(child);
    await new Promise<void>((resolve) => child.stdout.once("data", () => resolve()));
    const { safetyBackupPath } = await restoreDatabase(source, options);
    expect(people(safetyBackupPath as string)).toEqual(["Saved just in time"]);
  });
});

describe("the command-line scripts", () => {
  let previous: string | undefined;
  beforeEach(() => {
    previous = process.env.RND_DB_PATH;
  });
  afterEach(() => {
    if (previous === undefined) delete process.env.RND_DB_PATH;
    else process.env.RND_DB_PATH = previous;
  });

  function script(name: string, dbPath: string, ...args: string[]) {
    return spawnSync(process.execPath, [path.join("node_modules", "tsx", "dist", "cli.mjs"), path.join("scripts", `${name}.ts`), ...args], { env: { ...process.env, RND_DB_PATH: dbPath }, encoding: "utf8" });
  }
  const setBackupDir = (sqlite: Sqlite, backupDir: string) => 
    sqlite
      .prepare(
        `INSERT INTO settings (id, capacity_display, standard_hours_per_week, milestone_lookahead_days, gate_lookahead_days, stale_after_days, max_simultaneous_priorities, over_allocation_tolerance_percent, critical_risk_score, backup_dir)
         VALUES (1, 'fte_percent', 37.5, 30, 60, 21, 3, 0, 15, ?)`,
      )
      .run(backupDir);

  it("put the backup before an update in the folder chosen in Settings", () => {
    const dir = createTempDir();
    const chosen = path.join(dir, "chosen");
    const dbPath = databaseFile(dir, "rnd.sqlite", (sqlite) => { addPerson(sqlite, "Live"); setBackupDir(sqlite, chosen); }, "0010_finance_layer");
    const result = script("migrate", dbPath);
    expect(result.stderr).toBe("");
    expect(fs.readdirSync(chosen)).toEqual([expect.stringContaining("pre-migration")]);
    expect(fs.existsSync(path.join(dir, "backups"))).toBe(false);
  });

  it("still update when that folder can't be used, backing up to the default one and saying so", () => {
    const dir = createTempDir();
    const blocked = path.join(dir, "a-file");
    fs.writeFileSync(blocked, "not a folder");
    const dbPath = databaseFile(dir, "rnd.sqlite", (sqlite) => { addPerson(sqlite, "Live"); setBackupDir(sqlite, path.join(blocked, "backups")); }, "0010_finance_layer");
    const result = script("migrate", dbPath);
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/can't be used/);
    expect(result.stderr).toContain(path.join(dir, "backups"));
    expect(fs.readdirSync(path.join(dir, "backups"))).toEqual([expect.stringContaining("pre-migration")]);
  });

  it("put the safety copy before a restore there too", () => {
    const dir = createTempDir();
    const chosen = path.join(dir, "chosen");
    const dbPath = databaseFile(dir, "rnd.sqlite", (sqlite) => { addPerson(sqlite, "Live"); setBackupDir(sqlite, chosen); });
    const result = script("restore", dbPath, databaseFile(dir, "source.sqlite"));
    expect(result.stderr).toBe("");
    expect(fs.readdirSync(chosen)).toEqual([expect.stringContaining("pre-restore")]);
  });
});

