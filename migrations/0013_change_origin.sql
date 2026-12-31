-- Written by hand in place of drizzle-kit's version, which rebuilt both tables. Adding a column leaves every permanent
-- record and trigger where it is. Everything recorded before this was done by a person in the app.
ALTER TABLE `change_event` ADD COLUMN `origin` text DEFAULT 'person' NOT NULL CONSTRAINT "change_event_origin_valid" CHECK("origin" IN ('person', 'ai'));--> statement-breakpoint
ALTER TABLE `trend_snapshot` ADD COLUMN `origin` text DEFAULT 'person' NOT NULL CONSTRAINT "trend_snapshot_origin_valid" CHECK("origin" IN ('person', 'ai'));
