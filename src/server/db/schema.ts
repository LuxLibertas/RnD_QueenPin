// Source of truth for tables, constraints and indexes. Triggers are in custom SQL migrations
// (see migrations/ and ADR 0004); src/server/db/invariants.ts lists what must exist.
//
// CHECK expressions are built with raw SQL and bare column names. A table-qualified reference
// would break when drizzle-kit rebuilds a table under a temporary name.
import { sql } from "drizzle-orm";
import {
  type AnySQLiteColumn,
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import {
  CAPACITY_DISPLAY_UNITS,
  CHANGE_ENTITY_TYPES,
  CHANGE_ORIGINS,
  CONDITION_STATUSES,
  COST_CATEGORIES,
  COST_PROFILES,
  COST_TIMINGS,
  CURRENCIES,
  CONFIDENCE_RATINGS,
  DECISION_CATEGORIES,
  DEPENDENCY_TYPES,
  EVIDENCE_KINDS,
  GATE_OUTCOMES,
  HEALTH_RATINGS,
  HYPOTHESIS_STATUSES,
  MILESTONE_STATUSES,
  OBJECTIVE_STATUSES,
  PRIORITIES,
  PROJECT_STATUSES,
  REBASELINE_FIELDS,
  RISK_STATUSES,
  SCENARIO_STATUSES,
  STRATEGIC_IMPORTANCE,
  UNAVAILABILITY_KINDS,
  WORK_ITEM_KINDS,
} from "@/domain/vocabulary";

function sqlList(values: readonly string[]): string {
  return values.map((value) => `'${value}'`).join(", ");
}

function isOneOf(table: string, column: string, values: readonly string[]) {
  return check(`${table}_${column}_valid`, sql.raw(`"${column}" IN (${sqlList(values)})`));
}

/** date(x) normalises impossible dates such as 30 February, so they fail this comparison. NULL passes. */
function isCalendarDate(table: string, column: string) {
  return check(`${table}_${column}_is_date`, sql.raw(`date("${column}") IS "${column}"`));
}

function isBoolean(table: string, column: string) {
  return check(`${table}_${column}_is_boolean`, sql.raw(`"${column}" IN (0, 1)`));
}

function isOrdered(table: string, start: string, end: string) {
  return check(`${table}_${start}_before_${end}`, sql.raw(`"${end}" IS NULL OR "${start}" IS NULL OR "${start}" <= "${end}"`));
}

/** Exactly one of the columns must be set: an exclusive arc. */
function exactlyOne(name: string, columns: readonly string[]) {
  const count = columns.map((column) => `("${column}" IS NOT NULL)`).join(" + ");
  return check(name, sql.raw(`${count} = 1`));
}

const createdAt = () => text("created_at").notNull();
const archivedAt = () => text("archived_at");

// ---------------------------------------------------------------------------
// People and skills
// ---------------------------------------------------------------------------

export const person = sqliteTable(
  "person",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    role: text("role").notNull().default(""),
    capacityMfte: integer("capacity_mfte").notNull(),
    notes: text("notes").notNull().default(""),
    createdAt: createdAt(),
    archivedAt: archivedAt(),
  },
  () => [check("person_capacity_range", sql.raw(`"capacity_mfte" BETWEEN 0 AND 1000`))],
);

export const skill = sqliteTable("skill", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
});

export const personSkill = sqliteTable(
  "person_skill",
  {
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "restrict" }),
    skillId: text("skill_id")
      .notNull()
      .references(() => skill.id, { onDelete: "restrict" }),
  },
  (t) => [primaryKey({ columns: [t.personId, t.skillId] }), index("person_skill_skill_idx").on(t.skillId)],
);

export const unavailability = sqliteTable(
  "unavailability",
  {
    id: text("id").primaryKey(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "restrict" }),
    kind: text("kind").notNull(),
    startDate: text("start_date").notNull(),
    endDate: text("end_date"),
    capacityLostPermille: integer("capacity_lost_permille").notNull().default(1000),
    note: text("note").notNull().default(""),
    createdAt: createdAt(),
  },
  (t) => [
    isOneOf("unavailability", "kind", UNAVAILABILITY_KINDS),
    isCalendarDate("unavailability", "start_date"),
    isCalendarDate("unavailability", "end_date"),
    isOrdered("unavailability", "start_date", "end_date"),
    check("unavailability_lost_range", sql.raw(`"capacity_lost_permille" BETWEEN 1 AND 1000`)),
    index("unavailability_person_idx").on(t.personId, t.startDate),
  ],
);

// ---------------------------------------------------------------------------
// Work items: the shared supertype of objectives and projects (ADR 0002)
// ---------------------------------------------------------------------------

export const workItem = sqliteTable(
  "work_item",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    name: text("name").notNull(),
    ownerId: text("owner_id").references(() => person.id, { onDelete: "restrict" }),
    priority: text("priority").notNull(),
    strategicImportance: text("strategic_importance").notNull(),
    status: text("status").notNull(),
    isCritical: integer("is_critical").notNull().default(0),
    createdAt: createdAt(),
    archivedAt: archivedAt(),
  },
  (t) => [
    unique("work_item_id_kind_unique").on(t.id, t.kind),
    isOneOf("work_item", "kind", WORK_ITEM_KINDS),
    isOneOf("work_item", "priority", PRIORITIES),
    isOneOf("work_item", "strategic_importance", STRATEGIC_IMPORTANCE),
    isBoolean("work_item", "is_critical"),
    check(
      "work_item_status_valid_for_kind",
      sql.raw(
        `("kind" = 'objective' AND "status" IN (${sqlList(OBJECTIVE_STATUSES)})) OR ` +
          `("kind" = 'project' AND "status" IN (${sqlList(PROJECT_STATUSES)}))`,
      ),
    ),
    index("work_item_owner_idx").on(t.ownerId),
  ],
);

