CREATE TABLE `actual_consumption` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`work_item_id` text NOT NULL,
	`month` text NOT NULL,
	`mfte` integer NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`supersedes_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`work_item_id`) REFERENCES `work_item`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`supersedes_id`) REFERENCES `actual_consumption`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "actual_consumption_month_is_date" CHECK(date("month") IS "month"),
	CONSTRAINT "actual_consumption_month_is_first" CHECK(strftime('%d', "month") = '01'),
	CONSTRAINT "actual_consumption_mfte_valid" CHECK("mfte" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `actual_consumption_supersedes_unique` ON `actual_consumption` (`supersedes_id`) WHERE "supersedes_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `actual_consumption_key_idx` ON `actual_consumption` (`person_id`,`work_item_id`,`month`);--> statement-breakpoint
CREATE INDEX `actual_consumption_work_item_idx` ON `actual_consumption` (`work_item_id`,`month`);