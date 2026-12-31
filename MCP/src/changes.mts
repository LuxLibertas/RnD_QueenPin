// Makes one change to the workspace by running the app's own Server Actions. Their validation, services, triggers and
// wording all run as they are. This adds what the app doesn't have: a backup first, and one transaction
// around everything from the first check to the save, so a refusal at any point leaves nothing behind.
import { isDatabaseEmpty } from "@/server/data-transfer/tables";
import { createDatabase, withConnection, type AppDatabase, type Sqlite } from "@/server/db/client";
import type { ActionResult } from "@/ui/action-result";
import { refuseUnmarkedHistory, withTag } from "./ai-label.mts";
import { isBackupDue, takeBackup } from "./backups.mts";
import { inTurn, refuseIfStopped } from "./queue.mts";
import { RedirectSignal } from "./substitutes/next-navigation.mts";
import { explainSqliteError, isSqliteError, openWorkspace, refuseIfCaughtInSwap, refuseIfReplaced, type WorkspaceLocation } from "./workspace.mts";

export type AppAction = (previous: ActionResult, formData: FormData) => Promise<ActionResult>;

/** The change was refused and nothing was saved. The message says why. */
export class ChangeRefused extends Error {}

export interface HistoryEntry {
  id: string;
  entityType: string;
  entityId: string;
  summary: string;
}

/** What a change works with. It holds the write lock, so nothing it reads can change before it saves. */
export interface Change {
  db: AppDatabase;
  sqlite: Sqlite;
  /** Runs one of the app's actions, and refuses in the app's own words. Gives where the app would have gone next. */
  run: (action: AppAction, form: FormData) => Promise<{ redirectTo: string | null }>;
}

export interface Changed<T> {
  result: T;
  /** The entries this change added to the app's permanent history. */
  history: HistoryEntry[];
  tookBackup: boolean;
}

interface ChangeOptions<T> {
  /** False to see what the change would do and then undo it all. */
  save: boolean;
  /** Goes into the ids of the history entries. See taggedIdStart. */
  tag?: string;
  /** Says when the user has stopped this call, or the AI app has gone. */
  signal?: AbortSignal;
  /** Runs last, before anything is saved. Throwing undoes the change. */
  check?: (changed: Omit<Changed<T>, "tookBackup">) => void;
}

async function runAction(action: AppAction, form: FormData): Promise<{ redirectTo: string | null }> {
  let result: ActionResult;
  try {
    result = await action({ status: "idle" }, form);
  } catch (error) {
    if (error instanceof RedirectSignal) return { redirectTo: error.target };
    throw error;
  }
  if (result.status !== "success") throw new ChangeRefused(result.status === "error" ? result.message : "QueenPin gave no result, so nothing was saved.");
  return { redirectTo: null };
}

export function changeWorkspace<T>(location: WorkspaceLocation, work: (change: Change) => Promise<T>, { save, tag = "", signal, check }: ChangeOptions<T>): Promise<Changed<T>> {
  return inTurn(async () => {
    const { sqlite, filePath, identity } = openWorkspace(location, "write");
    const inApp = <R,>(run: (db: AppDatabase) => Promise<R>) => {
      const db = withTag(createDatabase(sqlite), tag);
      return withConnection({ sqlite, filePath, db }, () => run(db));
    };
    /** Does the whole change and leaves its transaction open. */
    const attempt = async () => {
      sqlite.exec("BEGIN IMMEDIATE");
      refuseIfReplaced(filePath, identity);
      const lastRow = sqlite.prepare(`SELECT coalesce(max(rowid), 0) FROM change_event`).pluck().get();
      const result = await inApp((db) => work({ db, sqlite, run: runAction }));
      const history = sqlite
        .prepare<unknown[], HistoryEntry>(`SELECT id, entity_type AS entityType, entity_id AS entityId, summary FROM change_event WHERE rowid > ? ORDER BY rowid`)
        .all(lastRow);
      check?.({ result, history });
      return { result, history };
    };
    try {
      refuseUnmarkedHistory(sqlite);
      const hadData = !isDatabaseEmpty(sqlite);
      let done = await attempt();
      if (!save) {
        sqlite.exec("ROLLBACK");
        return { ...done, tookBackup: false };
      }
      // Only a change that would succeed earns a backup. SQLite can't copy a database in mid-change, so the change is
      // undone, the backup taken, and the change made again from its first check, in case the app saved in between.
      const needsBackup = hadData && done.history.length > 0 && (await inApp(async () => isBackupDue()));
      if (needsBackup) {
        sqlite.exec("ROLLBACK");
        await inApp(takeBackup);
        done = await attempt();
      }
      refuseIfStopped(signal);
      sqlite.exec("COMMIT");
      return { ...done, tookBackup: needsBackup };
    } catch (error) {
      if (sqlite.inTransaction) sqlite.exec("ROLLBACK");
      if (isSqliteError(error)) refuseIfCaughtInSwap(error, filePath, identity);
      throw explainSqliteError(error, "write");
    } finally {
      sqlite.close();
    }
  }, signal);
}
