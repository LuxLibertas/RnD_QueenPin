// What the database must always contain. drizzle-kit table rebuilds silently drop triggers,
// so a test compares this list with the migrated schema. Add a trigger here when you add a rule.

export const APPEND_ONLY_TABLES = [
  "actual_consumption",
  "budget_baseline",
  "change_event",
  "criterion_measurement",
  "criterion_version",
  "decision_log",
  "gate_criterion",
  "gate_decision",
  "objective_version",
  "progress_signal",
  "rebaseline",
  "trend_snapshot",
] as const;

export const NO_DELETE_TABLES = [
  "cost_line",
  "evidence",
  "gate",
  "hypothesis",
  "milestone",
  "objective",
  "person",
  "project",
  "risk",
  "scenario",
  "work_item",
] as const;

/**
 * What identifies a row in each table whose rows must never be replaced. INSERT OR REPLACE and UPDATE OR REPLACE
 * remove a row without firing delete triggers, so these get their own guards. A unique index counts too.
 */
export const REPLACE_GUARDED_KEYS: Readonly<Record<(typeof APPEND_ONLY_TABLES)[number] | (typeof NO_DELETE_TABLES)[number], readonly (readonly string[])[]>> = {
  actual_consumption: [["id"], ["supersedes_id"]],
  budget_baseline: [["id"], ["supersedes_id"]],
  change_event: [["id"]],
  cost_line: [["id"]],
  criterion_measurement: [["id"]],
  criterion_version: [["objective_version_id", "criterion_id"]],
  decision_log: [["id"]],
  evidence: [["id"]],
  gate: [["id"]],
  gate_criterion: [["id"]],
  gate_decision: [["id"]],
  hypothesis: [["id"]],
  milestone: [["id"]],
  objective: [["work_item_id"]],
  objective_version: [["id"], ["objective_id", "version_no"]],
  person: [["id"]],
  progress_signal: [["id"]],
  project: [["work_item_id"]],
  rebaseline: [["id"]],
  risk: [["id"]],
  scenario: [["id"]],
  trend_snapshot: [["id"], ["taken_on"]],
  work_item: [["id"]],
};

export const GUARD_TRIGGERS = [
  "allocation_no_overlap_insert",
  "allocation_no_overlap_update",
  "allocation_scenario_frozen_delete",
  "allocation_scenario_frozen_insert",
  "allocation_scenario_frozen_update",
  "budget_baseline_supersedes_standing",
  "gate_baseline_guard",
  "gate_criteria_lock_guard",
  "gate_criterion_post_hoc_guard",
  "milestone_baseline_guard",
  "project_baseline_end_guard",
  "project_baseline_start_guard",
  "scenario_resolution_is_dated",
  "scenario_resolution_is_final",
] as const;

export const EXPECTED_TRIGGERS: readonly string[] = [
  ...APPEND_ONLY_TABLES.flatMap((table) => [`${table}_no_update`, `${table}_no_delete`]),
  ...NO_DELETE_TABLES.map((table) => `${table}_no_delete`),
  ...APPEND_ONLY_TABLES.map((table) => `${table}_no_replace`),
  ...NO_DELETE_TABLES.flatMap((table) => [`${table}_no_replace`, `${table}_key_is_fixed`]),
  ...GUARD_TRIGGERS,
].sort();

export const EXPECTED_UNIQUE_INDEXES = [
  "actual_consumption_supersedes_unique",
  "allocation_real_plan_unique",
  "allocation_scenario_unique",
  "budget_baseline_supersedes_unique",
  "evidence_link_gate_unique",
  "evidence_link_hypothesis_unique",
  "evidence_link_milestone_unique",
  "evidence_link_work_item_unique",
  "person_cost_rate_person_month_unique",
  "trend_snapshot_taken_on_unique",
] as const;