export const objective = sqliteTable(
  "objective",
  {
    workItemId: text("work_item_id").primaryKey(),
    kind: text("kind").notNull().default("objective"),
    targetDate: text("target_date"),
    reviewDate: text("review_date"),
  },
  (t) => [
    foreignKey({ columns: [t.workItemId, t.kind], foreignColumns: [workItem.id, workItem.kind] }).onDelete("restrict"),
    check("objective_kind_fixed", sql.raw(`"kind" = 'objective'`)),
    isCalendarDate("objective", "target_date"),
    isCalendarDate("objective", "review_date"),
  ],
);

export const project = sqliteTable(
  "project",
  {
    workItemId: text("work_item_id").primaryKey(),
    kind: text("kind").notNull().default("project"),
    description: text("description").notNull().default(""),
    deliverables: text("deliverables").notNull().default(""),
    // Baseline, forecast and actual are separate fields and never overwrite one another.
    baselineStartDate: text("baseline_start_date"),
    baselineEndDate: text("baseline_end_date"),
    forecastStartDate: text("forecast_start_date"),
    forecastEndDate: text("forecast_end_date"),
    actualStartDate: text("actual_start_date"),
    actualEndDate: text("actual_end_date"),
  },
  (t) => [
    foreignKey({ columns: [t.workItemId, t.kind], foreignColumns: [workItem.id, workItem.kind] }).onDelete("restrict"),
    check("project_kind_fixed", sql.raw(`"kind" = 'project'`)),
    isCalendarDate("project", "baseline_start_date"),
    isCalendarDate("project", "baseline_end_date"),
    isCalendarDate("project", "forecast_start_date"),
    isCalendarDate("project", "forecast_end_date"),
    isCalendarDate("project", "actual_start_date"),
    isCalendarDate("project", "actual_end_date"),
    isOrdered("project", "baseline_start_date", "baseline_end_date"),
    isOrdered("project", "forecast_start_date", "forecast_end_date"),
    isOrdered("project", "actual_start_date", "actual_end_date"),
  ],
);

export const projectObjective = sqliteTable(
  "project_objective",
  {
    projectId: text("project_id")
      .notNull()
      .references(() => project.workItemId, { onDelete: "restrict" }),
    objectiveId: text("objective_id")
      .notNull()
      .references(() => objective.workItemId, { onDelete: "restrict" }),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.objectiveId] }), index("project_objective_objective_idx").on(t.objectiveId)],
);

export const workItemSkill = sqliteTable(
  "work_item_skill",
  {
    workItemId: text("work_item_id")
      .notNull()
      .references(() => workItem.id, { onDelete: "restrict" }),
    skillId: text("skill_id")
      .notNull()
      .references(() => skill.id, { onDelete: "restrict" }),
  },
  (t) => [primaryKey({ columns: [t.workItemId, t.skillId] }), index("work_item_skill_skill_idx").on(t.skillId)],
);

/** Health on projects, confidence on objectives: the composite FK ties each rating to the item's real kind. */
export const progressSignal = sqliteTable(
  "progress_signal",
  {
    id: text("id").primaryKey(),
    workItemId: text("work_item_id").notNull(),
    workItemKind: text("work_item_kind").notNull(),
    rating: text("rating").notNull(),
    note: text("note").notNull(),
    signalOn: text("signal_on").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({ columns: [t.workItemId, t.workItemKind], foreignColumns: [workItem.id, workItem.kind] }).onDelete("restrict"),
    isCalendarDate("progress_signal", "signal_on"),
    check(
      "progress_signal_rating_valid_for_kind",
      sql.raw(
        `("work_item_kind" = 'project' AND "rating" IN (${sqlList(HEALTH_RATINGS)})) OR ` +
          `("work_item_kind" = 'objective' AND "rating" IN (${sqlList(CONFIDENCE_RATINGS)}))`,
      ),
    ),
    index("progress_signal_item_idx").on(t.workItemId, t.signalOn),
  ],
);

// ---------------------------------------------------------------------------
// Objective versions and success criteria
// ---------------------------------------------------------------------------

/** Substantive objective fields live only here, so the current version is the highest version_no. */
export const objectiveVersion = sqliteTable(
  "objective_version",
  {
    id: text("id").primaryKey(),
    objectiveId: text("objective_id")
      .notNull()
      .references(() => objective.workItemId, { onDelete: "restrict" }),
    versionNo: integer("version_no").notNull(),
    description: text("description").notNull().default(""),
    rationale: text("rationale").notNull().default(""),
    targetOutcome: text("target_outcome").notNull().default(""),
    reason: text("reason"),
    createdAt: createdAt(),
  },
  (t) => [
    unique("objective_version_no_unique").on(t.objectiveId, t.versionNo),
    check("objective_version_no_positive", sql.raw(`"version_no" >= 1`)),
  ],
);

