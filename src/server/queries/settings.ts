import { DEFAULT_SETTINGS, type AppSettings } from "@/domain/settings";
import type { CapacityDisplayUnit } from "@/domain/capacity";
import type { Currency } from "@/domain/vocabulary";
import type { Db } from "@/server/db/client";
import { settings } from "@/server/db/schema";
import { defaultBackupDir } from "@/server/paths";

/** Saved settings, or the defaults until something has been saved. */
export function getSettings(db: Db): AppSettings {
  const row = db.select().from(settings).get();
  if (!row) return DEFAULT_SETTINGS;
  return {
    capacityDisplay: row.capacityDisplay as CapacityDisplayUnit,
    standardHoursPerWeek: row.standardHoursPerWeek,
    milestoneLookaheadDays: row.milestoneLookaheadDays,
    gateLookaheadDays: row.gateLookaheadDays,
    staleAfterDays: row.staleAfterDays,
    maxSimultaneousPriorities: row.maxSimultaneousPriorities,
    overAllocationTolerancePercent: row.overAllocationTolerancePercent,
    criticalRiskScore: row.criticalRiskScore,
    backupDir: row.backupDir,
    utilisationWindowDays: row.utilisationWindowDays,
    hotspotMinEvents: row.hotspotMinEvents,
    hotspotWindowDays: row.hotspotWindowDays,
    planningHorizonMonths: row.planningHorizonMonths,
    snapshotIntervalDays: row.snapshotIntervalDays,
    currency: row.currency as Currency,
    budgetTolerancePercent: row.budgetTolerancePercent,
    autoBackupIntervalDays: row.autoBackupIntervalDays,
    autoBackupsKept: row.autoBackupsKept,
  };
}

/**
 * Reads only the backup folder, which every schema version has, so a safety backup still works on a database that's
 * behind on migrations and lacks newer settings columns.
 */
export function resolveBackupDir(db: Db): string {
  return db.select({ backupDir: settings.backupDir }).from(settings).get()?.backupDir ?? defaultBackupDir();
}
