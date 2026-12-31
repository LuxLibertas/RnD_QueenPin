// Says that the database file is being replaced by a restore, an import or a reset. SQLite's own locks can't, because
// they belong to the file being taken away. Another program that has the write lock checks this before it saves.
import fs from "node:fs";
import { z } from "zod";

export const REPLACE_LOCK_SUFFIX = ".replacing";

/** Far longer than a swap takes. After it, a lock is a leftover, even if its process number is in use again. */
const STALE_AFTER_MS = 10 * 60 * 1000;

const lockSchema = z.object({ pid: z.number().int().positive() });

export class ReplaceInProgressError extends Error {}

function lockPath(dbPath: string): string {
  return `${dbPath}${REPLACE_LOCK_SUFFIX}`;
}

function hasCode(error: unknown, ...codes: string[]): boolean {
  return error instanceof Error && "code" in error && typeof error.code === "string" && codes.includes(error.code);
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0); // Signal 0 only asks whether the process exists.
    return true;
  } catch (error) {
    if (hasCode(error, "ESRCH")) return false;
    if (hasCode(error, "EPERM")) return true;
    throw error;
  }
}

/** True while another program, or this one, is swapping the file. A lock left by a crash doesn't count. */
export function isBeingReplaced(dbPath: string): boolean {
  let text: string;
  let ageMs: number;
  try {
    text = fs.readFileSync(lockPath(dbPath), "utf8");
    ageMs = Date.now() - fs.statSync(lockPath(dbPath)).mtimeMs;
  } catch (error) {
    if (hasCode(error, "ENOENT")) return false;
    // Windows refuses to open a file that's in the middle of being deleted.
    if (hasCode(error, "EPERM", "EBUSY", "EACCES")) return true;
    throw error;
  }
  if (ageMs > STALE_AFTER_MS) return false;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return true; // Just created, and its content not written yet.
  }
  const lock = lockSchema.safeParse(raw);
  return !lock.success || isRunning(lock.data.pid);
}

/** Runs work while holding the lock. The work is synchronous, so nothing else in this program can come in between. */
export function whileReplacing<T>(dbPath: string, work: () => T): T {
  if (isBeingReplaced(dbPath)) throw new ReplaceInProgressError("The database is already being replaced by another restore or import. Try again in a moment.");
  const file = lockPath(dbPath);
  fs.rmSync(file, { force: true }); // A leftover, or nothing.
  try {
    fs.writeFileSync(file, JSON.stringify({ pid: process.pid }), { flag: "wx" });
  } catch (error) {
    if (hasCode(error, "EEXIST")) throw new ReplaceInProgressError("The database is already being replaced by another restore or import. Try again in a moment.");
    throw error;
  }
  try {
    return work();
  } finally {
    fs.rmSync(file, { force: true });
  }
}
