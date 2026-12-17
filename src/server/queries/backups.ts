import { isBackupOverdue } from "@/domain/backups";
import { daysBetween, localCalendarDate } from "@/domain/calendar-date";
import type { AppSettings } from "@/domain/settings";
import { autoBackupStatus } from "@/server/data-transfer/auto-backup";
import { describeBackupFolderError, isOnSameDisk, listBackups, type BackupInfo } from "@/server/data-transfer/backup";

/** What the Backups card says about the backups as a whole. */
export interface BackupSummary {
  lastBackupAt: string | null;
  lastBackupAgeDays: number | null;
  /** Older than the automatic interval while the database holds data. */
  isOverdue: boolean;
  autoBackupIntervalDays: number;
  autoBackupsKept: number;
  /** Null when it couldn't be checked. */
  isOnSameDisk: boolean | null;
  /** Why the last automatic backup failed, if it did. */
  autoBackupFailure: string | null;
  /** Why the backup folder can't be listed, such as a removed drive or a file where the folder should be. */
  folderProblem: string | null;
}

/**
 * The backups in the folder, or the reason they can't be listed. Settings is where the folder is fixed, so a bad
 * folder must not stop it opening. Anything that isn't a folder problem is a bug, and still fails.
 */
function listOrExplain(backupDir: string): { backups: BackupInfo[]; folderProblem: string | null } {
  try {
    return { backups: listBackups(backupDir), folderProblem: null };
  } catch (error) {
    const folderProblem = describeBackupFolderError(error, backupDir);
    if (folderProblem === null) throw error;
    return { backups: [], folderProblem };
  }
}

/** The newest backups for the list, and the summary above it. An empty database has nothing to protect, so it's never overdue. */
export function getBackupOverview(input: {
  backupDir: string;
  dbPath: string;
  isDatabaseEmpty: boolean;
  settings: Pick<AppSettings, "autoBackupIntervalDays" | "autoBackupsKept">;
  now: Date;
}): { backups: BackupInfo[]; summary: BackupSummary } {
  const { backups, folderProblem } = listOrExplain(input.backupDir);
  const today = localCalendarDate(input.now);
  const newest = backups[0] ?? null;
  const newestOn = newest ? localCalendarDate(new Date(newest.modifiedAt)) : null;
  return {
    backups: backups.slice(0, 10),
    summary: {
      lastBackupAt: newest?.modifiedAt ?? null,
      lastBackupAgeDays: newestOn === null ? null : daysBetween(newestOn, today),
      isOverdue: !input.isDatabaseEmpty && isBackupOverdue(newestOn, today, input.settings.autoBackupIntervalDays),
      autoBackupIntervalDays: input.settings.autoBackupIntervalDays,
      autoBackupsKept: input.settings.autoBackupsKept,
      isOnSameDisk: isOnSameDisk(input.dbPath, input.backupDir),
      autoBackupFailure: autoBackupStatus()?.failure ?? null,
      folderProblem,
    },
  };
}
