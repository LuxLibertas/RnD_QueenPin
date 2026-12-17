import { daysBetween, type CalendarDate } from "./calendar-date";

/** Why a backup was taken. It's part of the file name, so a backup says what it is wherever it's copied. */
export const BACKUP_LABELS = ["manual", "auto", "pre-migration", "pre-restore", "pre-reset"] as const;
export type BackupLabel = (typeof BACKUP_LABELS)[number];

export function isBackupLabel(value: string): value is BackupLabel {
  return (BACKUP_LABELS as readonly string[]).includes(value);
}

/**
 * An automatic backup is due when none has been taken, or the last one is at least `intervalDays` calendar days old.
 * Calendar days, so a daily backup taken at 9:05 is due again at 9:00 the next morning. An interval of 0 means off.
 * A last backup dated after today means the clock was wrong when it was taken, so a fresh one is due rather than
 * none until the clock catches up.
 */
export function isAutoBackupDue(lastAutoBackupOn: CalendarDate | null, today: CalendarDate, intervalDays: number): boolean {
  if (intervalDays <= 0) return false;
  if (lastAutoBackupOn === null) return true;
  const age = daysBetween(lastAutoBackupOn, today);
  return age >= intervalDays || age < 0;
}

export interface DatedBackup {
  fileName: string;
  label: BackupLabel | null;
  /** ISO timestamp. */
  takenAt: string;
}

/**
 * The automatic backups beyond the newest `keep`. Only automatic ones are ever pruned: manual backups, safety copies
 * and files the app didn't name are never touched.
 */
export function autoBackupsToPrune(backups: readonly DatedBackup[], keep: number): string[] {
  if (!Number.isInteger(keep) || keep < 1) throw new RangeError(`At least one automatic backup must be kept, not ${keep}.`);
  return backups
    .filter((backup) => backup.label === "auto")
    .toSorted((a, b) => b.takenAt.localeCompare(a.takenAt) || b.fileName.localeCompare(a.fileName))
    .slice(keep)
    .map((backup) => backup.fileName);
}

/**
 * With automatic backups on, the newest backup of any kind should be no older than the interval. If it is, they're
 * failing or the app hasn't been running. With them off there's no interval to measure against, so nothing is overdue.
 */
export function isBackupOverdue(lastBackupOn: CalendarDate | null, today: CalendarDate, intervalDays: number): boolean {
  if (intervalDays <= 0) return false;
  return lastBackupOn === null || daysBetween(lastBackupOn, today) > intervalDays;
}
