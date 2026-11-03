CREATE TABLE `trend_snapshot` (
	`id` text PRIMARY KEY NOT NULL,
	`taken_on` text NOT NULL,
	`metrics_version` integer NOT NULL,
	`payload` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "trend_snapshot_taken_on_is_date" CHECK(date("taken_on") IS "taken_on"),
	CONSTRAINT "trend_snapshot_version_positive" CHECK("metrics_version" >= 1),
	CONSTRAINT "trend_snapshot_payload_is_json" CHECK(json_valid("payload"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `trend_snapshot_taken_on_unique` ON `trend_snapshot` (`taken_on`);--> statement-breakpoint
ALTER TABLE `settings` ADD `snapshot_interval_days` integer DEFAULT 7 NOT NULL;