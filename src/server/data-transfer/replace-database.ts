import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { openSqlite, type Sqlite } from "@/server/db/client";
import { whileReplacing } from "@/server/db/replace-lock";

export class DatabaseInUseError extends Error {}

const RETRIES = 40;
const RETRY_AFTER_MS = 100;

/** A name beside the database that no other restore or import can be using. */
export function stagedPath(dbPath: string, purpose: "restoring" | "importing" | "upload"): string {
  return `${dbPath}.${purpose}-${randomUUID()}`;
}

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Windows can't replace a file another program has open. The MCP extension opens it for one short call at a time. */
function renameWhenFree(from: string, to: string): void {
  for (let attempt = 0; ; attempt += 1) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (error) {
      const isInUse = error instanceof Error && "code" in error && (error.code === "EPERM" || error.code === "EBUSY" || error.code === "EACCES");
      if (!isInUse) throw error;
      if (attempt >= RETRIES) throw new DatabaseInUseError("The database file couldn't be replaced, because another program has it open. Close that program, then try again. Nothing was changed.");
      sleep(RETRY_AFTER_MS);
    }
  }
}

/**
 * Puts a finished file in place of the live database. Synchronous from the lock to the swap, and it first waits for any
 * save in another program, so `lastLook` sees everything that was ever saved to the old file.
 */
export function replaceDatabaseFile<T>(staged: string, target: { dbPath: string; closeCurrent: () => void }, lastLook: (current: Sqlite) => T): T | null {
  return whileReplacing(target.dbPath, () => {
    let seen: T | null = null;
    if (fs.existsSync(target.dbPath)) {
      const current = openSqlite(target.dbPath);
      try {
        current.exec("BEGIN EXCLUSIVE");
        seen = lastLook(current);
      } catch (error) {
        if (error instanceof Error && "code" in error && error.code === "SQLITE_BUSY") {
          throw new DatabaseInUseError("Another program is still saving to the database. Try again in a moment. Nothing was changed.");
        }
        throw error;
      } finally {
        current.close(); // Ends the transaction too. It wrote nothing.
      }
    }
    target.closeCurrent();
    renameWhenFree(staged, target.dbPath);
    return seen;
  });
}
