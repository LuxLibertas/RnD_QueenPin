-- What was really spent is history, so it's append-only like every other record of what happened. See ADR 0008.
-- src/server/db/invariants.ts lists these for the invariant test.
CREATE TRIGGER `actual_consumption_no_update` BEFORE UPDATE ON `actual_consumption`
BEGIN
	SELECT RAISE(ABORT, 'actual_consumption is append-only: add a new record instead of editing');
END;
--> statement-breakpoint
CREATE TRIGGER `actual_consumption_no_delete` BEFORE DELETE ON `actual_consumption`
BEGIN
	SELECT RAISE(ABORT, 'actual_consumption is append-only: records cannot be deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `actual_consumption_no_replace` BEFORE INSERT ON `actual_consumption`
WHEN EXISTS (SELECT 1 FROM `actual_consumption` WHERE `id` = NEW.`id`) OR EXISTS (SELECT 1 FROM `actual_consumption` WHERE `supersedes_id` = NEW.`supersedes_id`)
BEGIN
	SELECT RAISE(ABORT, 'actual_consumption records cannot be replaced: add a new record instead');
END;
