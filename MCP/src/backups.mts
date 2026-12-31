// A backup before AI changes begin. The app makes it, in the app's own folder and format, so it can be restored there.
// Also the backups and exports a user asks for.
import fs from "node:fs";
import path from "node:path";
import { localCalendarDate } from "@/domain/calendar-date";
import { backupDatabase, describeBackupFolderError, listBackups } from "@/server/data-transfer/backup";
import { exportDatabase, serialiseExport } from "@/server/data-transfer/export-import";
import { createDatabase, getConnection, withConnection } from "@/server/db/client";
import { resolveBackupDir } from "@/server/queries/settings";
import { inTurn } from "./queue.mts";
import { explainSqliteError, isFullPath, openWorkspace, WorkspaceError, type WorkspaceLocation } from "./workspace.mts";

const RECENT_MS = 24 * 60 * 60 * 1000;

/** SQLite writes the copy, so it can be the one to find the folder full or read-only. */
const isCopyFailure = (error: unknown) => error instanceof Error && "code" in error && /^SQLITE_(CANTOPEN|FULL|IOERR|READONLY)/.test(String(error.code));

const NO_CHANGE = "Nothing was changed. QueenPin backs up before AI changes, and its backup folder can't be used.";

/** The app's own message names the folder. This one keeps the user's paths out of the conversation. */
function inFolder<T>(work: (folder: string) => T, failure = NO_CHANGE): T {
  const folder = resolveBackupDir(getConnection().db);
  // QueenPin looks for it from its own folder. From here it would be somewhere else.
  if (!isFullPath(folder)) throw new WorkspaceError(`${failure} The folder in its settings isn't a full path, so only QueenPin itself can find it. The user can set a full path in QueenPin, under Settings.`);
  const explain = (error: unknown): never => {
    if (describeBackupFolderError(error, folder) === null && !isCopyFailure(error)) throw error;
    throw new WorkspaceError(`${failure} The user can check that its drive is connected, or choose another folder in QueenPin, under Settings.`);
  };
  try {
    const result = work(folder);
    return result instanceof Promise ? (result.catch(explain) as T) : result;
  } catch (error) {
    return explain(error);
  }
}

/**
 * Due when no routine backup is under 24 hours old. The safety copies the app makes
 * before a restore or reset hold what was replaced, so they don't count. Nor does one dated in the future.
 */
export function isBackupDue(): boolean {
  return inFolder((folder) => {
    const ages = listBackups(folder).filter(({ label }) => label === "manual" || label === "auto").map(({ modifiedAt }) => Date.now() - Date.parse(modifiedAt));
    return !ages.some((age) => age >= 0 && age < RECENT_MS);
  });
}

/** Labelled "manual", because the app deletes old automatic ones, and this shouldn't push the user's own out. */
export async function takeBackup(): Promise<void> {
  await inFolder((folder) => backupDatabase(getConnection().sqlite, folder, "manual"));
}

/** For copies that change nothing in the workspace, so the connection can't write. */
function onWorkspace<T>(location: WorkspaceLocation, work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  return inTurn(async () => {
    const { sqlite, filePath } = openWorkspace(location, "read");
    try {
      return await withConnection({ sqlite, filePath, db: createDatabase(sqlite) }, work);
    } catch (error) {
      throw explainSqliteError(error, "read");
    } finally {
      sqlite.close();
    }
  }, signal);
}

const UNUSABLE = "Nothing was written. QueenPin's backup folder can't be used.";

/** Gives the file's name. */
export function backUpNow(location: WorkspaceLocation, signal?: AbortSignal): Promise<string> {
  return onWorkspace(location, async () => path.basename(await inFolder((folder) => backupDatabase(getConnection().sqlite, folder, "manual"), UNUSABLE)), signal);
}

/** The file the app's own export button gives, but never over an earlier one. Gives the file's name. */
export function writeExport(location: WorkspaceLocation, signal?: AbortSignal): Promise<string> {
  return onWorkspace(location, async () => {
    const { sqlite } = getConnection();
    const content = serialiseExport(sqlite.transaction(() => exportDatabase(sqlite, location.migrationsDir)).deferred());
    return inFolder((folder) => {
      fs.mkdirSync(folder, { recursive: true });
      for (let attempt = 0; ; attempt++) {
        const name = `rnd-export-${localCalendarDate(new Date())}${attempt === 0 ? "" : `-${attempt}`}.json`;
        if (fs.existsSync(path.join(folder, name))) continue;
        fs.writeFileSync(path.join(folder, name), content, { flag: "wx" });
        return name;
      }
    }, UNUSABLE);
  }, signal);
}
