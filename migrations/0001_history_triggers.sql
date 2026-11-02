-- Rules that must hold even against direct SQL. See ADR 0004. src/server/db/invariants.ts lists them for the test that catches a rebuild dropping one.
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
CREATE TRIGGER `criterion_measurement_no_update` BEFORE UPDATE ON `criterion_measurement`
BEGIN
	SELECT RAISE(ABORT, 'criterion_measurement is append-only: add a new record instead of editing');
END;
--> statement-breakpoint
CREATE TRIGGER `criterion_measurement_no_delete` BEFORE DELETE ON `criterion_measurement`
BEGIN
	SELECT RAISE(ABORT, 'criterion_measurement is append-only: records cannot be deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `criterion_version_no_update` BEFORE UPDATE ON `criterion_version`
BEGIN
	SELECT RAISE(ABORT, 'criterion_version is append-only: add a new record instead of editing');
END;
--> statement-breakpoint
CREATE TRIGGER `criterion_version_no_delete` BEFORE DELETE ON `criterion_version`
BEGIN
	SELECT RAISE(ABORT, 'criterion_version is append-only: records cannot be deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `decision_log_no_update` BEFORE UPDATE ON `decision_log`
BEGIN
	SELECT RAISE(ABORT, 'decision_log is append-only: add a new record instead of editing');
END;
--> statement-breakpoint
CREATE TRIGGER `decision_log_no_delete` BEFORE DELETE ON `decision_log`
BEGIN
	SELECT RAISE(ABORT, 'decision_log is append-only: records cannot be deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `gate_criterion_no_update` BEFORE UPDATE ON `gate_criterion`
BEGIN
	SELECT RAISE(ABORT, 'gate_criterion is append-only: add a new record instead of editing');
END;
--> statement-breakpoint
CREATE TRIGGER `gate_criterion_no_delete` BEFORE DELETE ON `gate_criterion`
BEGIN
	SELECT RAISE(ABORT, 'gate_criterion is append-only: records cannot be deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `gate_decision_no_update` BEFORE UPDATE ON `gate_decision`
BEGIN
	SELECT RAISE(ABORT, 'gate_decision is append-only: add a new record instead of editing');
END;
--> statement-breakpoint
CREATE TRIGGER `gate_decision_no_delete` BEFORE DELETE ON `gate_decision`
BEGIN
	SELECT RAISE(ABORT, 'gate_decision is append-only: records cannot be deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `objective_version_no_update` BEFORE UPDATE ON `objective_version`
BEGIN
	SELECT RAISE(ABORT, 'objective_version is append-only: add a new record instead of editing');
END;
--> statement-breakpoint
CREATE TRIGGER `objective_version_no_delete` BEFORE DELETE ON `objective_version`
BEGIN
	SELECT RAISE(ABORT, 'objective_version is append-only: records cannot be deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `progress_signal_no_update` BEFORE UPDATE ON `progress_signal`
BEGIN
	SELECT RAISE(ABORT, 'progress_signal is append-only: add a new record instead of editing');
END;
--> statement-breakpoint
CREATE TRIGGER `progress_signal_no_delete` BEFORE DELETE ON `progress_signal`
BEGIN
	SELECT RAISE(ABORT, 'progress_signal is append-only: records cannot be deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `rebaseline_no_update` BEFORE UPDATE ON `rebaseline`
BEGIN
	SELECT RAISE(ABORT, 'rebaseline is append-only: add a new record instead of editing');
END;
--> statement-breakpoint
CREATE TRIGGER `rebaseline_no_delete` BEFORE DELETE ON `rebaseline`
BEGIN
	SELECT RAISE(ABORT, 'rebaseline is append-only: records cannot be deleted');
END;
--> statement-breakpoint
CREATE TRIGGER `evidence_no_delete` BEFORE DELETE ON `evidence`
BEGIN
	SELECT RAISE(ABORT, 'evidence cannot be deleted: archive it instead');
END;
--> statement-breakpoint
CREATE TRIGGER `gate_no_delete` BEFORE DELETE ON `gate`
BEGIN
	SELECT RAISE(ABORT, 'gate cannot be deleted: archive it instead');
END;
--> statement-breakpoint
CREATE TRIGGER `hypothesis_no_delete` BEFORE DELETE ON `hypothesis`
BEGIN
	SELECT RAISE(ABORT, 'hypothesis cannot be deleted: archive it instead');
END;
--> statement-breakpoint
CREATE TRIGGER `milestone_no_delete` BEFORE DELETE ON `milestone`
BEGIN
	SELECT RAISE(ABORT, 'milestone cannot be deleted: archive it instead');
END;
--> statement-breakpoint
CREATE TRIGGER `objective_no_delete` BEFORE DELETE ON `objective`
BEGIN
	SELECT RAISE(ABORT, 'objective cannot be deleted: archive it instead');
END;
--> statement-breakpoint
CREATE TRIGGER `person_no_delete` BEFORE DELETE ON `person`
BEGIN
	SELECT RAISE(ABORT, 'person cannot be deleted: archive it instead');
END;
--> statement-breakpoint
CREATE TRIGGER `project_no_delete` BEFORE DELETE ON `project`
BEGIN
	SELECT RAISE(ABORT, 'project cannot be deleted: archive it instead');
END;
--> statement-breakpoint
CREATE TRIGGER `risk_no_delete` BEFORE DELETE ON `risk`
BEGIN
	SELECT RAISE(ABORT, 'risk cannot be deleted: archive it instead');
END;
--> statement-breakpoint
CREATE TRIGGER `work_item_no_delete` BEFORE DELETE ON `work_item`
BEGIN
	SELECT RAISE(ABORT, 'work_item cannot be deleted: archive it instead');
END;
--> statement-breakpoint
CREATE TRIGGER `milestone_baseline_guard` BEFORE UPDATE OF `baseline_date` ON `milestone`
WHEN OLD.`baseline_date` IS NOT NULL AND NEW.`baseline_date` IS NOT OLD.`baseline_date` AND NOT EXISTS (
	SELECT 1 FROM (
		SELECT `old_date`, `new_date` FROM `rebaseline`
		WHERE `milestone_id` = NEW.`id` AND `field` = 'date'
		ORDER BY rowid DESC LIMIT 1
	) AS latest
	WHERE latest.`old_date` = OLD.`baseline_date` AND latest.`new_date` = NEW.`baseline_date`
)
BEGIN
	SELECT RAISE(ABORT, 'A baseline can only change through a logged re-baseline');
END;
--> statement-breakpoint
CREATE TRIGGER `gate_baseline_guard` BEFORE UPDATE OF `baseline_date` ON `gate`
WHEN OLD.`baseline_date` IS NOT NULL AND NEW.`baseline_date` IS NOT OLD.`baseline_date` AND NOT EXISTS (
	SELECT 1 FROM (
		SELECT `old_date`, `new_date` FROM `rebaseline`
		WHERE `gate_id` = NEW.`id` AND `field` = 'date'
		ORDER BY rowid DESC LIMIT 1
	) AS latest
	WHERE latest.`old_date` = OLD.`baseline_date` AND latest.`new_date` = NEW.`baseline_date`
)
BEGIN
	SELECT RAISE(ABORT, 'A baseline can only change through a logged re-baseline');
END;
--> statement-breakpoint
CREATE TRIGGER `project_baseline_start_guard` BEFORE UPDATE OF `baseline_start_date` ON `project`
WHEN OLD.`baseline_start_date` IS NOT NULL AND NEW.`baseline_start_date` IS NOT OLD.`baseline_start_date` AND NOT EXISTS (
	SELECT 1 FROM (
		SELECT `old_date`, `new_date` FROM `rebaseline`
		WHERE `project_id` = NEW.`work_item_id` AND `field` = 'start'
		ORDER BY rowid DESC LIMIT 1
	) AS latest
	WHERE latest.`old_date` = OLD.`baseline_start_date` AND latest.`new_date` = NEW.`baseline_start_date`
)
BEGIN
	SELECT RAISE(ABORT, 'A baseline can only change through a logged re-baseline');
END;
--> statement-breakpoint
CREATE TRIGGER `project_baseline_end_guard` BEFORE UPDATE OF `baseline_end_date` ON `project`
WHEN OLD.`baseline_end_date` IS NOT NULL AND NEW.`baseline_end_date` IS NOT OLD.`baseline_end_date` AND NOT EXISTS (
	SELECT 1 FROM (
		SELECT `old_date`, `new_date` FROM `rebaseline`
		WHERE `project_id` = NEW.`work_item_id` AND `field` = 'end'
		ORDER BY rowid DESC LIMIT 1
	) AS latest
	WHERE latest.`old_date` = OLD.`baseline_end_date` AND latest.`new_date` = NEW.`baseline_end_date`
)
BEGIN
	SELECT RAISE(ABORT, 'A baseline can only change through a logged re-baseline');
END;
--> statement-breakpoint
CREATE TRIGGER `gate_criteria_lock_guard` BEFORE UPDATE OF `criteria_locked_at` ON `gate`
WHEN OLD.`criteria_locked_at` IS NOT NULL AND NEW.`criteria_locked_at` IS NOT OLD.`criteria_locked_at`
BEGIN
	SELECT RAISE(ABORT, 'Gate criteria stay locked once locked');
END;
--> statement-breakpoint
CREATE TRIGGER `gate_criterion_post_hoc_guard` BEFORE INSERT ON `gate_criterion`
WHEN NEW.`is_post_hoc` = 0 AND EXISTS (
	SELECT 1 FROM `gate`
	WHERE `id` = NEW.`gate_id` AND `criteria_locked_at` IS NOT NULL AND NEW.`created_at` > `criteria_locked_at`
)
BEGIN
	SELECT RAISE(ABORT, 'A criterion added after the lock must be marked post-hoc');
END;
--> statement-breakpoint
CREATE TRIGGER `allocation_no_overlap_insert` BEFORE INSERT ON `allocation`
WHEN EXISTS (
	SELECT 1 FROM `allocation` AS a
	WHERE a.`person_id` = NEW.`person_id`
		AND a.`work_item_id` = NEW.`work_item_id`
		AND a.`scenario_id` IS NEW.`scenario_id`
		AND (a.`end_date` IS NULL OR a.`end_date` >= NEW.`start_date`)
		AND (NEW.`end_date` IS NULL OR NEW.`end_date` >= a.`start_date`)
)
BEGIN
	SELECT RAISE(ABORT, 'Overlapping allocation for this person, work item and scenario');
END;
--> statement-breakpoint
CREATE TRIGGER `allocation_no_overlap_update` BEFORE UPDATE ON `allocation`
WHEN EXISTS (
	SELECT 1 FROM `allocation` AS a
	WHERE a.`person_id` = NEW.`person_id`
		AND a.`work_item_id` = NEW.`work_item_id`
		AND a.`scenario_id` IS NEW.`scenario_id`
		AND (a.`end_date` IS NULL OR a.`end_date` >= NEW.`start_date`)
		AND (NEW.`end_date` IS NULL OR NEW.`end_date` >= a.`start_date`)
		AND a.`id` <> NEW.`id`
)
BEGIN
	SELECT RAISE(ABORT, 'Overlapping allocation for this person, work item and scenario');
END;
