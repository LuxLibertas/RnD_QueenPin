CREATE TABLE `allocation` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`work_item_id` text NOT NULL,
	`scenario_id` text,
	`start_date` text NOT NULL,
	`end_date` text,
	`mfte` integer NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`work_item_id`) REFERENCES `work_item`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`scenario_id`) REFERENCES `scenario`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "allocation_start_date_is_date" CHECK(date("start_date") IS "start_date"),
	CONSTRAINT "allocation_end_date_is_date" CHECK(date("end_date") IS "end_date"),
	CONSTRAINT "allocation_start_date_before_end_date" CHECK("end_date" IS NULL OR "start_date" IS NULL OR "start_date" <= "end_date"),
	CONSTRAINT "allocation_mfte_valid" CHECK("mfte" > 0 OR ("mfte" = 0 AND "scenario_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `allocation_real_plan_unique` ON `allocation` (`person_id`,`work_item_id`,`start_date`) WHERE "scenario_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `allocation_scenario_unique` ON `allocation` (`person_id`,`work_item_id`,`scenario_id`,`start_date`) WHERE "scenario_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `allocation_work_item_idx` ON `allocation` (`work_item_id`,`start_date`);--> statement-breakpoint
CREATE INDEX `allocation_scenario_idx` ON `allocation` (`scenario_id`);--> statement-breakpoint
CREATE TABLE `change_event` (
	`id` text PRIMARY KEY NOT NULL,
	`occurred_at` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`work_item_id` text,
	`action` text NOT NULL,
	`summary` text NOT NULL,
	`is_significant` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`work_item_id`) REFERENCES `work_item`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "change_event_entity_type_valid" CHECK("entity_type" IN ('objective', 'project', 'hypothesis', 'milestone', 'gate', 'person', 'allocation', 'requirement', 'unavailability', 'dependency', 'risk', 'decision', 'evidence', 'scenario', 'settings')),
	CONSTRAINT "change_event_is_significant_is_boolean" CHECK("is_significant" IN (0, 1))
);
--> statement-breakpoint
CREATE INDEX `change_event_work_item_idx` ON `change_event` (`work_item_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `change_event_entity_idx` ON `change_event` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE INDEX `change_event_occurred_idx` ON `change_event` (`occurred_at`);--> statement-breakpoint
CREATE TABLE `criterion_measurement` (
	`id` text PRIMARY KEY NOT NULL,
	`criterion_id` text NOT NULL,
	`value` real NOT NULL,
	`measured_on` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`criterion_id`) REFERENCES `success_criterion`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "criterion_measurement_measured_on_is_date" CHECK(date("measured_on") IS "measured_on")
);
--> statement-breakpoint
CREATE INDEX `criterion_measurement_criterion_idx` ON `criterion_measurement` (`criterion_id`,`measured_on`);--> statement-breakpoint
CREATE TABLE `criterion_version` (
	`objective_version_id` text NOT NULL,
	`criterion_id` text NOT NULL,
	`metric` text NOT NULL,
	`unit` text DEFAULT '' NOT NULL,
	`baseline_value` real,
	`target_value` real,
	PRIMARY KEY(`objective_version_id`, `criterion_id`),
	FOREIGN KEY (`objective_version_id`) REFERENCES `objective_version`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`criterion_id`) REFERENCES `success_criterion`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `criterion_version_criterion_idx` ON `criterion_version` (`criterion_id`);--> statement-breakpoint
CREATE TABLE `decision_log` (
	`id` text PRIMARY KEY NOT NULL,
	`work_item_id` text,
	`category` text NOT NULL,
	`title` text NOT NULL,
	`rationale` text NOT NULL,
	`decided_by_id` text,
	`decided_on` text NOT NULL,
	`supersedes_id` text,
	`correction_reason` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`work_item_id`) REFERENCES `work_item`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`decided_by_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`supersedes_id`) REFERENCES `decision_log`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "decision_log_category_valid" CHECK("category" IN ('approach', 'scope', 'priority', 'resources', 'termination', 'other')),
	CONSTRAINT "decision_log_decided_on_is_date" CHECK(date("decided_on") IS "decided_on"),
	CONSTRAINT "decision_log_correction_has_reason" CHECK("supersedes_id" IS NULL OR "correction_reason" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX `decision_log_work_item_idx` ON `decision_log` (`work_item_id`,`decided_on`);--> statement-breakpoint
CREATE TABLE `dependency` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`blocker_work_item_id` text,
	`blocker_milestone_id` text,
	`blocked_work_item_id` text,
	`blocked_milestone_id` text,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`archived_at` text,
	FOREIGN KEY (`blocker_work_item_id`) REFERENCES `work_item`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`blocker_milestone_id`) REFERENCES `milestone`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`blocked_work_item_id`) REFERENCES `work_item`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`blocked_milestone_id`) REFERENCES `milestone`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "dependency_type_valid" CHECK("type" IN ('requires_completion', 'requires_start')),
	CONSTRAINT "dependency_one_blocker" CHECK(("blocker_work_item_id" IS NOT NULL) + ("blocker_milestone_id" IS NOT NULL) = 1),
	CONSTRAINT "dependency_one_blocked" CHECK(("blocked_work_item_id" IS NOT NULL) + ("blocked_milestone_id" IS NOT NULL) = 1),
	CONSTRAINT "dependency_not_self" CHECK("blocker_work_item_id" IS NOT "blocked_work_item_id" OR "blocker_work_item_id" IS NULL),
	CONSTRAINT "dependency_milestone_not_self" CHECK("blocker_milestone_id" IS NOT "blocked_milestone_id" OR "blocker_milestone_id" IS NULL)
);
--> statement-breakpoint
CREATE INDEX `dependency_blocker_item_idx` ON `dependency` (`blocker_work_item_id`);--> statement-breakpoint
CREATE INDEX `dependency_blocker_milestone_idx` ON `dependency` (`blocker_milestone_id`);--> statement-breakpoint
CREATE INDEX `dependency_blocked_item_idx` ON `dependency` (`blocked_work_item_id`);--> statement-breakpoint
CREATE INDEX `dependency_blocked_milestone_idx` ON `dependency` (`blocked_milestone_id`);--> statement-breakpoint
CREATE TABLE `evidence` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`uri` text,
	`summary` text DEFAULT '' NOT NULL,
	`recorded_on` text NOT NULL,
	`objective_version_id` text,
	`created_at` text NOT NULL,
	`archived_at` text,
	FOREIGN KEY (`objective_version_id`) REFERENCES `objective_version`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "evidence_kind_valid" CHECK("kind" IN ('link', 'file', 'summary')),
	CONSTRAINT "evidence_recorded_on_is_date" CHECK(date("recorded_on") IS "recorded_on")
);
--> statement-breakpoint
CREATE TABLE `evidence_link` (
	`id` text PRIMARY KEY NOT NULL,
	`evidence_id` text NOT NULL,
	`work_item_id` text,
	`milestone_id` text,
	`gate_id` text,
	`hypothesis_id` text,
	FOREIGN KEY (`evidence_id`) REFERENCES `evidence`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`work_item_id`) REFERENCES `work_item`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`milestone_id`) REFERENCES `milestone`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`gate_id`) REFERENCES `gate`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`hypothesis_id`) REFERENCES `hypothesis`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "evidence_link_one_target" CHECK(("work_item_id" IS NOT NULL) + ("milestone_id" IS NOT NULL) + ("gate_id" IS NOT NULL) + ("hypothesis_id" IS NOT NULL) = 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `evidence_link_work_item_unique` ON `evidence_link` (`evidence_id`,`work_item_id`) WHERE "work_item_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `evidence_link_milestone_unique` ON `evidence_link` (`evidence_id`,`milestone_id`) WHERE "milestone_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `evidence_link_gate_unique` ON `evidence_link` (`evidence_id`,`gate_id`) WHERE "gate_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `evidence_link_hypothesis_unique` ON `evidence_link` (`evidence_id`,`hypothesis_id`) WHERE "hypothesis_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `evidence_link_gate_idx` ON `evidence_link` (`gate_id`);--> statement-breakpoint
CREATE INDEX `evidence_link_hypothesis_idx` ON `evidence_link` (`hypothesis_id`);--> statement-breakpoint
CREATE INDEX `evidence_link_milestone_idx` ON `evidence_link` (`milestone_id`);--> statement-breakpoint
CREATE INDEX `evidence_link_work_item_idx` ON `evidence_link` (`work_item_id`);--> statement-breakpoint
CREATE TABLE `gate` (
	`id` text PRIMARY KEY NOT NULL,
	`work_item_id` text NOT NULL,
	`objective_version_id` text,
	`name` text NOT NULL,
	`decision_owner_id` text,
	`baseline_date` text,
	`forecast_date` text,
	`scientific_question` text DEFAULT '' NOT NULL,
	`original_hypothesis` text DEFAULT '' NOT NULL,
	`evidence_required` text DEFAULT '' NOT NULL,
	`key_uncertainties` text DEFAULT '' NOT NULL,
	`owner_recommendation` text DEFAULT '' NOT NULL,
	`criteria_locked_at` text,
	`created_at` text NOT NULL,
	`archived_at` text,
	FOREIGN KEY (`work_item_id`) REFERENCES `work_item`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`objective_version_id`) REFERENCES `objective_version`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`decision_owner_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "gate_baseline_date_is_date" CHECK(date("baseline_date") IS "baseline_date"),
	CONSTRAINT "gate_forecast_date_is_date" CHECK(date("forecast_date") IS "forecast_date")
);
--> statement-breakpoint
CREATE INDEX `gate_work_item_idx` ON `gate` (`work_item_id`);--> statement-breakpoint
CREATE INDEX `gate_forecast_idx` ON `gate` (`forecast_date`);--> statement-breakpoint
CREATE TABLE `gate_condition` (
	`id` text PRIMARY KEY NOT NULL,
	`decision_id` text NOT NULL,
	`description` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`due_date` text,
	`resolved_on` text,
	`resolution_note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`decision_id`) REFERENCES `gate_decision`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "gate_condition_status_valid" CHECK("status" IN ('open', 'met', 'waived')),
	CONSTRAINT "gate_condition_due_date_is_date" CHECK(date("due_date") IS "due_date"),
	CONSTRAINT "gate_condition_resolved_on_is_date" CHECK(date("resolved_on") IS "resolved_on"),
	CONSTRAINT "gate_condition_resolved_has_date" CHECK(("status" = 'open') = ("resolved_on" IS NULL))
);
--> statement-breakpoint
CREATE INDEX `gate_condition_decision_idx` ON `gate_condition` (`decision_id`);--> statement-breakpoint
CREATE TABLE `gate_criterion` (
	`id` text PRIMARY KEY NOT NULL,
	`gate_id` text NOT NULL,
	`description` text NOT NULL,
	`supersedes_id` text,
	`is_withdrawn` integer DEFAULT 0 NOT NULL,
	`is_post_hoc` integer DEFAULT 0 NOT NULL,
	`post_hoc_reason` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`gate_id`) REFERENCES `gate`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`supersedes_id`) REFERENCES `gate_criterion`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "gate_criterion_is_withdrawn_is_boolean" CHECK("is_withdrawn" IN (0, 1)),
	CONSTRAINT "gate_criterion_is_post_hoc_is_boolean" CHECK("is_post_hoc" IN (0, 1)),
	CONSTRAINT "gate_criterion_post_hoc_has_reason" CHECK("is_post_hoc" = 0 OR "post_hoc_reason" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX `gate_criterion_gate_idx` ON `gate_criterion` (`gate_id`);--> statement-breakpoint
CREATE TABLE `gate_decision` (
	`id` text PRIMARY KEY NOT NULL,
	`gate_id` text NOT NULL,
	`outcome` text NOT NULL,
	`rationale` text NOT NULL,
	`resources_authorised` text DEFAULT '' NOT NULL,
	`next_review_date` text,
	`decided_by_id` text,
	`decided_on` text NOT NULL,
	`supersedes_id` text,
	`correction_reason` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`gate_id`) REFERENCES `gate`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`decided_by_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`supersedes_id`) REFERENCES `gate_decision`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "gate_decision_outcome_valid" CHECK("outcome" IN ('go', 'conditional_go', 'pivot', 'no_go', 'defer')),
	CONSTRAINT "gate_decision_next_review_date_is_date" CHECK(date("next_review_date") IS "next_review_date"),
	CONSTRAINT "gate_decision_decided_on_is_date" CHECK(date("decided_on") IS "decided_on"),
	CONSTRAINT "gate_decision_correction_has_reason" CHECK("supersedes_id" IS NULL OR "correction_reason" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX `gate_decision_gate_idx` ON `gate_decision` (`gate_id`,`decided_on`);--> statement-breakpoint
CREATE TABLE `hypothesis` (
	`id` text PRIMARY KEY NOT NULL,
	`objective_id` text NOT NULL,
	`statement` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`status_reason` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`archived_at` text,
	FOREIGN KEY (`objective_id`) REFERENCES `objective`(`work_item_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "hypothesis_status_valid" CHECK("status" IN ('open', 'supported', 'refuted', 'abandoned'))
);
--> statement-breakpoint
CREATE INDEX `hypothesis_objective_idx` ON `hypothesis` (`objective_id`);--> statement-breakpoint
CREATE TABLE `hypothesis_gate` (
	`hypothesis_id` text NOT NULL,
	`gate_id` text NOT NULL,
	PRIMARY KEY(`hypothesis_id`, `gate_id`),
	FOREIGN KEY (`hypothesis_id`) REFERENCES `hypothesis`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`gate_id`) REFERENCES `gate`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `hypothesis_gate_gate_idx` ON `hypothesis_gate` (`gate_id`);--> statement-breakpoint
