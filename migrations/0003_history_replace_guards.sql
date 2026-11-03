-- INSERT OR REPLACE and UPDATE OR REPLACE remove a row without firing delete triggers, so the rules in 0001 could be
-- got round by replacing a row. These close that. See ADR 0004. src/server/db/invariants.ts lists them for the invariant test.
CREATE TRIGGER `change_event_no_replace` BEFORE INSERT ON `change_event`
WHEN EXISTS (SELECT 1 FROM `change_event` WHERE `id` = NEW.`id`)
BEGIN
	SELECT RAISE(ABORT, 'change_event records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
CREATE TRIGGER `criterion_measurement_no_replace` BEFORE INSERT ON `criterion_measurement`
WHEN EXISTS (SELECT 1 FROM `criterion_measurement` WHERE `id` = NEW.`id`)
BEGIN
	SELECT RAISE(ABORT, 'criterion_measurement records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
CREATE TRIGGER `criterion_version_no_replace` BEFORE INSERT ON `criterion_version`
WHEN EXISTS (SELECT 1 FROM `criterion_version` WHERE `objective_version_id` = NEW.`objective_version_id` AND `criterion_id` = NEW.`criterion_id`)
BEGIN
	SELECT RAISE(ABORT, 'criterion_version records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
CREATE TRIGGER `decision_log_no_replace` BEFORE INSERT ON `decision_log`
WHEN EXISTS (SELECT 1 FROM `decision_log` WHERE `id` = NEW.`id`)
BEGIN
	SELECT RAISE(ABORT, 'decision_log records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
CREATE TRIGGER `evidence_no_replace` BEFORE INSERT ON `evidence`
WHEN EXISTS (SELECT 1 FROM `evidence` WHERE `id` = NEW.`id`)
BEGIN
	SELECT RAISE(ABORT, 'evidence records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
CREATE TRIGGER `gate_no_replace` BEFORE INSERT ON `gate`
WHEN EXISTS (SELECT 1 FROM `gate` WHERE `id` = NEW.`id`)
BEGIN
	SELECT RAISE(ABORT, 'gate records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
CREATE TRIGGER `gate_criterion_no_replace` BEFORE INSERT ON `gate_criterion`
WHEN EXISTS (SELECT 1 FROM `gate_criterion` WHERE `id` = NEW.`id`)
BEGIN
	SELECT RAISE(ABORT, 'gate_criterion records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
CREATE TRIGGER `gate_decision_no_replace` BEFORE INSERT ON `gate_decision`
WHEN EXISTS (SELECT 1 FROM `gate_decision` WHERE `id` = NEW.`id`)
BEGIN
	SELECT RAISE(ABORT, 'gate_decision records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
CREATE TRIGGER `hypothesis_no_replace` BEFORE INSERT ON `hypothesis`
WHEN EXISTS (SELECT 1 FROM `hypothesis` WHERE `id` = NEW.`id`)
BEGIN
	SELECT RAISE(ABORT, 'hypothesis records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
CREATE TRIGGER `milestone_no_replace` BEFORE INSERT ON `milestone`
WHEN EXISTS (SELECT 1 FROM `milestone` WHERE `id` = NEW.`id`)
BEGIN
	SELECT RAISE(ABORT, 'milestone records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
CREATE TRIGGER `objective_no_replace` BEFORE INSERT ON `objective`
WHEN EXISTS (SELECT 1 FROM `objective` WHERE `work_item_id` = NEW.`work_item_id`)
BEGIN
	SELECT RAISE(ABORT, 'objective records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
CREATE TRIGGER `objective_version_no_replace` BEFORE INSERT ON `objective_version`
WHEN EXISTS (SELECT 1 FROM `objective_version` WHERE `id` = NEW.`id`) OR EXISTS (SELECT 1 FROM `objective_version` WHERE `objective_id` = NEW.`objective_id` AND `version_no` = NEW.`version_no`)
BEGIN
	SELECT RAISE(ABORT, 'objective_version records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
CREATE TRIGGER `person_no_replace` BEFORE INSERT ON `person`
WHEN EXISTS (SELECT 1 FROM `person` WHERE `id` = NEW.`id`)
BEGIN
	SELECT RAISE(ABORT, 'person records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
CREATE TRIGGER `progress_signal_no_replace` BEFORE INSERT ON `progress_signal`
WHEN EXISTS (SELECT 1 FROM `progress_signal` WHERE `id` = NEW.`id`)
BEGIN
	SELECT RAISE(ABORT, 'progress_signal records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
CREATE TRIGGER `project_no_replace` BEFORE INSERT ON `project`
WHEN EXISTS (SELECT 1 FROM `project` WHERE `work_item_id` = NEW.`work_item_id`)
BEGIN
	SELECT RAISE(ABORT, 'project records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
CREATE TRIGGER `rebaseline_no_replace` BEFORE INSERT ON `rebaseline`
WHEN EXISTS (SELECT 1 FROM `rebaseline` WHERE `id` = NEW.`id`)
BEGIN
	SELECT RAISE(ABORT, 'rebaseline records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
CREATE TRIGGER `risk_no_replace` BEFORE INSERT ON `risk`
WHEN EXISTS (SELECT 1 FROM `risk` WHERE `id` = NEW.`id`)
BEGIN
	SELECT RAISE(ABORT, 'risk records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
CREATE TRIGGER `work_item_no_replace` BEFORE INSERT ON `work_item`
WHEN EXISTS (SELECT 1 FROM `work_item` WHERE `id` = NEW.`id`)
BEGIN
	SELECT RAISE(ABORT, 'work_item records cannot be replaced: add a new record instead');
END;
--> statement-breakpoint
CREATE TRIGGER `evidence_key_is_fixed` BEFORE UPDATE OF `id` ON `evidence`
WHEN NEW.`id` <> OLD.`id`
BEGIN
	SELECT RAISE(ABORT, 'evidence records cannot be replaced: a key never changes');
END;
--> statement-breakpoint
CREATE TRIGGER `gate_key_is_fixed` BEFORE UPDATE OF `id` ON `gate`
WHEN NEW.`id` <> OLD.`id`
BEGIN
	SELECT RAISE(ABORT, 'gate records cannot be replaced: a key never changes');
END;
--> statement-breakpoint
CREATE TRIGGER `hypothesis_key_is_fixed` BEFORE UPDATE OF `id` ON `hypothesis`
WHEN NEW.`id` <> OLD.`id`
BEGIN
	SELECT RAISE(ABORT, 'hypothesis records cannot be replaced: a key never changes');
END;
--> statement-breakpoint
CREATE TRIGGER `milestone_key_is_fixed` BEFORE UPDATE OF `id` ON `milestone`
WHEN NEW.`id` <> OLD.`id`
BEGIN
	SELECT RAISE(ABORT, 'milestone records cannot be replaced: a key never changes');
END;
--> statement-breakpoint
CREATE TRIGGER `objective_key_is_fixed` BEFORE UPDATE OF `work_item_id` ON `objective`
WHEN NEW.`work_item_id` <> OLD.`work_item_id`
BEGIN
	SELECT RAISE(ABORT, 'objective records cannot be replaced: a key never changes');
END;
--> statement-breakpoint
CREATE TRIGGER `person_key_is_fixed` BEFORE UPDATE OF `id` ON `person`
WHEN NEW.`id` <> OLD.`id`
BEGIN
	SELECT RAISE(ABORT, 'person records cannot be replaced: a key never changes');
END;
--> statement-breakpoint
CREATE TRIGGER `project_key_is_fixed` BEFORE UPDATE OF `work_item_id` ON `project`
WHEN NEW.`work_item_id` <> OLD.`work_item_id`
BEGIN
	SELECT RAISE(ABORT, 'project records cannot be replaced: a key never changes');
END;
--> statement-breakpoint
CREATE TRIGGER `risk_key_is_fixed` BEFORE UPDATE OF `id` ON `risk`
WHEN NEW.`id` <> OLD.`id`
BEGIN
	SELECT RAISE(ABORT, 'risk records cannot be replaced: a key never changes');
END;
--> statement-breakpoint
CREATE TRIGGER `work_item_key_is_fixed` BEFORE UPDATE OF `id` ON `work_item`
WHEN NEW.`id` <> OLD.`id`
BEGIN
	SELECT RAISE(ABORT, 'work_item records cannot be replaced: a key never changes');
END;
