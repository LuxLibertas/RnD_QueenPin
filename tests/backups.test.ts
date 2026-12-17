import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "@/domain/settings";
import { autoBackupIfDue, autoBackupStatus, runScheduledAutoBackup } from "@/server/data-transfer/auto-backup";
import {
  backupDatabase,
  backupLabelOf,
  describeBackupFolderError,
  exclusive,
  isOnSameDisk,
  listBackups,
  restoreDatabase,
  validateDatabaseFile,
} from "@/server/data-transfer/backup";
import { exportDatabase } from "@/server/data-transfer/export-import";
import { closeConnection, createDatabase, openSqlite, type Sqlite } from "@/server/db/client";
import { applyMigrations } from "@/server/db/migrate";
import { getBackupOverview } from "@/server/queries/backups";
import { seedDatabase } from "@/server/seed/seed";
import { createServiceContext } from "@/server/services/context";
import { saveSettings } from "@/server/services/settings";
import { closeAfterTest, createTempDir, MIGRATIONS_DIR } from "./helpers";

const ANCHOR = "2026-11-02";
const DAY_MS = 24 * 60 * 60 * 1000;
const DAILY = { autoBackupIntervalDays: 1, autoBackupsKept: 14 };

function seededFileDatabase(dir: string): { sqlite: Sqlite; dbPath: string } {
  const dbPath = path.join(dir, "rnd.sqlite");
  const sqlite = closeAfterTest(openSqlite(dbPath));
  applyMigrations(sqlite, MIGRATIONS_DIR);
  seedDatabase(createDatabase(sqlite), ANCHOR);
  return { sqlite, dbPath };
}

function tables(sqlite: Sqlite): string {
  return JSON.stringify(exportDatabase(sqlite, MIGRATIONS_DIR).tables);
}

/** A backup file named as the app names them, dated by its modification time. */
function placeBackup(dir: string, fileName: string, takenAt: Date): void {
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, fileName);
  fs.writeFileSync(filePath, "placeholder");
  fs.utimesSync(filePath, takenAt, takenAt);
}

