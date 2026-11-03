-- A snapshot is a frozen record of how things stood on a day, so it's append-only. See ADR 0007.
-- src/server/db/invariants.ts lists these for the invariant test.
CREATE TRIGGER `trend_snapshot_no_update` BEFORE UPDATE ON `trend_snapshot`
BEGIN
	SELECT RAISE(ABORT, 'trend_snapshot is append-only: add a new record instead of editing');
END;
--> statement-breakpoint
CREATE TRIGGER `trend_snapshot_no_delete` BEFORE DELETE ON `trend_snapshot`
BEGIN
	SELECT RAISE(ABORT, 'trend_snapshot is append-only: records cannot be deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `trend_snapshot_no_replace` BEFORE INSERT ON `trend_snapshot`
WHEN EXISTS (SELECT 1 FROM `trend_snapshot` WHERE `id` = NEW.`id`) OR EXISTS (SELECT 1 FROM `trend_snapshot` WHERE `taken_on` = NEW.`taken_on`)
BEGIN
	SELECT RAISE(ABORT, 'trend_snapshot records cannot be replaced: add a new record instead');
END;