export const successCriterion = sqliteTable(
  "success_criterion",
  {
    id: text("id").primaryKey(),
    objectiveId: text("objective_id")
      .notNull()
      .references(() => objective.workItemId, { onDelete: "restrict" }),
    createdAt: createdAt(),
  },
  (t) => [index("success_criterion_objective_idx").on(t.objectiveId)],
);

/** A criterion's definition in one objective version. A moved target shows up as a difference between versions. */
export const criterionVersion = sqliteTable(
  "criterion_version",
  {
    objectiveVersionId: text("objective_version_id")
      .notNull()
      .references(() => objectiveVersion.id, { onDelete: "restrict" }),
    criterionId: text("criterion_id")
      .notNull()
      .references(() => successCriterion.id, { onDelete: "restrict" }),
    metric: text("metric").notNull(),
    unit: text("unit").notNull().default(""),
    baselineValue: real("baseline_value"),
    targetValue: real("target_value"),
  },
  (t) => [
    primaryKey({ columns: [t.objectiveVersionId, t.criterionId] }),
    index("criterion_version_criterion_idx").on(t.criterionId),
  ],
);

export const criterionMeasurement = sqliteTable(
  "criterion_measurement",
  {
    id: text("id").primaryKey(),
    criterionId: text("criterion_id")
      .notNull()
      .references(() => successCriterion.id, { onDelete: "restrict" }),
    value: real("value").notNull(),
    measuredOn: text("measured_on").notNull(),
    note: text("note").notNull().default(""),
    createdAt: createdAt(),
  },
  (t) => [
    isCalendarDate("criterion_measurement", "measured_on"),
    index("criterion_measurement_criterion_idx").on(t.criterionId, t.measuredOn),
  ],
);

// ---------------------------------------------------------------------------
// Hypotheses
// ---------------------------------------------------------------------------

export const hypothesis = sqliteTable(
  "hypothesis",
  {
    id: text("id").primaryKey(),
    objectiveId: text("objective_id")
      .notNull()
      .references(() => objective.workItemId, { onDelete: "restrict" }),
    statement: text("statement").notNull(),
    status: text("status").notNull().default("open"),
    statusReason: text("status_reason").notNull().default(""),
    createdAt: createdAt(),
    archivedAt: archivedAt(),
  },
  (t) => [isOneOf("hypothesis", "status", HYPOTHESIS_STATUSES), index("hypothesis_objective_idx").on(t.objectiveId)],
);

export const hypothesisProject = sqliteTable(
  "hypothesis_project",
  {
    hypothesisId: text("hypothesis_id")
      .notNull()
      .references(() => hypothesis.id, { onDelete: "restrict" }),
    projectId: text("project_id")
      .notNull()
      .references(() => project.workItemId, { onDelete: "restrict" }),
  },
  (t) => [primaryKey({ columns: [t.hypothesisId, t.projectId] }), index("hypothesis_project_project_idx").on(t.projectId)],
);

// ---------------------------------------------------------------------------
// Milestones and gates: different entities (brief 6.5)
// ---------------------------------------------------------------------------

