-- A scenario is a record of what was considered, so it's never deleted, and resolving it is final. Once it's resolved
-- its rows stay as they were. See ADR 0006. src/server/db/invariants.ts lists these for the invariant test.
--
-- The insert guard compares created_at rather than refusing outright, because an import inserts parents first: a
-- resolved scenario's own rows arrive after it, and they were created before it was resolved.
CREATE TRIGGER `scenario_no_delete` BEFORE DELETE ON `scenario`
BEGIN
	SELECT RAISE(ABORT, 'scenario cannot be deleted: discard it instead');
END;
--> statement-breakpoint
CREATE TRIGGER `scenario_no_replace` BEFORE INSERT ON `scenario`
WHEN EXISTS (SELECT 1 FROM `scenario` WHERE `id` = NEW.`id`)
BEGIN
	SELECT RAISE(ABORT, 'scenario records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
CREATE TRIGGER `scenario_key_is_fixed` BEFORE UPDATE OF `id` ON `scenario`
WHEN NEW.`id` <> OLD.`id`
BEGIN
	SELECT RAISE(ABORT, 'scenario records cannot be replaced: a key never changes');
END;
--> statement-breakpoint
CREATE TRIGGER `scenario_resolution_is_final` BEFORE UPDATE ON `scenario`
WHEN (OLD.`status` <> 'open' OR OLD.`resolved_at` IS NOT NULL) AND NEW.`id` = OLD.`id`
BEGIN
	SELECT RAISE(ABORT, 'A promoted or discarded scenario is final');
END;
--> statement-breakpoint
CREATE TRIGGER `scenario_resolution_is_dated` BEFORE UPDATE OF `status`, `resolved_at` ON `scenario`
WHEN (NEW.`status` = 'open') <> (NEW.`resolved_at` IS NULL)
BEGIN
	SELECT RAISE(ABORT, 'A scenario has a resolved date exactly when it is resolved');
END;
--> statement-breakpoint
CREATE TRIGGER `allocation_scenario_frozen_insert` BEFORE INSERT ON `allocation`
WHEN EXISTS (
	SELECT 1 FROM `scenario` AS s
	WHERE s.`id` = NEW.`scenario_id` AND s.`resolved_at` IS NOT NULL AND NEW.`created_at` > s.`resolved_at`
) OR EXISTS (
	SELECT 1 FROM `allocation` AS a
	INNER JOIN `scenario` AS s ON s.`id` = a.`scenario_id`
	WHERE a.`id` = NEW.`id` AND s.`resolved_at` IS NOT NULL
)
BEGIN
	SELECT RAISE(ABORT, 'A promoted or discarded scenario can no longer change');
END;
--> statement-breakpoint
CREATE TRIGGER `allocation_scenario_frozen_update` BEFORE UPDATE ON `allocation`
WHEN EXISTS (
	SELECT 1 FROM `scenario` AS s
	WHERE s.`id` IN (OLD.`scenario_id`, NEW.`scenario_id`) AND s.`resolved_at` IS NOT NULL
) OR EXISTS (
	SELECT 1 FROM `allocation` AS a
	INNER JOIN `scenario` AS s ON s.`id` = a.`scenario_id`
	WHERE a.`id` = NEW.`id` AND a.`id` <> OLD.`id` AND s.`resolved_at` IS NOT NULL
)
BEGIN
	SELECT RAISE(ABORT, 'A promoted or discarded scenario can no longer change');
END;
--> statement-breakpoint
CREATE TRIGGER `allocation_scenario_frozen_delete` BEFORE DELETE ON `allocation`
WHEN EXISTS (
	SELECT 1 FROM `scenario` AS s
	WHERE s.`id` = OLD.`scenario_id` AND s.`resolved_at` IS NOT NULL
)
BEGIN
	SELECT RAISE(ABORT, 'A promoted or discarded scenario can no longer change');
END;