describe("autoBackupIfDue", () => {
  it("takes a complete, valid automatic backup when none exists, leaving no partial file", async () => {
    const dir = createTempDir();
    const { sqlite } = seededFileDatabase(dir);
    const backupDir = path.join(dir, "backups");

    const outcome = await autoBackupIfDue({ sqlite, backupDir, settings: DAILY, now: new Date() });

    expect(outcome.kind).toBe("taken");
    const [backup] = listBackups(backupDir);
    expect(backup?.label).toBe("auto");
    expect(() => validateDatabaseFile(backup?.filePath ?? "", MIGRATIONS_DIR)).not.toThrow();
    expect(tables(closeAfterTest(openSqlite(backup?.filePath ?? "")))).toBe(tables(sqlite));
    expect(fs.readdirSync(backupDir).filter((name) => name.endsWith(".partial"))).toEqual([]);
  });

  it("takes one a day: not again the same day, and again the next", async () => {
    const dir = createTempDir();
    const { sqlite } = seededFileDatabase(dir);
    const backupDir = path.join(dir, "backups");
    const now = new Date();

    expect((await autoBackupIfDue({ sqlite, backupDir, settings: DAILY, now })).kind).toBe("taken");
    expect((await autoBackupIfDue({ sqlite, backupDir, settings: DAILY, now })).kind).toBe("not-due");
    expect((await autoBackupIfDue({ sqlite, backupDir, settings: DAILY, now: new Date(now.getTime() + DAY_MS) })).kind).toBe("taken");
    expect(listBackups(backupDir)).toHaveLength(2);
  });

  it("ignores manual backups when deciding, so a manual one today doesn't stop the automatic one", async () => {
    const dir = createTempDir();
    const { sqlite } = seededFileDatabase(dir);
    const backupDir = path.join(dir, "backups");
    await backupDatabase(sqlite, backupDir, "manual");

    expect((await autoBackupIfDue({ sqlite, backupDir, settings: DAILY, now: new Date() })).kind).toBe("taken");
  });

  it("does nothing when automatic backups are off", async () => {
    const dir = createTempDir();
    const { sqlite } = seededFileDatabase(dir);
    const backupDir = path.join(dir, "backups");

    const outcome = await autoBackupIfDue({ sqlite, backupDir, settings: { ...DAILY, autoBackupIntervalDays: 0 }, now: new Date() });

    expect(outcome.kind).toBe("off");
    expect(fs.existsSync(backupDir)).toBe(false);
  });

  it("doesn't back up an empty database", async () => {
    const dir = createTempDir();
    const sqlite = closeAfterTest(openSqlite(path.join(dir, "rnd.sqlite")));
    applyMigrations(sqlite, MIGRATIONS_DIR);

    const outcome = await autoBackupIfDue({ sqlite, backupDir: path.join(dir, "backups"), settings: DAILY, now: new Date() });

    expect(outcome.kind).toBe("empty");
  });

  it("keeps only the newest automatic backups, and never deletes any other kind", async () => {
    const dir = createTempDir();
    const { sqlite } = seededFileDatabase(dir);
    const backupDir = path.join(dir, "backups");
    const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS);
    placeBackup(backupDir, "rnd-20261201-090000-auto.sqlite", daysAgo(5));
    placeBackup(backupDir, "rnd-20261202-090000-auto.sqlite", daysAgo(4));
    placeBackup(backupDir, "rnd-20261203-090000-auto.sqlite", daysAgo(3));
    const others = [
      "rnd-20200101-090000-manual.sqlite",
      "rnd-20200101-090000-pre-migration.sqlite",
      "rnd-20200101-090000-pre-restore.sqlite",
      "rnd-20200101-090000-pre-reset.sqlite",
      "copied-from-laptop.sqlite",
    ];
    for (const name of others) placeBackup(backupDir, name, daysAgo(400));

    const outcome = await autoBackupIfDue({ sqlite, backupDir, settings: { ...DAILY, autoBackupsKept: 2 }, now: new Date() });

    expect(outcome.kind === "taken" && outcome.pruned.toSorted()).toEqual(["rnd-20261201-090000-auto.sqlite", "rnd-20261202-090000-auto.sqlite"]);
    const remaining = fs.readdirSync(backupDir);
    expect(remaining).toEqual(expect.arrayContaining([...others, "rnd-20261203-090000-auto.sqlite"]));
    expect(remaining.filter((name) => backupLabelOf(name) === "auto")).toHaveLength(2);
  });

  it("makes a backup that a restore brings back exactly", async () => {
    const dir = createTempDir();
    const { sqlite, dbPath } = seededFileDatabase(dir);
    const backupDir = path.join(dir, "backups");
    const original = tables(sqlite);
    const outcome = await autoBackupIfDue({ sqlite, backupDir, settings: DAILY, now: new Date() });
    sqlite.prepare(`UPDATE person SET name = 'Changed after the backup'`).run();

    await restoreDatabase(outcome.kind === "taken" ? outcome.filePath : "", {
      dbPath,
      backupDir,
      migrationsDir: MIGRATIONS_DIR,
      closeCurrent: () => sqlite.close(),
    });

    const restored = closeAfterTest(openSqlite(dbPath));
    expect(restored.pragma("integrity_check", { simple: true })).toBe("ok");
    expect(tables(restored)).toBe(original);
  });
});

describe("backupDatabase", () => {
  it("leaves no file behind when the copy fails part-way", async () => {
    const backupDir = path.join(createTempDir(), "backups");
    // A copy that writes half a file and then fails, as a full disk would.
    const failing = {
      backup: async (target: string) => {
        fs.writeFileSync(target, "half a database");
        throw new Error("disk full");
      },
    } as unknown as Sqlite;

    await expect(backupDatabase(failing, backupDir, "manual")).rejects.toThrow("disk full");
    expect(fs.readdirSync(backupDir)).toEqual([]);
    expect(listBackups(backupDir)).toEqual([]);
  });
});

describe("backupLabelOf", () => {
  it.each([
    ["rnd-20261217-090512-auto.sqlite", "auto"],
    ["rnd-20261217-090512-auto-2.sqlite", "auto"],
    ["rnd-20261217-090512-pre-migration.sqlite", "pre-migration"],
    ["rnd-20261217-090512-pre-migration-1.sqlite", "pre-migration"],
    ["rnd-20261217-090512-manual.sqlite", "manual"],
    ["rnd-20261217-090512-nightly.sqlite", null],
    ["my-copy.sqlite", null],
    ["rnd-20261217-090512-auto.sqlite.partial", null],
  ])("%s is %s", (fileName, label) => {
    expect(backupLabelOf(fileName)).toBe(label);
  });
});