export const milestone = sqliteTable(
  "milestone",
  {
    id: text("id").primaryKey(),
    workItemId: text("work_item_id")
      .notNull()
      .references(() => workItem.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    ownerId: text("owner_id").references(() => person.id, { onDelete: "restrict" }),
    // A null baseline means the milestone isn't committed yet.
    baselineDate: text("baseline_date"),
    forecastDate: text("forecast_date"),
    actualDate: text("actual_date"),
    status: text("status").notNull().default("not_started"),
    isCritical: integer("is_critical").notNull().default(0),
    createdAt: createdAt(),
    archivedAt: archivedAt(),
  },
  (t) => [
    isOneOf("milestone", "status", MILESTONE_STATUSES),
    isCalendarDate("milestone", "baseline_date"),
    isCalendarDate("milestone", "forecast_date"),
    isCalendarDate("milestone", "actual_date"),
    isBoolean("milestone", "is_critical"),
    check("milestone_completed_has_actual", sql.raw(`("status" = 'completed') = ("actual_date" IS NOT NULL)`)),
    index("milestone_work_item_idx").on(t.workItemId),
    index("milestone_forecast_idx").on(t.forecastDate),
  ],
);

export const gate = sqliteTable(
  "gate",
  {
    id: text("id").primaryKey(),
    workItemId: text("work_item_id")
      .notNull()
      .references(() => workItem.id, { onDelete: "restrict" }),
    // Objective version current at creation, so moved goalposts are visible. Null for project gates.
    objectiveVersionId: text("objective_version_id").references(() => objectiveVersion.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    decisionOwnerId: text("decision_owner_id").references(() => person.id, { onDelete: "restrict" }),
    // The actual decision date comes from gate_decision.
    baselineDate: text("baseline_date"),
    forecastDate: text("forecast_date"),
    scientificQuestion: text("scientific_question").notNull().default(""),
    originalHypothesis: text("original_hypothesis").notNull().default(""),
    evidenceRequired: text("evidence_required").notNull().default(""),
    keyUncertainties: text("key_uncertainties").notNull().default(""),
    ownerRecommendation: text("owner_recommendation").notNull().default(""),
    criteriaLockedAt: text("criteria_locked_at"),
    createdAt: createdAt(),
    archivedAt: archivedAt(),
  },
  (t) => [
    isCalendarDate("gate", "baseline_date"),
    isCalendarDate("gate", "forecast_date"),
    index("gate_work_item_idx").on(t.workItemId),
    index("gate_forecast_idx").on(t.forecastDate),
  ],
);

export const milestoneGate = sqliteTable(
  "milestone_gate",
  {
    milestoneId: text("milestone_id")
      .notNull()
      .references(() => milestone.id, { onDelete: "restrict" }),
    gateId: text("gate_id")
      .notNull()
      .references(() => gate.id, { onDelete: "restrict" }),
  },
  (t) => [primaryKey({ columns: [t.milestoneId, t.gateId] }), index("milestone_gate_gate_idx").on(t.gateId)],
);

export const hypothesisGate = sqliteTable(
  "hypothesis_gate",
  {
    hypothesisId: text("hypothesis_id")
      .notNull()
      .references(() => hypothesis.id, { onDelete: "restrict" }),
    gateId: text("gate_id")
      .notNull()
      .references(() => gate.id, { onDelete: "restrict" }),
  },
  (t) => [primaryKey({ columns: [t.hypothesisId, t.gateId] }), index("hypothesis_gate_gate_idx").on(t.gateId)],
);

export const gateCriterion = sqliteTable(
  "gate_criterion",
  {
    id: text("id").primaryKey(),
    gateId: text("gate_id")
      .notNull()
      .references(() => gate.id, { onDelete: "restrict" }),
    description: text("description").notNull(),
    supersedesId: text("supersedes_id").references((): AnySQLiteColumn => gateCriterion.id, { onDelete: "restrict" }),
    isWithdrawn: integer("is_withdrawn").notNull().default(0),
    isPostHoc: integer("is_post_hoc").notNull().default(0),
    postHocReason: text("post_hoc_reason"),
    createdAt: createdAt(),
  },
  (t) => [
    isBoolean("gate_criterion", "is_withdrawn"),
    isBoolean("gate_criterion", "is_post_hoc"),
    check("gate_criterion_post_hoc_has_reason", sql.raw(`"is_post_hoc" = 0 OR "post_hoc_reason" IS NOT NULL`)),
    index("gate_criterion_gate_idx").on(t.gateId),
  ],
);

export const gateDecision = sqliteTable(
  "gate_decision",
  {
    id: text("id").primaryKey(),
    gateId: text("gate_id")
      .notNull()
      .references(() => gate.id, { onDelete: "restrict" }),
    outcome: text("outcome").notNull(),
    rationale: text("rationale").notNull(),
    resourcesAuthorised: text("resources_authorised").notNull().default(""),
    nextReviewDate: text("next_review_date"),
    decidedById: text("decided_by_id").references(() => person.id, { onDelete: "restrict" }),
    decidedOn: text("decided_on").notNull(),
    supersedesId: text("supersedes_id").references((): AnySQLiteColumn => gateDecision.id, { onDelete: "restrict" }),
    correctionReason: text("correction_reason"),
    createdAt: createdAt(),
  },
  (t) => [
    isOneOf("gate_decision", "outcome", GATE_OUTCOMES),
    isCalendarDate("gate_decision", "next_review_date"),
    isCalendarDate("gate_decision", "decided_on"),
    check("gate_decision_correction_has_reason", sql.raw(`"supersedes_id" IS NULL OR "correction_reason" IS NOT NULL`)),
    index("gate_decision_gate_idx").on(t.gateId, t.decidedOn),
  ],
);

/** Conditions on a CONDITIONAL GO. Mutable, tracked until met; changes go to change_event. */
export const gateCondition = sqliteTable(
  "gate_condition",
  {
    id: text("id").primaryKey(),
    decisionId: text("decision_id")
      .notNull()
      .references(() => gateDecision.id, { onDelete: "restrict" }),
    description: text("description").notNull(),
    status: text("status").notNull().default("open"),
    dueDate: text("due_date"),
    resolvedOn: text("resolved_on"),
    resolutionNote: text("resolution_note").notNull().default(""),
    createdAt: createdAt(),
  },
  (t) => [
    isOneOf("gate_condition", "status", CONDITION_STATUSES),
    isCalendarDate("gate_condition", "due_date"),
    isCalendarDate("gate_condition", "resolved_on"),
    check("gate_condition_resolved_has_date", sql.raw(`("status" = 'open') = ("resolved_on" IS NULL)`)),
    index("gate_condition_decision_idx").on(t.decisionId),
  ],
);

/** The only legitimate route to changing a baseline: the guard triggers read the newest row. */
export const rebaseline = sqliteTable(
  "rebaseline",
  {
    id: text("id").primaryKey(),
    projectId: text("project_id").references(() => project.workItemId, { onDelete: "restrict" }),
    milestoneId: text("milestone_id").references(() => milestone.id, { onDelete: "restrict" }),
    gateId: text("gate_id").references(() => gate.id, { onDelete: "restrict" }),
    field: text("field").notNull(),
    oldDate: text("old_date").notNull(),
    newDate: text("new_date").notNull(),
    reason: text("reason").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    exactlyOne("rebaseline_one_subject", ["project_id", "milestone_id", "gate_id"]),
    isOneOf("rebaseline", "field", REBASELINE_FIELDS),
    isCalendarDate("rebaseline", "old_date"),
    isCalendarDate("rebaseline", "new_date"),
    check("rebaseline_reason_present", sql.raw(`length(trim("reason")) > 0`)),
    check("rebaseline_dates_differ", sql.raw(`"old_date" <> "new_date"`)),
    check(
      "rebaseline_field_matches_subject",
      sql.raw(`("project_id" IS NOT NULL AND "field" IN ('start', 'end')) OR ("project_id" IS NULL AND "field" = 'date')`),
    ),
    index("rebaseline_project_idx").on(t.projectId),
    index("rebaseline_milestone_idx").on(t.milestoneId),
    index("rebaseline_gate_idx").on(t.gateId),
  ],
);

// ---------------------------------------------------------------------------
// Resources
// ---------------------------------------------------------------------------

export const scenario = sqliteTable(
  "scenario",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    status: text("status").notNull().default("open"),
    createdAt: createdAt(),
    resolvedAt: text("resolved_at"),
  },
  () => [isOneOf("scenario", "status", SCENARIO_STATUSES)],
);

export const allocation = sqliteTable(
  "allocation",
  {
    id: text("id").primaryKey(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "restrict" }),
    workItemId: text("work_item_id")
      .notNull()
      .references(() => workItem.id, { onDelete: "restrict" }),
    // Null means the real plan. A scenario row overlays it (ADR 0003).
    scenarioId: text("scenario_id").references(() => scenario.id, { onDelete: "restrict" }),
    startDate: text("start_date").notNull(),
    // Null means open-ended ("from now on").
    endDate: text("end_date"),
    mfte: integer("mfte").notNull(),
    note: text("note").notNull().default(""),
    createdAt: createdAt(),
  },
  (t) => [
    isCalendarDate("allocation", "start_date"),
    isCalendarDate("allocation", "end_date"),
    isOrdered("allocation", "start_date", "end_date"),
    check("allocation_mfte_valid", sql.raw(`"mfte" > 0 OR ("mfte" = 0 AND "scenario_id" IS NOT NULL)`)),
    // SQLite treats NULLs as distinct in UNIQUE, so the real plan needs its own partial index.
    uniqueIndex("allocation_real_plan_unique")
      .on(t.personId, t.workItemId, t.startDate)
      .where(sql.raw(`"scenario_id" IS NULL`)),
    uniqueIndex("allocation_scenario_unique")
      .on(t.personId, t.workItemId, t.scenarioId, t.startDate)
      .where(sql.raw(`"scenario_id" IS NOT NULL`)),
    index("allocation_work_item_idx").on(t.workItemId, t.startDate),
    index("allocation_scenario_idx").on(t.scenarioId),
  ],
);

