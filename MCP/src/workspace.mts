// Opens the configured database for one call and closes it again, so a restore in the app between calls is safe.
// It never creates, migrates or replaces a file: anything unexpected is refused before SQLite touches it.
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { appliedMigrations, migrationTags } from "@/server/db/migrate";
import { isBeingReplaced } from "@/server/db/replace-lock";
import type { Sqlite } from "@/server/db/client";

export type WorkspaceMode = "read" | "write";

/** The workspace can't be used. The message is safe to show, and says what to do. */
export class WorkspaceError extends Error {}

export interface WorkspaceLocation {
  databasePath: string | null;
  migrationsDir: string;
}

/** On Windows a path from the root with no drive, such as \\data, still depends on where the server was started. */
export const isFullPath = (given: string) => path.isAbsolute(given) && (process.platform !== "win32" || path.parse(given).root.length > 1);

const SQLITE_MAGIC = "SQLite format 3\u0000";
const ROLLBACK_JOURNAL = 1;

/** Reads the header without SQLite, because opening some files makes SQLite write files beside them. */
function checkHeader(filePath: string): void {
  let header: Buffer;
  try {
    if (!fs.statSync(filePath).isFile()) throw new WorkspaceError("The configured database path is not a file. Choose the QueenPin database file, usually rnd.sqlite.");
    const file = fs.openSync(filePath, "r");
    try {
      header = Buffer.alloc(20);
      const length = fs.readSync(file, header, 0, header.length, 0);
      header = header.subarray(0, length);
    } finally {
      fs.closeSync(file);
    }
  } catch (error) {
    if (error instanceof WorkspaceError) throw error;
    const code = error instanceof Error && "code" in error ? error.code : null;
    if (code === "ENOENT" || code === "ENOTDIR") throw new WorkspaceError("There is no database at the configured path. Check the path in the extension's settings. Nothing was created.");
    throw new WorkspaceError("The configured database file can't be read. Check that this user account may open it, then try again.");
  }
  if (header.length === 0) throw new WorkspaceError("The configured database file is empty. Open QueenPin once so it can set up its database, or choose another file.");
  if (header.toString("latin1", 0, 16) !== SQLITE_MAGIC) throw new WorkspaceError("The configured file is not a QueenPin database. Choose the file QueenPin uses, usually rnd.sqlite.");
  if (header[18] !== ROLLBACK_JOURNAL || header[19] !== ROLLBACK_JOURNAL) {
    throw new WorkspaceError("The configured file isn't stored the way QueenPin stores its database. If it is a QueenPin database, open it in QueenPin once, then try again.");
  }
}

function checkVersion(sqlite: Sqlite, migrationsDir: string): void {
  const expected = migrationTags(migrationsDir);
  const applied = appliedMigrations(sqlite);
  if (!applied.some((tag) => expected.includes(tag))) {
    throw new WorkspaceError("The configured file is not a QueenPin database. Choose the file QueenPin uses, usually rnd.sqlite.");
  }
  if (applied.some((tag) => !expected.includes(tag))) {
    throw new WorkspaceError("This database is from a newer version of QueenPin than this extension supports. Install the matching version of the extension.");
  }
  if (expected.some((tag) => !applied.includes(tag))) {
    throw new WorkspaceError("This database is from an older version of QueenPin than this extension supports. Update QueenPin and start it once, which updates the database.");
  }
}

export function isSqliteError(error: unknown): error is Error & { code: string } {
  return error instanceof Error && "code" in error && typeof error.code === "string" && error.code.startsWith("SQLITE_");
}

