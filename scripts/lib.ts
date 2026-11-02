import fs from "node:fs";
import { backupDatabase, InvalidDataFileError } from "@/server/data-transfer/backup";
import { ImportRejectedError } from "@/server/data-transfer/export-import";
import { isDatabaseEmpty } from "@/server/data-transfer/tables";
import { createDatabase, openSqlite } from "@/server/db/client";
import { applyMigrations, appliedMigrations } from "@/server/db/migrate";
import { defaultBackupDir, defaultDbPath, migrationsDir } from "@/server/paths";
import { resolveBackupDir } from "@/server/queries/settings";

/** A problem the user can act on: printed as a plain message, with no stack trace. */
export class CliError extends Error {}

/** Runs a script's async body and exits non-zero on failure. tsx compiles to CommonJS, so no top-level await. */
export function runCli(main: () => Promise<void>): void {
  main().catch((error: unknown) => {
    if (error instanceof CliError || error instanceof ImportRejectedError || error instanceof InvalidDataFileError) {
      console.error(error.message);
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
 * Deletes the database file and creates a migrated, empty one.
 * Deleting the file is the only way to wipe: history tables refuse DELETE by design.
 */
export async function resetDatabase(): Promise<string | null> {
  const dbPath = defaultDbPath();
  let backupPath: string | null = null;

  if (fs.existsSync(dbPath)) {
    const current = openSqlite(dbPath);
    try {
      if (appliedMigrations(current).length > 0 && !isDatabaseEmpty(current)) {
        backupPath = await backupDatabase(current, resolveBackupDirSafely(current), "pre-reset");
      }
    } finally {
      current.close();
    }
    fs.rmSync(dbPath);
  }

  const fresh = openSqlite(dbPath);
  try {
    applyMigrations(fresh, migrationsDir());
  } finally {
    fresh.close();
  }
  return backupPath;
}

/** A database behind on migrations may lack the settings table, and that must not block a safety backup. */
function resolveBackupDirSafely(sqlite: ReturnType<typeof openSqlite>): string {
  const hasSettings = sqlite.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'settings'`).get();
  return hasSettings ? resolveBackupDir(createDatabase(sqlite)) : defaultBackupDir();
}