/**
 * What was really spent, recorded only where it differed from the plan (ADR 0008). With no row, a month went as
 * planned. Append-only: a correction adds a row that supersedes the last one.
 */
export const actualConsumption = sqliteTable(
  "actual_consumption",
  {
    id: text("id").primaryKey(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "restrict" }),
    workItemId: text("work_item_id")
      .notNull()
      .references(() => workItem.id, { onDelete: "restrict" }),
    // Always the first of the month.
    month: text("month").notNull(),
    mfte: integer("mfte").notNull(),
    note: text("note").notNull().default(""),
    supersedesId: text("supersedes_id").references((): AnySQLiteColumn => actualConsumption.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
  },
  (t) => [
    isCalendarDate("actual_consumption", "month"),
    check("actual_consumption_month_is_first", sql.raw(`strftime('%d', "month") = '01'`)),
    check("actual_consumption_mfte_valid", sql.raw(`"mfte" >= 0`)),
    uniqueIndex("actual_consumption_supersedes_unique").on(t.supersedesId).where(sql.raw(`"supersedes_id" IS NOT NULL`)),
    index("actual_consumption_key_idx").on(t.personId, t.workItemId, t.month),
    index("actual_consumption_work_item_idx").on(t.workItemId, t.month),
  ],
);

export const requirement = sqliteTable(
  "requirement",
  {
    id: text("id").primaryKey(),
    workItemId: text("work_item_id")
      .notNull()
      .references(() => workItem.id, { onDelete: "restrict" }),
    skillId: text("skill_id").references(() => skill.id, { onDelete: "restrict" }),
    startDate: text("start_date").notNull(),
    endDate: text("end_date"),
    mfte: integer("mfte").notNull(),
    note: text("note").notNull().default(""),
    createdAt: createdAt(),
  },
  (t) => [
    isCalendarDate("requirement", "start_date"),
    isCalendarDate("requirement", "end_date"),
    isOrdered("requirement", "start_date", "end_date"),
    check("requirement_mfte_positive", sql.raw(`"mfte" > 0`)),
    index("requirement_work_item_idx").on(t.workItemId, t.startDate),
  ],
);

// ---------------------------------------------------------------------------
// Finance (ADR 0011). Whole currency units throughout. People cost isn't stored: it's allocations x rates.
// ---------------------------------------------------------------------------

/** A month column holds the first of a month. NULL passes, like the date checks. */
function isFirstOfMonth(table: string, column: string) {
  return check(`${table}_${column}_is_month`, sql.raw(`"${column}" IS NULL OR strftime('%d', "${column}") = '01'`));
}

const MAX_AMOUNT_SQL = "1000000000";

