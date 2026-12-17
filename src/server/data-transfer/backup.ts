import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { isBackupLabel, type BackupLabel } from "@/domain/backups";
import { openSqlite, type Sqlite } from "@/server/db/client";
import { applyMigrations, appliedMigrations, migrationTags, pendingMigrations } from "@/server/db/migrate";
import { isDatabaseEmpty } from "./tables";

export class InvalidDataFileError extends Error {}

export interface BackupInfo {
  fileName: string;
  filePath: string;
  /** Null for a file the app didn't name, such as one copied into the folder. */
  label: BackupLabel | null;
  sizeBytes: number;
  modifiedAt: string;
}

/** rnd-YYYYMMDD-HHMMSS-<label>[-n].sqlite, as backupFileName writes it. */
export function backupLabelOf(fileName: string): BackupLabel | null {
  const match = /^rnd-\d{8}-\d{6}-([a-z-]+?)(?:-\d+)?\.sqlite$/.exec(fileName);
  const label = match?.[1];
  return label !== undefined && isBackupLabel(label) ? label : null;
}

// One process serves every route, and the background backup runs in it too. Kept on globalThis, like the
// connection, because separate bundles each get their own copy of a module.
const lockHolder = globalThis as typeof globalThis & { __rndDataFileLock?: Promise<unknown> };

/**
 * Runs work that reads or replaces the database file one at a time: backups, restores and imports. Otherwise a
 * restore could close the connection a backup is still copying from.
 */
export function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const previous = lockHolder.__rndDataFileLock ?? Promise.resolve();
  const run = previous.then(work, work);
  lockHolder.__rndDataFileLock = run.catch(() => undefined);
  return run;
}

const FOLDER_ERROR_CODES = new Set(["ENOENT", "EACCES", "EPERM", "EROFS", "ENOTDIR", "EEXIST", "EBUSY", "ENOSPC", "EIO", "ENODEV"]);

/** A sentence for a backup folder that can't be written to, such as a drive that's been removed. Null for anything else, which is a bug. */
export function describeBackupFolderError(error: unknown, backupDir: string): string | null {
  if (!(error instanceof Error) || !("code" in error) || typeof error.code !== "string") return null;
  if (!FOLDER_ERROR_CODES.has(error.code)) return null;
  return `The backup folder ${backupDir} can't be used (${error.code}). Check that the drive is connected and the folder can be written to, or choose another folder in Preferences and thresholds.`;
}

/**
 * Whether the backup folder is on the same disk as the database, where one disk failure loses both. The folder may
 * not exist yet, so its nearest existing parent decides. Null when neither can be checked.
 */
export function isOnSameDisk(dbPath: string, backupDir: string): boolean | null {
  const deviceOf = (target: string): number | null => {
    let current = path.resolve(target);
    for (;;) {
      if (fs.existsSync(current)) return fs.statSync(current).dev;
      const parent = path.dirname(current);
      if (parent === current) return null;
      current = parent;
    }
  };
  const database = deviceOf(path.dirname(dbPath));
  const backups = deviceOf(backupDir);
  return database === null || backups === null ? null : database === backups;
}

