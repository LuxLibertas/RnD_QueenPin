// Display wording for stored values. The stored values stay stable; only this file is British English prose.
import type { BackupLabel } from "@/domain/backups";
import type { LinkState } from "@/domain/dependencies";
import type { UnplacedReason } from "@/domain/finance";
import type { WorkItemFacts } from "@/domain/portfolio";
import type {
  BudgetCategory,
  ConfidenceRating,
  CostProfile,
  CostTiming,
  DecisionCategory,
  DependencyType,
  EvidenceKind,
  GateOutcome,
  HealthRating,
  HypothesisStatus,
  MilestoneStatus,
  Priority,
  RiskStatus,
  ScenarioStatus,
  StrategicImportance,
  UnavailabilityKind,
} from "@/domain/vocabulary";

export const SCENARIO_STATUS_LABELS: Readonly<Record<ScenarioStatus, string>> = {
  open: "Open",
  promoted: "Promoted",
  discarded: "Discarded",
};

export const DEPENDENCY_TYPE_LABELS: Readonly<Record<DependencyType, string>> = {
  requires_completion: "Until it finishes",
  requires_start: "Until it starts",
};

/** What the blocker must do, to finish a sentence such as "waits for X to ...". */
export const DEPENDENCY_TYPE_VERBS: Readonly<Record<DependencyType, string>> = {
  requires_completion: "finish",
  requires_start: "start",
};

/** A dependency's state as the timeline and the matrix draw it. */
export const LINK_STATE_LABELS: Readonly<Record<LinkState, string>> = {
  met: "Already met",
  pending: "Waiting, on course",
  knock_on: "Knock-on: could push the date",
  stopped: "Blocker stopped without delivering",
};

export const RISK_STATUS_LABELS: Readonly<Record<RiskStatus, string>> = {
  open: "Open",
  mitigating: "Mitigating",
  accepted: "Accepted",
  closed: "Closed",
};

export const DECISION_CATEGORY_LABELS: Readonly<Record<DecisionCategory, string>> = {
  approach: "Approach",
  scope: "Scope",
  priority: "Priority",
  resources: "Resources",
  termination: "Termination",
  other: "Other",
};

export const HYPOTHESIS_LABELS: Readonly<Record<HypothesisStatus, string>> = {
  open: "Open",
  supported: "Supported",
  refuted: "Refuted",
  abandoned: "Abandoned",
};

export const EVIDENCE_LABELS: Readonly<Record<EvidenceKind, string>> = {
  link: "Link",
  file: "File reference",
  summary: "Summary",
};

export const UNAVAILABILITY_LABELS: Readonly<Record<UnavailabilityKind, string>> = {
  leave: "Leave",
  conference: "Conference",
  working_pattern: "Working pattern",
  other: "Other",
};

export const STATUS_LABELS: Readonly<Record<WorkItemFacts["status"], string>> = {
  proposed: "Proposed",
  active: "Active",
  on_hold: "On hold",
  achieved: "Achieved",
  abandoned: "Abandoned",
  planned: "Planned",
  blocked: "Blocked",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const MILESTONE_STATUS_LABELS: Readonly<Record<MilestoneStatus, string>> = {
  not_started: "Not started",
  in_progress: "In progress",
  completed: "Completed",
  blocked: "Blocked",
};

export const PRIORITY_LABELS: Readonly<Record<Priority, string>> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
};

export const IMPORTANCE_LABELS: Readonly<Record<StrategicImportance, string>> = {
  high: "High",
  medium: "Medium",
  low: "Low",
};

export const HEALTH_LABELS: Readonly<Record<HealthRating, string>> = {
  on_track: "On track",
  at_risk: "At risk",
  off_track: "Off track",
};

export const CONFIDENCE_LABELS: Readonly<Record<ConfidenceRating, string>> = {
  low: "Low confidence",
  medium: "Medium confidence",
  high: "High confidence",
};

export const OUTCOME_LABELS: Readonly<Record<GateOutcome, string>> = {
  go: "GO",
  conditional_go: "CONDITIONAL GO",
  pivot: "PIVOT",
  no_go: "NO-GO",
  defer: "DEFER",
};

export const COST_CATEGORY_LABELS: Readonly<Record<BudgetCategory, string>> = {
  people: "People",
  materials: "Materials and consumables",
  external_services: "External services",
  equipment: "Equipment",
  other: "Other",
};

/** How a line's money falls across its months, as a choice in a form. */
export const COST_PROFILE_LABELS: Readonly<Record<CostProfile, string>> = {
  monthly: "The same amount every month",
  spread: "A total, spread evenly (one-off costs too)",
  ramp_up: "A total, ramping up",
  ramp_down: "A total, ramping down",
  ramp_up_down: "A total, rising to a peak then falling",
  custom: "Month by month",
};

/** The same, short enough for a table. */
export const COST_PROFILE_SHORT_LABELS: Readonly<Record<CostProfile, string>> = {
  monthly: "Monthly",
  spread: "Spread evenly",
  ramp_up: "Ramp up",
  ramp_down: "Ramp down",
  ramp_up_down: "Up then down",
  custom: "Month by month",
};

export const COST_TIMING_LABELS: Readonly<Record<CostTiming, string>> = {
  follows_work: "Follows the work's dates",
  set_months: "Set months",
};

export const UNPLACED_REASON_LABELS: Readonly<Record<UnplacedReason, string>> = {
  no_start: "The work has no start date, so this line can't be placed. Set months on it, or give the work dates.",
  no_end: "The work has no end date, so this line can't be placed. Set months on it, or give the work an end.",
  ends_before_start: "The work's dates cross (it ends before it starts), so this line can't be placed.",
};

export const BACKUP_LABELS_TEXT: Readonly<Record<BackupLabel, string>> = {
  manual: "Manual",
  auto: "Automatic",
  "pre-migration": "Before an update",
  "pre-restore": "Before a restore",
  "pre-reset": "Before a reset",
};