/** A person's fully loaded monthly cost at 1.0 FTE, from a month on. An input, so it can be corrected or removed. */
export const personCostRate = sqliteTable(
  "person_cost_rate",
  {
    id: text("id").primaryKey(),
    personId: text("person_id")
      .notNull()
      .references(() => person.id, { onDelete: "restrict" }),
    effectiveFrom: text("effective_from").notNull(),
    monthlyCost: integer("monthly_cost").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    isCalendarDate("person_cost_rate", "effective_from"),
    isFirstOfMonth("person_cost_rate", "effective_from"),
    check("person_cost_rate_amount_range", sql.raw(`"monthly_cost" BETWEEN 0 AND ${MAX_AMOUNT_SQL}`)),
    uniqueIndex("person_cost_rate_person_month_unique").on(t.personId, t.effectiveFrom),
  ],
);

/** Planned spend on something other than people. Archived, never deleted. */
export const costLine = sqliteTable(
  "cost_line",
  {
    id: text("id").primaryKey(),
    workItemId: text("work_item_id")
      .notNull()
      .references(() => workItem.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    category: text("category").notNull(),
    profile: text("profile").notNull(),
    timing: text("timing").notNull(),
    // Per month for "monthly", the total for the shared profiles, null for "custom".
    amount: integer("amount"),
    fromMonth: text("from_month"),
    toMonth: text("to_month"),
    note: text("note").notNull().default(""),
    createdAt: createdAt(),
    archivedAt: archivedAt(),
  },
  (t) => [
    isOneOf("cost_line", "category", COST_CATEGORIES),
    isOneOf("cost_line", "profile", COST_PROFILES),
    isOneOf("cost_line", "timing", COST_TIMINGS),
    check("cost_line_name_present", sql.raw(`length(trim("name")) > 0`)),
    check("cost_line_amount_matches_profile", sql.raw(`("profile" = 'custom') = ("amount" IS NULL)`)),
    check("cost_line_amount_range", sql.raw(`"amount" IS NULL OR "amount" BETWEEN 0 AND ${MAX_AMOUNT_SQL}`)),
    check("cost_line_custom_on_set_months", sql.raw(`"profile" <> 'custom' OR "timing" = 'set_months'`)),
    check(
      "cost_line_months_match_timing",
      sql.raw(`("timing" = 'set_months' AND "from_month" IS NOT NULL AND "to_month" IS NOT NULL) OR ("timing" = 'follows_work' AND "from_month" IS NULL AND "to_month" IS NULL)`),
    ),
    isCalendarDate("cost_line", "from_month"),
    isCalendarDate("cost_line", "to_month"),
    isFirstOfMonth("cost_line", "from_month"),
    isFirstOfMonth("cost_line", "to_month"),
    isOrdered("cost_line", "from_month", "to_month"),
    index("cost_line_work_item_idx").on(t.workItemId),
  ],
);

/** A "custom" line's amount for one month. A month with no row is nothing. */
export const costLineMonth = sqliteTable(
  "cost_line_month",
  {
    costLineId: text("cost_line_id")
      .notNull()
      .references(() => costLine.id, { onDelete: "restrict" }),
    month: text("month").notNull(),
    amount: integer("amount").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.costLineId, t.month] }),
    isCalendarDate("cost_line_month", "month"),
    isFirstOfMonth("cost_line_month", "month"),
    check("cost_line_month_amount_range", sql.raw(`"amount" BETWEEN 0 AND ${MAX_AMOUNT_SQL}`)),
  ],
);

/**
 * A budget: the forecast frozen on the day it was set, month by month and category by category. Append-only: a new
 * budget supersedes the standing one and needs a reason, so the first is never lost. The amounts are a frozen record
 * that nothing queries inside, so they're JSON, as trend snapshots are (ADR 0007).
 */
export const budgetBaseline = sqliteTable(
  "budget_baseline",
  {
    id: text("id").primaryKey(),
    workItemId: text("work_item_id")
      .notNull()
      .references(() => workItem.id, { onDelete: "restrict" }),
    setOn: text("set_on").notNull(),
    reason: text("reason").notNull().default(""),
    supersedesId: text("supersedes_id").references((): AnySQLiteColumn => budgetBaseline.id, { onDelete: "restrict" }),
    total: integer("total").notNull(),
    amounts: text("amounts").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    isCalendarDate("budget_baseline", "set_on"),
    check("budget_baseline_amounts_is_json", sql.raw(`json_valid("amounts") AND json_type("amounts") = 'array'`)),
    check("budget_baseline_total_non_negative", sql.raw(`"total" >= 0`)),
    check("budget_baseline_reason_for_rebaseline", sql.raw(`"supersedes_id" IS NULL OR length(trim("reason")) > 0`)),
    uniqueIndex("budget_baseline_supersedes_unique").on(t.supersedesId).where(sql.raw(`"supersedes_id" IS NOT NULL`)),
    index("budget_baseline_work_item_idx").on(t.workItemId),
  ],
);

// ---------------------------------------------------------------------------
// Dependencies, risks, decisions, evidence, history, settings
// ---------------------------------------------------------------------------

