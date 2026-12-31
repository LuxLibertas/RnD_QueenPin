// Fixed vocabularies. Database CHECK constraints and derived logic both read these,
// so a value can't exist in one and not the other. British English labels live in the UI layer.

export const WORK_ITEM_KINDS = ["objective", "project"] as const;
export type WorkItemKind = (typeof WORK_ITEM_KINDS)[number];

export const OBJECTIVE_STATUSES = ["proposed", "active", "on_hold", "achieved", "abandoned"] as const;
export type ObjectiveStatus = (typeof OBJECTIVE_STATUSES)[number];

export const PROJECT_STATUSES = ["planned", "active", "on_hold", "blocked", "completed", "cancelled"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const PRIORITIES = ["critical", "high", "medium", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const STRATEGIC_IMPORTANCE = ["high", "medium", "low"] as const;
export type StrategicImportance = (typeof STRATEGIC_IMPORTANCE)[number];

export const HEALTH_RATINGS = ["on_track", "at_risk", "off_track"] as const;
export type HealthRating = (typeof HEALTH_RATINGS)[number];

export const CONFIDENCE_RATINGS = ["low", "medium", "high"] as const;
export type ConfidenceRating = (typeof CONFIDENCE_RATINGS)[number];

export const HYPOTHESIS_STATUSES = ["open", "supported", "refuted", "abandoned"] as const;
export type HypothesisStatus = (typeof HYPOTHESIS_STATUSES)[number];

// "Delayed" is derived from dates, not stored. See ADR 0004.
export const MILESTONE_STATUSES = ["not_started", "in_progress", "completed", "blocked"] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export const GATE_OUTCOMES = ["go", "conditional_go", "pivot", "no_go", "defer"] as const;
export type GateOutcome = (typeof GATE_OUTCOMES)[number];

export const CONDITION_STATUSES = ["open", "met", "waived"] as const;
export type ConditionStatus = (typeof CONDITION_STATUSES)[number];

export const UNAVAILABILITY_KINDS = ["leave", "conference", "working_pattern", "other"] as const;
export type UnavailabilityKind = (typeof UNAVAILABILITY_KINDS)[number];

export const SCENARIO_STATUSES = ["open", "promoted", "discarded"] as const;
export type ScenarioStatus = (typeof SCENARIO_STATUSES)[number];

export const DEPENDENCY_TYPES = ["requires_completion", "requires_start"] as const;
export type DependencyType = (typeof DEPENDENCY_TYPES)[number];

export const RISK_STATUSES = ["open", "mitigating", "accepted", "closed"] as const;
export type RiskStatus = (typeof RISK_STATUSES)[number];

export const DECISION_CATEGORIES = ["approach", "scope", "priority", "resources", "termination", "other"] as const;
export type DecisionCategory = (typeof DECISION_CATEGORIES)[number];

export const EVIDENCE_KINDS = ["link", "file", "summary"] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export const REBASELINE_FIELDS = ["date", "start", "end"] as const;
export type RebaselineField = (typeof REBASELINE_FIELDS)[number];

// Finance (ADR 0011). People cost isn't a cost line: it comes from allocations and each person's rate.
export const COST_CATEGORIES = ["materials", "external_services", "equipment", "other"] as const;
export type CostCategory = (typeof COST_CATEGORIES)[number];

/** What a budget is frozen by: the cost line categories, and people. */
export const BUDGET_CATEGORIES = ["people", ...COST_CATEGORIES] as const;
export type BudgetCategory = (typeof BUDGET_CATEGORIES)[number];

/** How a line's amount falls across its months. "monthly" repeats the amount; the rest share out a total. */
export const COST_PROFILES = ["monthly", "spread", "ramp_up", "ramp_down", "ramp_up_down", "custom"] as const;
export type CostProfile = (typeof COST_PROFILES)[number];

/** Whether a line runs across the work's own dates, and moves when they do, or across months set on the line. */
export const COST_TIMINGS = ["follows_work", "set_months"] as const;
export type CostTiming = (typeof COST_TIMINGS)[number];

export const CURRENCIES = ["GBP", "EUR", "USD", "CHF"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const CHANGE_ENTITY_TYPES = [
  "objective",
  "project",
  "hypothesis",
  "milestone",
  "gate",
  "person",
  "allocation",
  "requirement",
  "unavailability",
  "dependency",
  "risk",
  "decision",
  "evidence",
  "scenario",
  "settings",
  "cost_line",
  "cost_rate",
  "budget",
] as const;
export type ChangeEntityType = (typeof CHANGE_ENTITY_TYPES)[number];

/** Who made a change: a person using the app, or an AI through the optional MCP extension. */
export const CHANGE_ORIGINS = ["person", "ai"] as const;
export type ChangeOrigin = (typeof CHANGE_ORIGINS)[number];

export const CAPACITY_DISPLAY_UNITS = ["fte_percent", "hours_per_week"] as const;
