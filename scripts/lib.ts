import fs from "node:fs";
import path from "node:path";
import { describeBackupFolderError, InvalidDataFileError, safetyCopy } from "@/server/data-transfer/backup";
import { ImportRejectedError } from "@/server/data-transfer/export-import";
import { DatabaseInUseError, replaceDatabaseFile, stagedPath } from "@/server/data-transfer/replace-database";
import { isDatabaseEmpty } from "@/server/data-transfer/tables";
import { createDatabase, openSqlite, type Sqlite } from "@/server/db/client";
import { applyMigrations, appliedMigrations } from "@/server/db/migrate";
import { ReplaceInProgressError } from "@/server/db/replace-lock";
import { defaultBackupDir, defaultDbPath, migrationsDir } from "@/server/paths";
import { resolveBackupDir } from "@/server/queries/settings";

/** A problem the user can act on: printed as a plain message, with no stack trace. */
export class CliError extends Error {}

/** Runs a script's async body and exits non-zero on failure. tsx compiles to CommonJS, so no top-level await. */
export function runCli(main: () => Promise<void>): void {
  main().catch((error: unknown) => {
    const isExpected = [CliError, ImportRejectedError, InvalidDataFileError, ReplaceInProgressError, DatabaseInUseError].some((kind) => error instanceof kind);
    if (isExpected) {
      console.error((error as Error).message);
    } else {
      console.error(error);
    }
    process.exitCode = 1;
  });
}

/** Value of `--name value`, or undefined. */
export function argValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

/** First argument that isn't a flag or a flag's value. */
export function positionalArg(flagsWithValues: string[] = []): string | undefined {
  const args = process.argv.slice(2);
  return args.find((arg, index) => !arg.startsWith("--") && !flagsWithValues.includes(args[index - 1] ?? ""));
}

/**
 * Replaces the database file with a migrated, empty one.
 * Replacing the file is the only way to wipe: history tables refuse DELETE by design.
 */
export function resetDatabase(): string | null {
  const dbPath = defaultDbPath();
  const staged = stagedPath(dbPath, "importing");
  try {
    const fresh = openSqlite(staged);
    try {
      applyMigrations(fresh, migrationsDir());
    } finally {
      fresh.close();
    }
    return replaceDatabaseFile(staged, { dbPath, closeCurrent: () => {} }, (current) =>
      appliedMigrations(current).length > 0 && !isDatabaseEmpty(current) ? safetyCopy(current, usableBackupDir(current), "pre-reset") : null,
    );
  } finally {
    fs.rmSync(staged, { force: true });
  }
}

/**
 * The backup folder chosen in Settings, or the default one if that can't be used, saying so. A drive that's been
 * unplugged must not stop the app starting after an update.
 */
export function usableBackupDir(sqlite: Sqlite): string {
  // A database behind on migrations may lack the settings table, and that must not block a safety backup.
  const hasSettings = sqlite.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'settings'`).get();
  if (!hasSettings) return defaultBackupDir();
  const chosen = resolveBackupDir(createDatabase(sqlite));
  try {
    fs.mkdirSync(chosen, { recursive: true });
    const probe = path.join(chosen, `.write-test-${process.pid}`);
    fs.writeFileSync(probe, "");
    fs.rmSync(probe);
    return chosen;
  } catch (error) {
    const message = describeBackupFolderError(error, chosen);
    if (message === null || chosen === defaultBackupDir()) throw error;
    console.warn(`${message} This backup goes to ${defaultBackupDir()} instead.`);
    return defaultBackupDir();
  }
}
