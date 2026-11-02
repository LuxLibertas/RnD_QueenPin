ALTER TABLE `settings` ADD `utilisation_window_days` integer DEFAULT 28 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `hotspot_min_events` integer DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `hotspot_window_days` integer DEFAULT 7 NOT NULL;