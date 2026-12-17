PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`capacity_display` text NOT NULL,
	`standard_hours_per_week` real NOT NULL,
	`milestone_lookahead_days` integer NOT NULL,
	`gate_lookahead_days` integer NOT NULL,
	`stale_after_days` integer NOT NULL,
	`max_simultaneous_priorities` integer NOT NULL,
	`over_allocation_tolerance_percent` real NOT NULL,
	`critical_risk_score` integer NOT NULL,
	`backup_dir` text,
	`utilisation_window_days` integer DEFAULT 28 NOT NULL,
	`hotspot_min_events` integer DEFAULT 3 NOT NULL,
	`hotspot_window_days` integer DEFAULT 7 NOT NULL,
	`planning_horizon_months` integer DEFAULT 6 NOT NULL,
	`snapshot_interval_days` integer DEFAULT 7 NOT NULL,
	`currency` text DEFAULT 'GBP' NOT NULL,
	`budget_tolerance_percent` integer DEFAULT 5 NOT NULL,
	`auto_backup_interval_days` integer DEFAULT 1 NOT NULL,
	`auto_backups_kept` integer DEFAULT 14 NOT NULL,
	CONSTRAINT "settings_single_row" CHECK("id" = 1),
	CONSTRAINT "settings_capacity_display_valid" CHECK("capacity_display" IN ('fte_percent', 'hours_per_week')),
	CONSTRAINT "settings_hours_positive" CHECK("standard_hours_per_week" > 0),
	CONSTRAINT "settings_lookahead_non_negative" CHECK("milestone_lookahead_days" >= 0 AND "gate_lookahead_days" >= 0),
	CONSTRAINT "settings_stale_positive" CHECK("stale_after_days" > 0),
	CONSTRAINT "settings_priorities_positive" CHECK("max_simultaneous_priorities" > 0),
	CONSTRAINT "settings_tolerance_non_negative" CHECK("over_allocation_tolerance_percent" >= 0),
	CONSTRAINT "settings_critical_risk_range" CHECK("critical_risk_score" BETWEEN 1 AND 25),
	CONSTRAINT "settings_currency_valid" CHECK("currency" IN ('GBP', 'EUR', 'USD', 'CHF')),
	CONSTRAINT "settings_budget_tolerance_range" CHECK("budget_tolerance_percent" BETWEEN 0 AND 100),
	CONSTRAINT "settings_auto_backup_interval_non_negative" CHECK("auto_backup_interval_days" >= 0),
	CONSTRAINT "settings_auto_backups_kept_positive" CHECK("auto_backups_kept" >= 1)
);
--> statement-breakpoint
INSERT INTO `__new_settings`("id", "capacity_display", "standard_hours_per_week", "milestone_lookahead_days", "gate_lookahead_days", "stale_after_days", "max_simultaneous_priorities", "over_allocation_tolerance_percent", "critical_risk_score", "backup_dir", "utilisation_window_days", "hotspot_min_events", "hotspot_window_days", "planning_horizon_months", "snapshot_interval_days", "currency", "budget_tolerance_percent") SELECT "id", "capacity_display", "standard_hours_per_week", "milestone_lookahead_days", "gate_lookahead_days", "stale_after_days", "max_simultaneous_priorities", "over_allocation_tolerance_percent", "critical_risk_score", "backup_dir", "utilisation_window_days", "hotspot_min_events", "hotspot_window_days", "planning_horizon_months", "snapshot_interval_days", "currency", "budget_tolerance_percent" FROM `settings`;--> statement-breakpoint
DROP TABLE `settings`;--> statement-breakpoint
ALTER TABLE `__new_settings` RENAME TO `settings`;--> statement-breakpoint
PRAGMA foreign_keys=ON;