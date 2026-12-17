import fs from "node:fs";
import path from "node:path";
import { autoBackupsToPrune, isAutoBackupDue } from "@/domain/backups";
import { localCalendarDate } from "@/domain/calendar-date";
import type { AppSettings } from "@/domain/settings";
import { getConnection, type Sqlite } from "@/server/db/client";
import { getSettings, resolveBackupDir } from "@/server/queries/settings";
import { backupDatabase, describeBackupFolderError, exclusive, listBackups } from "./backup";
import { isDatabaseEmpty } from "./tables";

export type AutoBackupOutcome =
  | { kind: "off" }
  | { kind: "empty" }
  | { kind: "not-due" }
  | { kind: "taken"; filePath: string; pruned: string[] };

/**
 * Takes an automatic backup if one is due, then deletes the automatic backups beyond the newest `autoBackupsKept`.
 * An empty database isn't backed up: there's nothing to lose, and it would only push real backups out.
 */
export async function autoBackupIfDue(input: {
  sqlite: Sqlite;
  backupDir: string;
  settings: Pick<AppSettings, "autoBackupIntervalDays" | "autoBackupsKept">;
  now: Date;
}): Promise<AutoBackupOutcome> {
  const { sqlite, backupDir, settings, now } = input;
  if (settings.autoBackupIntervalDays <= 0) return { kind: "off" };
  if (isDatabaseEmpty(sqlite)) return { kind: "empty" };

  const lastAuto = listBackups(backupDir).find((backup) => backup.label === "auto");
  const lastAutoOn = lastAuto ? localCalendarDate(new Date(lastAuto.modifiedAt)) : null;
  if (!isAutoBackupDue(lastAutoOn, localCalendarDate(now), settings.autoBackupIntervalDays)) return { kind: "not-due" };

  const filePath = await backupDatabase(sqlite, backupDir, "auto");
  const dated = listBackups(backupDir).map(({ fileName, label, modifiedAt }) => ({ fileName, label, takenAt: modifiedAt }));
  // The backup just taken is the newest, so it's always kept; the filter only guards against a clock that jumped.
  const pruned = autoBackupsToPrune(dated, settings.autoBackupsKept).filter((fileName) => fileName !== path.basename(filePath));
  for (const fileName of pruned) fs.rmSync(path.join(backupDir, fileName));
  return { kind: "taken", filePath, pruned };
}

export interface AutoBackupStatus {
  checkedAt: string;
  /** Why the last attempt failed, in a sentence; null when it worked or nothing was due. */
  failure: string | null;
}

/** How often the running app checks whether a backup is due. Backups themselves follow the Settings interval. */
const CHECK_EVERY_MS = 60 * 60 * 1000;

// On globalThis, because instrumentation and the routes are separate bundles with their own module copies.
const holder = globalThis as typeof globalThis & { __rndAutoBackup?: { status: AutoBackupStatus | null; started: boolean } };

function state() {
  holder.__rndAutoBackup ??= { status: null, started: false };
  return holder.__rndAutoBackup;
}

/** The last check's result, read from memory so a page never waits on the backup folder. Null before the first check. */
export function autoBackupStatus(): AutoBackupStatus | null {
  return state().status;
}

/**
 * One scheduled check. A failure can't reach an error page, as no request is waiting for it, so it's logged and kept
 * as the status, which every page shows until a later check succeeds.
 */
export async function runScheduledAutoBackup(now: Date = new Date()): Promise<AutoBackupOutcome | null> {
  let backupDir: string | null = null;
  try {
    const outcome = await exclusive(async () => {
      const { sqlite, db } = getConnection();
      backupDir = resolveBackupDir(db);
      return autoBackupIfDue({ sqlite, backupDir, settings: getSettings(db), now });
    });
    state().status = { checkedAt: now.toISOString(), failure: null };
    if (outcome.kind === "taken") {
      console.log(`Automatic backup saved to ${outcome.filePath}${outcome.pruned.length > 0 ? `, ${outcome.pruned.length} older removed` : ""}`);
    }
    return outcome;
  } catch (error) {
    const reason = (backupDir !== null ? describeBackupFolderError(error, backupDir) : null) ?? (error instanceof Error ? error.message : String(error));
    state().status = { checkedAt: now.toISOString(), failure: reason };
    console.error("Automatic backup failed:", error);
    return null;
  }
}

/** Checks now, then hourly, for as long as the app runs. Safe to call twice: a dev reload doesn't start a second timer. */
export function startAutoBackups(): void {
  const current = state();
  if (current.started) return;
  current.started = true;
  void runScheduledAutoBackup();
  setInterval(() => void runScheduledAutoBackup(), CHECK_EVERY_MS).unref();
}