/** Turns SQLite's refusals into something a person can act on, and leaves anything else as the bug it is. */
export function explainSqliteError(error: unknown, mode: WorkspaceMode): unknown {
  if (!isSqliteError(error)) return error;
  if (error.code.startsWith("SQLITE_BUSY")) return new WorkspaceError("QueenPin is saving something at the moment. Nothing was changed. Try again in a few seconds.");
  if (error.code === "SQLITE_READONLY_ROLLBACK" || error.code === "SQLITE_READONLY_RECOVERY") {
    return new WorkspaceError("QueenPin stopped in the middle of saving, and the database needs tidying first. Open QueenPin once, then try again.");
  }
  // In a read, the connection itself refuses to write, and trying to would be a bug.
  if (mode === "write" && error.code.startsWith("SQLITE_READONLY")) return new WorkspaceError("The configured database file, or its folder, is read-only for this user account. Nothing was changed. The user can allow writing to it, then try again.");
  if (error.code === "SQLITE_FULL") return new WorkspaceError("The disk is full. Nothing was changed. The user can free some space, then try again.");
  if (error.code.startsWith("SQLITE_IOERR")) return new WorkspaceError("The drive holding the database failed to read or write. Nothing was changed. The user can check that it's connected and has space, then try again.");
  if (error.code.startsWith("SQLITE_CANTOPEN")) return new WorkspaceError("The configured database file can't be opened. Check that it still exists and isn't being replaced, then try again.");
  if (error.code.startsWith("SQLITE_CORRUPT") || error.code === "SQLITE_NOTADB") return new WorkspaceError("The configured database file is damaged. Restore a backup in QueenPin, under Settings.");
  return error;
}

const REPLACED = "The database was replaced a moment ago, probably by a restore in QueenPin. Nothing was changed. Read the records again, because they may differ, then try again.";

/** Which file is at the path now. Another one there later has another identity, whatever its name. */
function identityOf(filePath: string): string {
  const { dev, ino } = fs.statSync(filePath, { bigint: true });
  return `${dev}:${ino}`;
}

/**
 * Call it once the write lock is held. A restore in the app waits for that lock before it swaps the file, but on macOS
 * and Linux it can have swapped it since this connection opened. A change saved then would go to the old file and be lost.
 */
export function refuseIfReplaced(filePath: string, identity: string): void {
  if (isBeingReplaced(filePath)) throw new WorkspaceError("QueenPin is restoring a backup at the moment. Nothing was changed. Try again in a few seconds, and read the records again first, because they may differ.");
  if (identityOf(filePath) !== identity) throw new WorkspaceError(REPLACED);
}

function canBeWritten(filePath: string): boolean {
  try {
    fs.closeSync(fs.openSync(filePath, "r+"));
    return true;
  } catch {
    return false; // Whatever the reason, the caller reports the file as one that can't be written.
  }
}

/**
 * Windows can refuse to open a file for writing at the moment it's swapped. SQLite then opens it read-only without
 * saying so, and only the first write fails. If the file can be written now, its permissions were never the problem.
 */
export function refuseIfCaughtInSwap(error: { code: string }, filePath: string, identity: string): void {
  refuseIfReplaced(filePath, identity);
  if (error.code === "SQLITE_READONLY" && canBeWritten(filePath)) throw new WorkspaceError(REPLACED);
}

export function openWorkspace(location: WorkspaceLocation, mode: WorkspaceMode): { sqlite: Sqlite; filePath: string; identity: string } {
  const filePath = location.databasePath;
  if (filePath === null) {
    throw new WorkspaceError("No workspace is set. Add the full path of the QueenPin database file, usually rnd.sqlite, to the extension's settings, then restart it.");
  }
  // The AI app chooses the folder the server starts in, so a path that depends on it could lead anywhere.
  if (!isFullPath(filePath)) {
    throw new WorkspaceError("The configured database path isn't a full path. Write it out from the start, such as C:\\QueenPin\\data\\rnd.sqlite or /Users/you/QueenPin/data/rnd.sqlite, then restart the extension.");
  }
  checkHeader(filePath);

  let sqlite: Sqlite | null = null;
  try {
    const identity = identityOf(filePath);
    sqlite = new Database(filePath, { fileMustExist: true, readonly: mode === "read" });
    sqlite.pragma("busy_timeout = 5000");
    sqlite.pragma("trusted_schema = OFF");
    if (mode === "read") sqlite.pragma("query_only = ON");
    checkVersion(sqlite, location.migrationsDir);
    // The app's own settings, from openSqlite in src/server/db/client.ts.
    sqlite.pragma("foreign_keys = ON");
    if (mode === "write") sqlite.pragma("synchronous = FULL");
    return { sqlite, filePath, identity };
  } catch (error) {
    sqlite?.close();
    throw explainSqliteError(error, mode);
  }
}
