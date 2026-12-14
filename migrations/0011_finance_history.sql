-- Finance history rules (ADR 0011). src/server/db/invariants.ts lists them for the invariant test.
--
-- 0010 rebuilt change_event to widen its entity types, and a rebuild drops a table's triggers, so its
-- append-only guards are recreated here exactly as 0001 and 0003 made them.
CREATE TRIGGER `change_event_no_update` BEFORE UPDATE ON `change_event`
BEGIN
	SELECT RAISE(ABORT, 'change_event is append-only: add a new record instead of editing');
END;
--> statement-breakpoint
CREATE TRIGGER `change_event_no_delete` BEFORE DELETE ON `change_event`
BEGIN
	SELECT RAISE(ABORT, 'change_event is append-only: records cannot be deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `change_event_no_replace` BEFORE INSERT ON `change_event`
WHEN EXISTS (SELECT 1 FROM `change_event` WHERE `id` = NEW.`id`)
BEGIN
	SELECT RAISE(ABORT, 'change_event records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
-- A budget is frozen when it's set. A new one supersedes the last, and both stay.
CREATE TRIGGER `budget_baseline_no_update` BEFORE UPDATE ON `budget_baseline`
BEGIN
	SELECT RAISE(ABORT, 'budget_baseline is append-only: add a new record instead of editing');
END;
--> statement-breakpoint
CREATE TRIGGER `budget_baseline_no_delete` BEFORE DELETE ON `budget_baseline`
BEGIN
	SELECT RAISE(ABORT, 'budget_baseline is append-only: records cannot be deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `budget_baseline_no_replace` BEFORE INSERT ON `budget_baseline`
WHEN EXISTS (SELECT 1 FROM `budget_baseline` WHERE `id` = NEW.`id`) OR EXISTS (SELECT 1 FROM `budget_baseline` WHERE `supersedes_id` = NEW.`supersedes_id`)
BEGIN
	SELECT RAISE(ABORT, 'budget_baseline records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
-- Only a re-baseline of the budget in force changes a budget: a work item's first budget supersedes nothing, and
-- every later one supersedes the standing budget of the same work item. A row whose id exists is left to
-- budget_baseline_no_replace, so a replace attempt gets that message.
CREATE TRIGGER `budget_baseline_supersedes_standing` BEFORE INSERT ON `budget_baseline`
WHEN NOT EXISTS (SELECT 1 FROM `budget_baseline` WHERE `id` = NEW.`id`) AND ((NEW.`supersedes_id` IS NULL AND EXISTS (SELECT 1 FROM `budget_baseline` WHERE `work_item_id` = NEW.`work_item_id`))
	OR (NEW.`supersedes_id` IS NOT NULL AND NOT EXISTS (
		SELECT 1 FROM `budget_baseline` AS standing
		WHERE standing.`id` = NEW.`supersedes_id` AND standing.`work_item_id` = NEW.`work_item_id`
			AND NOT EXISTS (SELECT 1 FROM `budget_baseline` AS later WHERE later.`supersedes_id` = standing.`id`)
	)))
BEGIN
	SELECT RAISE(ABORT, 'A budget can only change through a re-baseline of the budget in force');
END;
--> statement-breakpoint
-- Cost lines are archived, never deleted.
CREATE TRIGGER `cost_line_no_delete` BEFORE DELETE ON `cost_line`
BEGIN
	SELECT RAISE(ABORT, 'cost_line cannot be deleted: archive it instead');
END;
--> statement-breakpoint
CREATE TRIGGER `cost_line_no_replace` BEFORE INSERT ON `cost_line`
WHEN EXISTS (SELECT 1 FROM `cost_line` WHERE `id` = NEW.`id`)
BEGIN
	SELECT RAISE(ABORT, 'cost_line records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
CREATE TRIGGER `cost_line_key_is_fixed` BEFORE UPDATE OF `id` ON `cost_line`
WHEN NEW.`id` <> OLD.`id`
BEGIN
	SELECT RAISE(ABORT, 'cost_line records cannot be replaced: a key never changes');
END;
