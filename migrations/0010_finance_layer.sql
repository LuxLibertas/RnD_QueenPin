CREATE TABLE `budget_baseline` (
	`id` text PRIMARY KEY NOT NULL,
	`work_item_id` text NOT NULL,
	`set_on` text NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	`supersedes_id` text,
	`total` integer NOT NULL,
	`amounts` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`work_item_id`) REFERENCES `work_item`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`supersedes_id`) REFERENCES `budget_baseline`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "budget_baseline_set_on_is_date" CHECK(date("set_on") IS "set_on"),
	CONSTRAINT "budget_baseline_amounts_is_json" CHECK(json_valid("amounts") AND json_type("amounts") = 'array'),
	CONSTRAINT "budget_baseline_total_non_negative" CHECK("total" >= 0),
	CONSTRAINT "budget_baseline_reason_for_rebaseline" CHECK("supersedes_id" IS NULL OR length(trim("reason")) > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `budget_baseline_supersedes_unique` ON `budget_baseline` (`supersedes_id`) WHERE "supersedes_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `budget_baseline_work_item_idx` ON `budget_baseline` (`work_item_id`);--> statement-breakpoint
CREATE TABLE `cost_line` (
	`id` text PRIMARY KEY NOT NULL,
	`work_item_id` text NOT NULL,
	`name` text NOT NULL,
	`category` text NOT NULL,
	`profile` text NOT NULL,
	`timing` text NOT NULL,
	`amount` integer,
	`from_month` text,
	`to_month` text,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`archived_at` text,
	FOREIGN KEY (`work_item_id`) REFERENCES `work_item`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "cost_line_category_valid" CHECK("category" IN ('materials', 'external_services', 'equipment', 'other')),
	CONSTRAINT "cost_line_profile_valid" CHECK("profile" IN ('monthly', 'spread', 'ramp_up', 'ramp_down', 'ramp_up_down', 'custom')),
	CONSTRAINT "cost_line_timing_valid" CHECK("timing" IN ('follows_work', 'set_months')),
	CONSTRAINT "cost_line_name_present" CHECK(length(trim("name")) > 0),
	CONSTRAINT "cost_line_amount_matches_profile" CHECK(("profile" = 'custom') = ("amount" IS NULL)),
	CONSTRAINT "cost_line_amount_range" CHECK("amount" IS NULL OR "amount" BETWEEN 0 AND 1000000000),
	CONSTRAINT "cost_line_custom_on_set_months" CHECK("profile" <> 'custom' OR "timing" = 'set_months'),
	CONSTRAINT "cost_line_months_match_timing" CHECK(("timing" = 'set_months' AND "from_month" IS NOT NULL AND "to_month" IS NOT NULL) OR ("timing" = 'follows_work' AND "from_month" IS NULL AND "to_month" IS NULL)),
	CONSTRAINT "cost_line_from_month_is_date" CHECK(date("from_month") IS "from_month"),
	CONSTRAINT "cost_line_to_month_is_date" CHECK(date("to_month") IS "to_month"),
	CONSTRAINT "cost_line_from_month_is_month" CHECK("from_month" IS NULL OR strftime('%d', "from_month") = '01'),
	CONSTRAINT "cost_line_to_month_is_month" CHECK("to_month" IS NULL OR strftime('%d', "to_month") = '01'),
	CONSTRAINT "cost_line_from_month_before_to_month" CHECK("to_month" IS NULL OR "from_month" IS NULL OR "from_month" <= "to_month")
);
--> statement-breakpoint
CREATE INDEX `cost_line_work_item_idx` ON `cost_line` (`work_item_id`);--> statement-breakpoint
CREATE TABLE `cost_line_month` (
	`cost_line_id` text NOT NULL,
	`month` text NOT NULL,
	`amount` integer NOT NULL,
	PRIMARY KEY(`cost_line_id`, `month`),
	FOREIGN KEY (`cost_line_id`) REFERENCES `cost_line`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "cost_line_month_month_is_date" CHECK(date("month") IS "month"),
	CONSTRAINT "cost_line_month_month_is_month" CHECK("month" IS NULL OR strftime('%d', "month") = '01'),
	CONSTRAINT "cost_line_month_amount_range" CHECK("amount" BETWEEN 0 AND 1000000000)
);
--> statement-breakpoint
CREATE TABLE `person_cost_rate` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`effective_from` text NOT NULL,
	`monthly_cost` integer NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "person_cost_rate_effective_from_is_date" CHECK(date("effective_from") IS "effective_from"),
	CONSTRAINT "person_cost_rate_effective_from_is_month" CHECK("effective_from" IS NULL OR strftime('%d', "effective_from") = '01'),
	CONSTRAINT "person_cost_rate_amount_range" CHECK("monthly_cost" BETWEEN 0 AND 1000000000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `person_cost_rate_person_month_unique` ON `person_cost_rate` (`person_id`,`effective_from`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_change_event` (
	`id` text PRIMARY KEY NOT NULL,
	`occurred_at` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`work_item_id` text,
	`action` text NOT NULL,
	`summary` text NOT NULL,
	`is_significant` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`work_item_id`) REFERENCES `work_item`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "change_event_entity_type_valid" CHECK("entity_type" IN ('objective', 'project', 'hypothesis', 'milestone', 'gate', 'person', 'allocation', 'requirement', 'unavailability', 'dependency', 'risk', 'decision', 'evidence', 'scenario', 'settings', 'cost_line', 'cost_rate', 'budget')),
	CONSTRAINT "change_event_is_significant_is_boolean" CHECK("is_significant" IN (0, 1))
);
--> statement-breakpoint
INSERT INTO `__new_change_event`("id", "occurred_at", "entity_type", "entity_id", "work_item_id", "action", "summary", "is_significant") SELECT "id", "occurred_at", "entity_type", "entity_id", "work_item_id", "action", "summary", "is_significant" FROM `change_event`;--> statement-breakpoint
DROP TABLE `change_event`;--> statement-breakpoint
ALTER TABLE `__new_change_event` RENAME TO `change_event`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `change_event_work_item_idx` ON `change_event` (`work_item_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `change_event_entity_idx` ON `change_event` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE INDEX `change_event_occurred_idx` ON `change_event` (`occurred_at`);--> statement-breakpoint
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
	CONSTRAINT "settings_single_row" CHECK("id" = 1),
	CONSTRAINT "settings_capacity_display_valid" CHECK("capacity_display" IN ('fte_percent', 'hours_per_week')),
	CONSTRAINT "settings_hours_positive" CHECK("standard_hours_per_week" > 0),
	CONSTRAINT "settings_lookahead_non_negative" CHECK("milestone_lookahead_days" >= 0 AND "gate_lookahead_days" >= 0),
	CONSTRAINT "settings_stale_positive" CHECK("stale_after_days" > 0),
	CONSTRAINT "settings_priorities_positive" CHECK("max_simultaneous_priorities" > 0),
	CONSTRAINT "settings_tolerance_non_negative" CHECK("over_allocation_tolerance_percent" >= 0),
	CONSTRAINT "settings_critical_risk_range" CHECK("critical_risk_score" BETWEEN 1 AND 25),
	CONSTRAINT "settings_currency_valid" CHECK("currency" IN ('GBP', 'EUR', 'USD', 'CHF')),
	CONSTRAINT "settings_budget_tolerance_range" CHECK("budget_tolerance_percent" BETWEEN 0 AND 100)
);
--> statement-breakpoint
-- Edited after generation: drizzle-kit copied the two new columns from the old table, which lacks them. They take their defaults.
INSERT INTO `__new_settings`("id", "capacity_display", "standard_hours_per_week", "milestone_lookahead_days", "gate_lookahead_days", "stale_after_days", "max_simultaneous_priorities", "over_allocation_tolerance_percent", "critical_risk_score", "backup_dir", "utilisation_window_days", "hotspot_min_events", "hotspot_window_days", "planning_horizon_months", "snapshot_interval_days") SELECT "id", "capacity_display", "standard_hours_per_week", "milestone_lookahead_days", "gate_lookahead_days", "stale_after_days", "max_simultaneous_priorities", "over_allocation_tolerance_percent", "critical_risk_score", "backup_dir", "utilisation_window_days", "hotspot_min_events", "hotspot_window_days", "planning_horizon_months", "snapshot_interval_days" FROM `settings`;--> statement-breakpoint
DROP TABLE `settings`;--> statement-breakpoint
ALTER TABLE `__new_settings` RENAME TO `settings`;