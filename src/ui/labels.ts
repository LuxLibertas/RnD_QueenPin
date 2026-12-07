// Display wording for stored values. The stored values stay stable; only this file is British English prose.
import type { LinkState } from "@/domain/dependencies";
import type { WorkItemFacts } from "@/domain/portfolio";
import type {
  ConfidenceRating,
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
