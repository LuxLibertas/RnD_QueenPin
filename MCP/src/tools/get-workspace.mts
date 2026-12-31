// The workspace itself: its settings, its state, its backups, and what this session may do.
import { z } from "zod";
import type { AppSettings } from "@/domain/settings";
import { isDatabaseEmpty } from "@/server/data-transfer/tables";
import { appliedMigrations } from "@/server/db/migrate";
import { getBackupOverview } from "@/server/queries/backups";
import { getPortfolioCounts } from "@/server/queries/overview";
import { resolveBackupDir } from "@/server/queries/settings";
import { formatBytes, pluralise } from "@/ui/format";
import { BACKUP_LABELS_TEXT } from "@/ui/labels";
import { limited, readTool, type Session } from "./shared.mts";
import { localTime } from "./views.mts";
import { isFullPath } from "../workspace.mts";

/** The names on QueenPin's Settings page. Finance settings appear only with finance on. */
export function settingsView(settings: AppSettings, includeFinance: boolean) {
  const days = (count: number) => pluralise(count, "day");
  return {
    "Show capacity as": settings.capacityDisplay === "fte_percent" ? "% FTE" : "Hours per week",
    "Standard hours per week": settings.standardHoursPerWeek,
    "Milestone look-ahead": days(settings.milestoneLookaheadDays),
    "Gate look-ahead": days(settings.gateLookaheadDays),
    "Stale after": days(settings.staleAfterDays),
    "Utilisation window": days(settings.utilisationWindowDays),
    "Over-allocation tolerance": `${settings.overAllocationTolerancePercent}%`,
    "Maximum simultaneous priorities": settings.maxSimultaneousPriorities,
    "Critical risk score (probability × impact)": settings.criticalRiskScore,
    Hotspot: `At least ${settings.hotspotMinEvents} gates or critical milestones within ${days(settings.hotspotWindowDays)}`,
    "Planning horizon": pluralise(settings.planningHorizonMonths, "month"),
    "Days between trend snapshots": settings.snapshotIntervalDays,
    ...(includeFinance ? { Currency: settings.currency, "Budget tolerance": `${settings.budgetTolerancePercent}%` } : {}),
    "Backup folder": settings.backupDir ?? "The default: the backups folder beside the database",
    "Automatic backups": settings.autoBackupIntervalDays === 0 ? "Off" : `Every ${days(settings.autoBackupIntervalDays)} while QueenPin is running, keeping the newest ${settings.autoBackupsKept}`,
  };
}

function backupsView({ db, filePath, settings }: Session, isEmpty: boolean) {
  const backupDir = resolveBackupDir(db);
  if (!isFullPath(backupDir)) return { problem: "The backup folder in the settings isn't a full path, so only QueenPin itself can find it. The user can see the backups there, under Settings, or set a full path. Until then an AI can't change anything, because it can't back up first." };
  const { backups, summary } = getBackupOverview({ backupDir, dbPath: filePath, isDatabaseEmpty: isEmpty, settings, now: new Date() });
  return {
    lastTaken: summary.lastBackupAt === null ? null : localTime(summary.lastBackupAt),
    isOverdue: summary.isOverdue,
    isOnSameDiskAsDatabase: summary.isOnSameDisk,
    // The app's own message spells out the folder. Settings above already names one the user chose.
    ...(summary.folderProblem === null ? {} : { problem: "The backup folder can't be read. Check that its drive is connected, or choose another folder in QueenPin's Settings." }),
    newest: limited(
      backups.map((backup) => ({ taken: localTime(backup.modifiedAt), file: backup.fileName, kind: backup.label === null ? "Other" : BACKUP_LABELS_TEXT[backup.label], size: formatBytes(backup.sizeBytes) })),
      10,
      "Older ones are in the backup folder.",
    ),
    note: "If an automatic backup fails while QueenPin runs, only QueenPin itself shows the warning.",
  };
}

export const getWorkspace = readTool({
  name: "get_workspace",
  title: "Settings, backups and access",
  description: "QueenPin's settings and thresholds, how much the workspace holds, its backups, how to restore one, and what this session is allowed to do.",
  input: z.strictObject({}),
  withheld: "the currency and the budget tolerance are left out.",
  run: (session) => {
    const { db, sqlite, settings, config } = session;
    const isEmpty = isDatabaseEmpty(sqlite);
    return {
      thisSession: {
        canChangeTheWorkspace: config.allowChanges,
        ...(config.allowChanges ? { asksTheUserBeforePermanentChanges: config.askBeforePermanent } : {}),
        includesFinance: config.includeFinance,
        howToChange: "The user sets these in the AI app's settings for the extension, then restarts it. No tool can.",
      },
      settings: settingsView(settings, config.includeFinance),
      records: getPortfolioCounts(db),
      isEmpty,
      // Every migration is known to match by now (see workspace.mts), and their names sort in order.
      databaseVersion: appliedMigrations(sqlite).sort().at(-1),
      backups: backupsView(session, isEmpty),
      toRestore: "Only in QueenPin: open Settings, find Backups, press Restore beside the one you want and confirm. It replaces everything with that backup, after backing up the current data. For a backup kept elsewhere, use \"Restore from a backup file\" on the same page.",
    };
  },
});