CREATE TABLE `hypothesis_project` (
	`hypothesis_id` text NOT NULL,
	`project_id` text NOT NULL,
	PRIMARY KEY(`hypothesis_id`, `project_id`),
	FOREIGN KEY (`hypothesis_id`) REFERENCES `hypothesis`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`work_item_id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `hypothesis_project_project_idx` ON `hypothesis_project` (`project_id`);--> statement-breakpoint
CREATE TABLE `milestone` (
	`id` text PRIMARY KEY NOT NULL,
	`work_item_id` text NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`owner_id` text,
	`baseline_date` text,
	`forecast_date` text,
	`actual_date` text,
	`status` text DEFAULT 'not_started' NOT NULL,
	`is_critical` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`archived_at` text,
	FOREIGN KEY (`work_item_id`) REFERENCES `work_item`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`owner_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "milestone_status_valid" CHECK("status" IN ('not_started', 'in_progress', 'completed', 'blocked')),
	CONSTRAINT "milestone_baseline_date_is_date" CHECK(date("baseline_date") IS "baseline_date"),
	CONSTRAINT "milestone_forecast_date_is_date" CHECK(date("forecast_date") IS "forecast_date"),
	CONSTRAINT "milestone_actual_date_is_date" CHECK(date("actual_date") IS "actual_date"),
	CONSTRAINT "milestone_is_critical_is_boolean" CHECK("is_critical" IN (0, 1)),
	CONSTRAINT "milestone_completed_has_actual" CHECK(("status" = 'completed') = ("actual_date" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `milestone_work_item_idx` ON `milestone` (`work_item_id`);--> statement-breakpoint
CREATE INDEX `milestone_forecast_idx` ON `milestone` (`forecast_date`);--> statement-breakpoint
CREATE TABLE `milestone_gate` (
	`milestone_id` text NOT NULL,
	`gate_id` text NOT NULL,
	PRIMARY KEY(`milestone_id`, `gate_id`),
	FOREIGN KEY (`milestone_id`) REFERENCES `milestone`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`gate_id`) REFERENCES `gate`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `milestone_gate_gate_idx` ON `milestone_gate` (`gate_id`);--> statement-breakpoint
CREATE TABLE `objective` (
	`work_item_id` text PRIMARY KEY NOT NULL,
	`kind` text DEFAULT 'objective' NOT NULL,
	`target_date` text,
	`review_date` text,
	FOREIGN KEY (`work_item_id`,`kind`) REFERENCES `work_item`(`id`,`kind`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "objective_kind_fixed" CHECK("kind" = 'objective'),
	CONSTRAINT "objective_target_date_is_date" CHECK(date("target_date") IS "target_date"),
	CONSTRAINT "objective_review_date_is_date" CHECK(date("review_date") IS "review_date")
);
--> statement-breakpoint
CREATE TABLE `objective_version` (
	`id` text PRIMARY KEY NOT NULL,
	`objective_id` text NOT NULL,
	`version_no` integer NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`rationale` text DEFAULT '' NOT NULL,
	`target_outcome` text DEFAULT '' NOT NULL,
	`reason` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`objective_id`) REFERENCES `objective`(`work_item_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "objective_version_no_positive" CHECK("version_no" >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `objective_version_no_unique` ON `objective_version` (`objective_id`,`version_no`);--> statement-breakpoint
CREATE TABLE `person` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`role` text DEFAULT '' NOT NULL,
	`capacity_mfte` integer NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`archived_at` text,
	CONSTRAINT "person_capacity_range" CHECK("capacity_mfte" BETWEEN 0 AND 1000)
);
--> statement-breakpoint
CREATE TABLE `person_skill` (
	`person_id` text NOT NULL,
	`skill_id` text NOT NULL,
	PRIMARY KEY(`person_id`, `skill_id`),
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`skill_id`) REFERENCES `skill`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `person_skill_skill_idx` ON `person_skill` (`skill_id`);--> statement-breakpoint
CREATE TABLE `progress_signal` (
	`id` text PRIMARY KEY NOT NULL,
	`work_item_id` text NOT NULL,
	`work_item_kind` text NOT NULL,
	`rating` text NOT NULL,
	`note` text NOT NULL,
	`signal_on` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`work_item_id`,`work_item_kind`) REFERENCES `work_item`(`id`,`kind`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "progress_signal_signal_on_is_date" CHECK(date("signal_on") IS "signal_on"),
	CONSTRAINT "progress_signal_rating_valid_for_kind" CHECK(("work_item_kind" = 'project' AND "rating" IN ('on_track', 'at_risk', 'off_track')) OR ("work_item_kind" = 'objective' AND "rating" IN ('low', 'medium', 'high')))
);
--> statement-breakpoint
CREATE INDEX `progress_signal_item_idx` ON `progress_signal` (`work_item_id`,`signal_on`);--> statement-breakpoint
CREATE TABLE `project` (
	`work_item_id` text PRIMARY KEY NOT NULL,
	`kind` text DEFAULT 'project' NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`deliverables` text DEFAULT '' NOT NULL,
	`baseline_start_date` text,
	`baseline_end_date` text,
	`forecast_start_date` text,
	`forecast_end_date` text,
	`actual_start_date` text,
	`actual_end_date` text,
	FOREIGN KEY (`work_item_id`,`kind`) REFERENCES `work_item`(`id`,`kind`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "project_kind_fixed" CHECK("kind" = 'project'),
	CONSTRAINT "project_baseline_start_date_is_date" CHECK(date("baseline_start_date") IS "baseline_start_date"),
	CONSTRAINT "project_baseline_end_date_is_date" CHECK(date("baseline_end_date") IS "baseline_end_date"),
	CONSTRAINT "project_forecast_start_date_is_date" CHECK(date("forecast_start_date") IS "forecast_start_date"),
	CONSTRAINT "project_forecast_end_date_is_date" CHECK(date("forecast_end_date") IS "forecast_end_date"),
	CONSTRAINT "project_actual_start_date_is_date" CHECK(date("actual_start_date") IS "actual_start_date"),
	CONSTRAINT "project_actual_end_date_is_date" CHECK(date("actual_end_date") IS "actual_end_date"),
	CONSTRAINT "project_baseline_start_date_before_baseline_end_date" CHECK("baseline_end_date" IS NULL OR "baseline_start_date" IS NULL OR "baseline_start_date" <= "baseline_end_date"),
	CONSTRAINT "project_forecast_start_date_before_forecast_end_date" CHECK("forecast_end_date" IS NULL OR "forecast_start_date" IS NULL OR "forecast_start_date" <= "forecast_end_date"),
	CONSTRAINT "project_actual_start_date_before_actual_end_date" CHECK("actual_end_date" IS NULL OR "actual_start_date" IS NULL OR "actual_start_date" <= "actual_end_date")
);
--> statement-breakpoint
CREATE TABLE `project_objective` (
	`project_id` text NOT NULL,
	`objective_id` text NOT NULL,
	PRIMARY KEY(`project_id`, `objective_id`),
	FOREIGN KEY (`project_id`) REFERENCES `project`(`work_item_id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`objective_id`) REFERENCES `objective`(`work_item_id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `project_objective_objective_idx` ON `project_objective` (`objective_id`);--> statement-breakpoint
CREATE TABLE `rebaseline` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text,
	`milestone_id` text,
	`gate_id` text,
	`field` text NOT NULL,
	`old_date` text NOT NULL,
	`new_date` text NOT NULL,
	`reason` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `project`(`work_item_id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`milestone_id`) REFERENCES `milestone`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`gate_id`) REFERENCES `gate`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "rebaseline_one_subject" CHECK(("project_id" IS NOT NULL) + ("milestone_id" IS NOT NULL) + ("gate_id" IS NOT NULL) = 1),
	CONSTRAINT "rebaseline_field_valid" CHECK("field" IN ('date', 'start', 'end')),
	CONSTRAINT "rebaseline_old_date_is_date" CHECK(date("old_date") IS "old_date"),
	CONSTRAINT "rebaseline_new_date_is_date" CHECK(date("new_date") IS "new_date"),
	CONSTRAINT "rebaseline_reason_present" CHECK(length(trim("reason")) > 0),
	CONSTRAINT "rebaseline_dates_differ" CHECK("old_date" <> "new_date"),
	CONSTRAINT "rebaseline_field_matches_subject" CHECK(("project_id" IS NOT NULL AND "field" IN ('start', 'end')) OR ("project_id" IS NULL AND "field" = 'date'))
);
--> statement-breakpoint
CREATE INDEX `rebaseline_project_idx` ON `rebaseline` (`project_id`);--> statement-breakpoint
CREATE INDEX `rebaseline_milestone_idx` ON `rebaseline` (`milestone_id`);--> statement-breakpoint
CREATE INDEX `rebaseline_gate_idx` ON `rebaseline` (`gate_id`);--> statement-breakpoint
CREATE TABLE `requirement` (
	`id` text PRIMARY KEY NOT NULL,
	`work_item_id` text NOT NULL,
	`skill_id` text,
	`start_date` text NOT NULL,
	`end_date` text,
	`mfte` integer NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`work_item_id`) REFERENCES `work_item`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`skill_id`) REFERENCES `skill`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "requirement_start_date_is_date" CHECK(date("start_date") IS "start_date"),
	CONSTRAINT "requirement_end_date_is_date" CHECK(date("end_date") IS "end_date"),
	CONSTRAINT "requirement_start_date_before_end_date" CHECK("end_date" IS NULL OR "start_date" IS NULL OR "start_date" <= "end_date"),
	CONSTRAINT "requirement_mfte_positive" CHECK("mfte" > 0)
);
--> statement-breakpoint
CREATE INDEX `requirement_work_item_idx` ON `requirement` (`work_item_id`,`start_date`);--> statement-breakpoint
CREATE TABLE `risk` (
	`id` text PRIMARY KEY NOT NULL,
	`work_item_id` text NOT NULL,
	`description` text NOT NULL,
	`probability` integer NOT NULL,
	`impact` integer NOT NULL,
	`owner_id` text,
	`mitigation` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`review_date` text,
	`created_at` text NOT NULL,
	`archived_at` text,
	FOREIGN KEY (`work_item_id`) REFERENCES `work_item`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`owner_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "risk_probability_range" CHECK("probability" BETWEEN 1 AND 5),
	CONSTRAINT "risk_impact_range" CHECK("impact" BETWEEN 1 AND 5),
	CONSTRAINT "risk_status_valid" CHECK("status" IN ('open', 'mitigating', 'accepted', 'closed')),
	CONSTRAINT "risk_review_date_is_date" CHECK(date("review_date") IS "review_date")
);
--> statement-breakpoint
CREATE INDEX `risk_work_item_idx` ON `risk` (`work_item_id`);--> statement-breakpoint
CREATE TABLE `scenario` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`created_at` text NOT NULL,
	`resolved_at` text,
	CONSTRAINT "scenario_status_valid" CHECK("status" IN ('open', 'promoted', 'discarded'))
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`capacity_display` text NOT NULL,
	`standard_hours_per_week` real NOT NULL,
	`milestone_lookahead_days` integer NOT NULL,
	`gate_lookahead_days` integer NOT NULL,
	`stale_after_days` integer NOT NULL,
	`max_simultaneous_priorities` integer NOT NULL,
	`over_allocation_tolerance_percent` real NOT NULL,
	`critical_risk_score` integer NOT NULL,
	`backup_dir` text,
	CONSTRAINT "settings_single_row" CHECK("id" = 1),
	CONSTRAINT "settings_capacity_display_valid" CHECK("capacity_display" IN ('fte_percent', 'hours_per_week')),
	CONSTRAINT "settings_hours_positive" CHECK("standard_hours_per_week" > 0),
	CONSTRAINT "settings_lookahead_non_negative" CHECK("milestone_lookahead_days" >= 0 AND "gate_lookahead_days" >= 0),
	CONSTRAINT "settings_stale_positive" CHECK("stale_after_days" > 0),
	CONSTRAINT "settings_priorities_positive" CHECK("max_simultaneous_priorities" > 0),
	CONSTRAINT "settings_tolerance_non_negative" CHECK("over_allocation_tolerance_percent" >= 0),
	CONSTRAINT "settings_critical_risk_range" CHECK("critical_risk_score" BETWEEN 1 AND 25)
);
--> statement-breakpoint
CREATE TABLE `skill` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `skill_name_unique` ON `skill` (`name`);--> statement-breakpoint
CREATE TABLE `success_criterion` (
	`id` text PRIMARY KEY NOT NULL,
	`objective_id` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`objective_id`) REFERENCES `objective`(`work_item_id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `success_criterion_objective_idx` ON `success_criterion` (`objective_id`);--> statement-breakpoint
CREATE TABLE `unavailability` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`kind` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text,
	`capacity_lost_permille` integer DEFAULT 1000 NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "unavailability_kind_valid" CHECK("kind" IN ('leave', 'conference', 'working_pattern', 'other')),
	CONSTRAINT "unavailability_start_date_is_date" CHECK(date("start_date") IS "start_date"),
	CONSTRAINT "unavailability_end_date_is_date" CHECK(date("end_date") IS "end_date"),
	CONSTRAINT "unavailability_start_date_before_end_date" CHECK("end_date" IS NULL OR "start_date" IS NULL OR "start_date" <= "end_date"),
	CONSTRAINT "unavailability_lost_range" CHECK("capacity_lost_permille" BETWEEN 1 AND 1000)
);
--> statement-breakpoint
CREATE INDEX `unavailability_person_idx` ON `unavailability` (`person_id`,`start_date`);--> statement-breakpoint
CREATE TABLE `work_item` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`name` text NOT NULL,
	`owner_id` text,
	`priority` text NOT NULL,
	`strategic_importance` text NOT NULL,
	`status` text NOT NULL,
	`is_critical` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`archived_at` text,
	FOREIGN KEY (`owner_id`) REFERENCES `person`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "work_item_kind_valid" CHECK("kind" IN ('objective', 'project')),
	CONSTRAINT "work_item_priority_valid" CHECK("priority" IN ('critical', 'high', 'medium', 'low')),
	CONSTRAINT "work_item_strategic_importance_valid" CHECK("strategic_importance" IN ('high', 'medium', 'low')),
	CONSTRAINT "work_item_is_critical_is_boolean" CHECK("is_critical" IN (0, 1)),
	CONSTRAINT "work_item_status_valid_for_kind" CHECK(("kind" = 'objective' AND "status" IN ('proposed', 'active', 'on_hold', 'achieved', 'abandoned')) OR ("kind" = 'project' AND "status" IN ('planned', 'active', 'on_hold', 'blocked', 'completed', 'cancelled')))
);
--> statement-breakpoint
CREATE INDEX `work_item_owner_idx` ON `work_item` (`owner_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `work_item_id_kind_unique` ON `work_item` (`id`,`kind`);--> statement-breakpoint
CREATE TABLE `work_item_skill` (
	`work_item_id` text NOT NULL,
	`skill_id` text NOT NULL,
	PRIMARY KEY(`work_item_id`, `skill_id`),
	FOREIGN KEY (`work_item_id`) REFERENCES `work_item`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`skill_id`) REFERENCES `skill`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `work_item_skill_skill_idx` ON `work_item_skill` (`skill_id`);