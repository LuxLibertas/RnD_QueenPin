import type { CapacityDisplayUnit } from "./capacity";
import type { Currency } from "./vocabulary";

/** Thresholds and display preferences. Components read these; they never hard-code a threshold. */
export interface AppSettings {
  capacityDisplay: CapacityDisplayUnit;
  standardHoursPerWeek: number;
  milestoneLookaheadDays: number;
  gateLookaheadDays: number;
  staleAfterDays: number;
  maxSimultaneousPriorities: number;
  overAllocationTolerancePercent: number;
  criticalRiskScore: number;
  backupDir: string | null;
  utilisationWindowDays: number;
  hotspotMinEvents: number;
  hotspotWindowDays: number;
  /** How far ahead the allocation view and scenario comparisons look. */
  planningHorizonMonths: number;
  /** A trend snapshot is taken when the app is opened and the last one is at least this old. */
  snapshotIntervalDays: number;
  /** Money is shown in this currency. Changing it relabels amounts; it doesn't convert them. */
  currency: Currency;
  /** A forecast more than this whole percentage over its budget is flagged. */
  budgetTolerancePercent: number;
  /** An automatic backup is taken while the app runs once the last one is this many days old. 0 turns them off. */
  autoBackupIntervalDays: number;
  /** How many automatic backups are kept. Older ones are deleted; other backups never are. */
  autoBackupsKept: number;
}

export const DEFAULT_SETTINGS: AppSettings = {
  capacityDisplay: "fte_percent",
  standardHoursPerWeek: 40,
  milestoneLookaheadDays: 30,
  gateLookaheadDays: 30,
  staleAfterDays: 30,
  maxSimultaneousPriorities: 3,
  overAllocationTolerancePercent: 0,
  criticalRiskScore: 15,
  backupDir: null,
  utilisationWindowDays: 28,
  hotspotMinEvents: 3,
  hotspotWindowDays: 7,
  planningHorizonMonths: 6,
  snapshotIntervalDays: 7,
  currency: "GBP",
  budgetTolerancePercent: 5,
  autoBackupIntervalDays: 1,
  autoBackupsKept: 14,
};