/** Local time, so a filename agrees with the time the app shows for that backup. */
function localTimestamp(now: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  return `${date}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

function backupFileName(label: BackupLabel, attempt: number): string {
  const stamp = localTimestamp(new Date());
  const suffix = attempt === 0 ? "" : `-${attempt}`;
  return `rnd-${stamp}-${label}${suffix}.sqlite`;
}

/**
 * Copies the database with SQLite's online backup, so an in-progress write can't produce a torn file. It's written
 * under a temporary name and renamed when complete, so a failure part-way never leaves a broken file in the list.
 */
export async function backupDatabase(sqlite: Sqlite, backupDir: string, label: BackupLabel): Promise<string> {
  fs.mkdirSync(backupDir, { recursive: true });
  let attempt = 0;
  let target = path.join(backupDir, backupFileName(label, attempt));
  while (fs.existsSync(target)) {
    attempt += 1;
    target = path.join(backupDir, backupFileName(label, attempt));
  }
  const partial = `${target}.partial`;
  try {
    await sqlite.backup(partial);
    fs.renameSync(partial, target);
  } catch (error) {
    fs.rmSync(partial, { force: true });
    throw error;
  }
  return target;
}

export function listBackups(backupDir: string): BackupInfo[] {
  if (!fs.existsSync(backupDir)) return [];
  return fs
    .readdirSync(backupDir)
    .filter((name) => name.endsWith(".sqlite"))
    .map((fileName) => {
      const filePath = path.join(backupDir, fileName);
      const stat = fs.statSync(filePath);
      return { fileName, filePath, label: backupLabelOf(fileName), sizeBytes: stat.size, modifiedAt: stat.mtime.toISOString() };
    })
    .sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
}

/** Applies pending migrations, backing up first if the database holds data. Returns what was done. */
export async function migrateWithBackup(
  sqlite: Sqlite,
  options: { migrationsDir: string; backupDir: string },
): Promise<{ applied: string[]; backupPath: string | null }> {
  const pending = pendingMigrations(sqlite, options.migrationsDir);
  if (pending.length === 0) return { applied: [], backupPath: null };
  const hasData = appliedMigrations(sqlite).length > 0 && !isDatabaseEmpty(sqlite);
  const backupPath = hasData ? await backupDatabase(sqlite, options.backupDir, "pre-migration") : null;
  return { applied: applyMigrations(sqlite, options.migrationsDir), backupPath };
}

/** Rejects anything that isn't a healthy database from this app or an earlier version of it. */
export function validateDatabaseFile(filePath: string, dir: string): void {
  let candidate: Sqlite;
  try {
    candidate = new Database(filePath, { readonly: true, fileMustExist: true });
  } catch (error) {
    throw new InvalidDataFileError(`Could not open ${path.basename(filePath)}: ${(error as Error).message}`);
  }
  try {
    const integrity = candidate.pragma("integrity_check", { simple: true });
    if (integrity !== "ok") {
      throw new InvalidDataFileError(`Integrity check failed: ${String(integrity)}`);
    }
    const violations = candidate.pragma("foreign_key_check") as unknown[];
    if (violations.length > 0) {
      throw new InvalidDataFileError(`File has ${violations.length} foreign key violation(s)`);
    }
    const applied = appliedMigrations(candidate);
    if (applied.length === 0) {
      throw new InvalidDataFileError("Not a database from this app: it has no migration history");
    }
    const known = migrationTags(dir);
    const unknown = applied.filter((tag) => !known.includes(tag));
    if (unknown.length > 0) {
      throw new InvalidDataFileError(`File is from a newer version of this app (unknown migrations: ${unknown.join(", ")})`);
    }
  } catch (error) {
    if (error instanceof InvalidDataFileError) throw error;
    throw new InvalidDataFileError(`Not a valid database file: ${(error as Error).message}`);
  } finally {
    candidate.close();
  }
}

export interface ReplaceDatabaseOptions {
  dbPath: string;
  backupDir: string;
  migrationsDir: string;
  /** Closes the caller's connection. It runs after validation, so a bad file never disturbs a running app. */
  closeCurrent: () => void;
}

/**
 * Replaces the live database with a validated file, brought up to the current schema first, so a failure
 * at any point leaves the live database as it was. It's backed up too, and the source file is left untouched.
 */
export async function restoreDatabase(
  sourcePath: string,
  options: ReplaceDatabaseOptions,
): Promise<{ safetyBackupPath: string | null }> {
  validateDatabaseFile(sourcePath, options.migrationsDir);

  let safetyBackupPath: string | null = null;
  if (fs.existsSync(options.dbPath)) {
    const current = openSqlite(options.dbPath);
    try {
      safetyBackupPath = await backupDatabase(current, options.backupDir, "pre-restore");
    } finally {
      current.close();
    }
  }

  const staged = `${options.dbPath}.restoring`;
  fs.copyFileSync(sourcePath, staged);
  try {
    const candidate = openSqlite(staged);
    try {
      await migrateWithBackup(candidate, { migrationsDir: options.migrationsDir, backupDir: options.backupDir });
    } finally {
      candidate.close();
    }
  } catch (error) {
    fs.rmSync(staged, { force: true });
    throw error;
  }

  options.closeCurrent();
  fs.renameSync(staged, options.dbPath);
  return { safetyBackupPath };
}