export const dependency = sqliteTable(
  "dependency",
  {
    id: text("id").primaryKey(),
    type: text("type").notNull(),
    blockerWorkItemId: text("blocker_work_item_id").references(() => workItem.id, { onDelete: "restrict" }),
    blockerMilestoneId: text("blocker_milestone_id").references(() => milestone.id, { onDelete: "restrict" }),
    blockedWorkItemId: text("blocked_work_item_id").references(() => workItem.id, { onDelete: "restrict" }),
    blockedMilestoneId: text("blocked_milestone_id").references(() => milestone.id, { onDelete: "restrict" }),
    note: text("note").notNull().default(""),
    createdAt: createdAt(),
    archivedAt: archivedAt(),
  },
  (t) => [
    isOneOf("dependency", "type", DEPENDENCY_TYPES),
    exactlyOne("dependency_one_blocker", ["blocker_work_item_id", "blocker_milestone_id"]),
    exactlyOne("dependency_one_blocked", ["blocked_work_item_id", "blocked_milestone_id"]),
    check(
      "dependency_not_self",
      sql.raw(
        `"blocker_work_item_id" IS NOT "blocked_work_item_id" OR "blocker_work_item_id" IS NULL`,
      ),
    ),
    check(
      "dependency_milestone_not_self",
      sql.raw(`"blocker_milestone_id" IS NOT "blocked_milestone_id" OR "blocker_milestone_id" IS NULL`),
    ),
    index("dependency_blocker_item_idx").on(t.blockerWorkItemId),
    index("dependency_blocker_milestone_idx").on(t.blockerMilestoneId),
    index("dependency_blocked_item_idx").on(t.blockedWorkItemId),
    index("dependency_blocked_milestone_idx").on(t.blockedMilestoneId),
  ],
);

export const risk = sqliteTable(
  "risk",
  {
    id: text("id").primaryKey(),
    workItemId: text("work_item_id")
      .notNull()
      .references(() => workItem.id, { onDelete: "restrict" }),
    description: text("description").notNull(),
    probability: integer("probability").notNull(),
    impact: integer("impact").notNull(),
    ownerId: text("owner_id").references(() => person.id, { onDelete: "restrict" }),
    mitigation: text("mitigation").notNull().default(""),
    status: text("status").notNull().default("open"),
    reviewDate: text("review_date"),
    createdAt: createdAt(),
    archivedAt: archivedAt(),
  },
  (t) => [
    check("risk_probability_range", sql.raw(`"probability" BETWEEN 1 AND 5`)),
    check("risk_impact_range", sql.raw(`"impact" BETWEEN 1 AND 5`)),
    isOneOf("risk", "status", RISK_STATUSES),
    isCalendarDate("risk", "review_date"),
    index("risk_work_item_idx").on(t.workItemId),
  ],
);

/** Non-gate decisions. The decision log reads this and gate_decision together, with no copies. */
export const decisionLog = sqliteTable(
  "decision_log",
  {
    id: text("id").primaryKey(),
    workItemId: text("work_item_id").references(() => workItem.id, { onDelete: "restrict" }),
    category: text("category").notNull(),
    title: text("title").notNull(),
    rationale: text("rationale").notNull(),
    decidedById: text("decided_by_id").references(() => person.id, { onDelete: "restrict" }),
    decidedOn: text("decided_on").notNull(),
    supersedesId: text("supersedes_id").references((): AnySQLiteColumn => decisionLog.id, { onDelete: "restrict" }),
    correctionReason: text("correction_reason"),
    createdAt: createdAt(),
  },
  (t) => [
    isOneOf("decision_log", "category", DECISION_CATEGORIES),
    isCalendarDate("decision_log", "decided_on"),
    check("decision_log_correction_has_reason", sql.raw(`"supersedes_id" IS NULL OR "correction_reason" IS NOT NULL`)),
    index("decision_log_work_item_idx").on(t.workItemId, t.decidedOn),
  ],
);