describe("describeBackupFolderError", () => {
  it("explains a folder that can't be written to, naming it", () => {
    const error = Object.assign(new Error("no such file"), { code: "ENOENT" });
    expect(describeBackupFolderError(error, "E:\\Backups")).toMatch(/The backup folder E:\\Backups can't be used \(ENOENT\)/);
  });

  it("leaves anything else to fail as a bug", () => {
    expect(describeBackupFolderError(new Error("boom"), "E:\\Backups")).toBeNull();
    expect(describeBackupFolderError(Object.assign(new Error("x"), { code: "SQLITE_CORRUPT" }), "E:\\Backups")).toBeNull();
  });
});

describe("isOnSameDisk", () => {
  it("is true beside the database, even before the folder exists", () => {
    const dir = createTempDir();
    expect(isOnSameDisk(path.join(dir, "rnd.sqlite"), path.join(dir, "backups", "not-yet"))).toBe(true);
  });
});

describe("exclusive", () => {
  it("runs work one at a time, in order, and a failure doesn't block what follows", async () => {
    const order: string[] = [];
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const first = exclusive(async () => {
      order.push("first starts");
      await wait(30);
      order.push("first ends");
      throw new Error("first failed");
    });
    const second = exclusive(async () => {
      order.push("second starts");
      return "second done";
    });

    await expect(first).rejects.toThrow("first failed");
    await expect(second).resolves.toBe("second done");
    expect(order).toEqual(["first starts", "first ends", "second starts"]);
  });
});

describe("runScheduledAutoBackup", () => {
  afterEach(() => {
    closeConnection();
    delete process.env.RND_DB_PATH;
  });

  it("records a folder it can't write to as the status, then clears it once a backup works", async () => {
    const dir = createTempDir();
    const { sqlite, dbPath } = seededFileDatabase(dir);
    const blocked = path.join(dir, "a-file-not-a-folder");
    fs.writeFileSync(blocked, "");
    const ctx = createServiceContext(createDatabase(sqlite));
    saveSettings(ctx, { ...DEFAULT_SETTINGS, backupDir: blocked });
    process.env.RND_DB_PATH = dbPath;

    expect(await runScheduledAutoBackup()).toBeNull();
    expect(autoBackupStatus()?.failure).toMatch(/The backup folder .*a-file-not-a-folder can't be used/);

    saveSettings(ctx, { ...DEFAULT_SETTINGS, backupDir: path.join(dir, "backups") });
    expect((await runScheduledAutoBackup())?.kind).toBe("taken");
    expect(autoBackupStatus()?.failure).toBeNull();
  });
});

describe("getBackupOverview", () => {
  const overview = (backupDir: string, dbPath: string, isDatabaseEmpty: boolean, now = new Date()) =>
    getBackupOverview({ backupDir, dbPath, isDatabaseEmpty, settings: DAILY, now });

  it("explains a backup folder that's really a file, rather than failing, so Settings still opens", () => {
    const dir = createTempDir();
    const notAFolder = path.join(dir, "not-a-folder.txt");
    fs.writeFileSync(notAFolder, "");

    const { backups, summary } = overview(notAFolder, path.join(dir, "rnd.sqlite"), false);

    expect(backups).toEqual([]);
    expect(summary.folderProblem).toMatch(/The backup folder .*not-a-folder\.txt can't be used/);
  });

  it("is overdue when the newest backup is older than the interval, but never for an empty database", async () => {
    const dir = createTempDir();
    const { sqlite, dbPath } = seededFileDatabase(dir);
    const backupDir = path.join(dir, "backups");
    await backupDatabase(sqlite, backupDir, "manual");
    const inThreeDays = new Date(Date.now() + 3 * DAY_MS);

    expect(overview(backupDir, dbPath, false).summary).toMatchObject({ isOverdue: false, lastBackupAgeDays: 0, folderProblem: null });
    expect(overview(backupDir, dbPath, false, inThreeDays).summary).toMatchObject({ isOverdue: true, lastBackupAgeDays: 3 });
    expect(overview(path.join(dir, "none"), dbPath, true).summary).toMatchObject({ isOverdue: false, lastBackupAt: null });
  });
});
