// What the database must always contain. drizzle-kit table rebuilds silently drop triggers,
// so a test compares this list with the migrated schema. Add a trigger here when you add a rule.

export const APPEND_ONLY_TABLES = [
  "change_event",
  "criterion_measurement",
  "criterion_version",
  "decision_log",
  "gate_criterion",
  "gate_decision",
  "objective_version",
  "progress_signal",
  "rebaseline",
] as const;

export const NO_DELETE_TABLES = [
  "evidence",
  "gate",
  "hypothesis",
  "milestone",
  "objective",
  "person",
  "project",
  "risk",
  "work_item",
] as const;

export const GUARD_TRIGGERS = [
  "allocation_no_overlap_insert",
  "allocation_no_overlap_update",
  "gate_baseline_guard",
  "gate_criteria_lock_guard",
  "gate_criterion_post_hoc_guard",
  "milestone_baseline_guard",
  "project_baseline_end_guard",
  "project_baseline_start_guard",
] as const;

export const EXPECTED_TRIGGERS: readonly string[] = [
  ...APPEND_ONLY_TABLES.flatMap((table) => [`${table}_no_update`, `${table}_no_delete`]),
  ...NO_DELETE_TABLES.map((table) => `${table}_no_delete`),
  ...GUARD_TRIGGERS,
].sort();

export const EXPECTED_UNIQUE_INDEXES = [
  "allocation_real_plan_unique",
  "allocation_scenario_unique",
  "evidence_link_gate_unique",
  "evidence_link_hypothesis_unique",
  "evidence_link_milestone_unique",
  "evidence_link_work_item_unique",
] as const;