export const evidence = sqliteTable(
  "evidence",
  {
    id: text("id").primaryKey(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    uri: text("uri"),
    summary: text("summary").notNull().default(""),
    recordedOn: text("recorded_on").notNull(),
    // Objective version current when recorded. Null if not linked to an objective.
    objectiveVersionId: text("objective_version_id").references(() => objectiveVersion.id, { onDelete: "restrict" }),
    createdAt: createdAt(),
    archivedAt: archivedAt(),
  },
  () => [
    isOneOf("evidence", "kind", EVIDENCE_KINDS),
    isCalendarDate("evidence", "recorded_on"),
  ],
);

export const evidenceLink = sqliteTable(
  "evidence_link",
  {
    id: text("id").primaryKey(),
    evidenceId: text("evidence_id")
      .notNull()
      .references(() => evidence.id, { onDelete: "restrict" }),
    workItemId: text("work_item_id").references(() => workItem.id, { onDelete: "restrict" }),
    milestoneId: text("milestone_id").references(() => milestone.id, { onDelete: "restrict" }),
    gateId: text("gate_id").references(() => gate.id, { onDelete: "restrict" }),
    hypothesisId: text("hypothesis_id").references(() => hypothesis.id, { onDelete: "restrict" }),
  },
  (t) => [
    exactlyOne("evidence_link_one_target", ["work_item_id", "milestone_id", "gate_id", "hypothesis_id"]),
    uniqueIndex("evidence_link_work_item_unique").on(t.evidenceId, t.workItemId).where(sql.raw(`"work_item_id" IS NOT NULL`)),
    uniqueIndex("evidence_link_milestone_unique").on(t.evidenceId, t.milestoneId).where(sql.raw(`"milestone_id" IS NOT NULL`)),
    uniqueIndex("evidence_link_gate_unique").on(t.evidenceId, t.gateId).where(sql.raw(`"gate_id" IS NOT NULL`)),
    uniqueIndex("evidence_link_hypothesis_unique").on(t.evidenceId, t.hypothesisId).where(sql.raw(`"hypothesis_id" IS NOT NULL`)),
    index("evidence_link_gate_idx").on(t.gateId),
    index("evidence_link_hypothesis_idx").on(t.hypothesisId),
    index("evidence_link_milestone_idx").on(t.milestoneId),
    index("evidence_link_work_item_idx").on(t.workItemId),
  ],
);

/**
 * Activity log. entity_id is deliberately a soft reference (ADR 0002). work_item_id is a real FK
 * and gives each item its freshness; only significant rows count as "meaningfully updated".
 */
export const changeEvent = sqliteTable(
  "change_event",
  {
    id: text("id").primaryKey(),
    occurredAt: text("occurred_at").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    workItemId: text("work_item_id").references(() => workItem.id, { onDelete: "restrict" }),
    action: text("action").notNull(),
    summary: text("summary").notNull(),
    isSignificant: integer("is_significant").notNull().default(1),
    origin: text("origin").notNull().default("person"),
  },
  (t) => [
    isOneOf("change_event", "entity_type", CHANGE_ENTITY_TYPES),
    isOneOf("change_event", "origin", CHANGE_ORIGINS),
    isBoolean("change_event", "is_significant"),
    index("change_event_work_item_idx").on(t.workItemId, t.occurredAt),
    index("change_event_entity_idx").on(t.entityType, t.entityId),
    index("change_event_occurred_idx").on(t.occurredAt),
  ],
);

/**
 * The portfolio's figures as they stood on one day, for trends. A JSON payload, because it's a frozen record of derived
 * figures and names: nothing queries inside it, and a later schema change mustn't rewrite it (ADR 0007).
 */
export const trendSnapshot = sqliteTable(
  "trend_snapshot",
  {
    id: text("id").primaryKey(),
    takenOn: text("taken_on").notNull(),
    metricsVersion: integer("metrics_version").notNull(),
    payload: text("payload").notNull(),
    createdAt: createdAt(),
    origin: text("origin").notNull().default("person"),
  },
  (t) => [
    isCalendarDate("trend_snapshot", "taken_on"),
    isOneOf("trend_snapshot", "origin", CHANGE_ORIGINS),
    check("trend_snapshot_version_positive", sql.raw(`"metrics_version" >= 1`)),
    check("trend_snapshot_payload_is_json", sql.raw(`json_valid("payload")`)),
    uniqueIndex("trend_snapshot_taken_on_unique").on(t.takenOn),
  ],
);

/** Single row with typed columns. Absent until first saved; DEFAULT_SETTINGS applies until then. */
export const settings = sqliteTable(
  "settings",
  {
    id: integer("id").primaryKey(),
    capacityDisplay: text("capacity_display").notNull(),
    standardHoursPerWeek: real("standard_hours_per_week").notNull(),
    milestoneLookaheadDays: integer("milestone_lookahead_days").notNull(),
    gateLookaheadDays: integer("gate_lookahead_days").notNull(),
    staleAfterDays: integer("stale_after_days").notNull(),
    maxSimultaneousPriorities: integer("max_simultaneous_priorities").notNull(),
    overAllocationTolerancePercent: real("over_allocation_tolerance_percent").notNull(),
    criticalRiskScore: integer("critical_risk_score").notNull(),
    backupDir: text("backup_dir"),
    utilisationWindowDays: integer("utilisation_window_days").notNull().default(28),
    hotspotMinEvents: integer("hotspot_min_events").notNull().default(3),
    hotspotWindowDays: integer("hotspot_window_days").notNull().default(7),
    planningHorizonMonths: integer("planning_horizon_months").notNull().default(6),
    snapshotIntervalDays: integer("snapshot_interval_days").notNull().default(7),
    currency: text("currency").notNull().default("GBP"),
    budgetTolerancePercent: integer("budget_tolerance_percent").notNull().default(5),
    autoBackupIntervalDays: integer("auto_backup_interval_days").notNull().default(1),
    autoBackupsKept: integer("auto_backups_kept").notNull().default(14),
  },
  () => [
    check("settings_single_row", sql.raw(`"id" = 1`)),
    isOneOf("settings", "capacity_display", CAPACITY_DISPLAY_UNITS),
    check("settings_hours_positive", sql.raw(`"standard_hours_per_week" > 0`)),
    check("settings_lookahead_non_negative", sql.raw(`"milestone_lookahead_days" >= 0 AND "gate_lookahead_days" >= 0`)),
    check("settings_stale_positive", sql.raw(`"stale_after_days" > 0`)),
    check("settings_priorities_positive", sql.raw(`"max_simultaneous_priorities" > 0`)),
    check("settings_tolerance_non_negative", sql.raw(`"over_allocation_tolerance_percent" >= 0`)),
    check("settings_critical_risk_range", sql.raw(`"critical_risk_score" BETWEEN 1 AND 25`)),
    isOneOf("settings", "currency", CURRENCIES),
    check("settings_budget_tolerance_range", sql.raw(`"budget_tolerance_percent" BETWEEN 0 AND 100`)),
    check("settings_auto_backup_interval_non_negative", sql.raw(`"auto_backup_interval_days" >= 0`)),
    check("settings_auto_backups_kept_positive", sql.raw(`"auto_backups_kept" >= 1`)),
  ],
);
