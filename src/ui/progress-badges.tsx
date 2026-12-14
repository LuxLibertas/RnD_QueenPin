import type { ConfidenceRating, GateOutcome, HealthRating, MilestoneStatus } from "@/domain/vocabulary";
import type { WorkItemFacts } from "@/domain/portfolio";
import { Badge, type Tone } from "./Badge";
import { CONFIDENCE_LABELS, HEALTH_LABELS, MILESTONE_STATUS_LABELS, OUTCOME_LABELS, STATUS_LABELS } from "./labels";

const STATUS_TONES: Readonly<Record<WorkItemFacts["status"], Tone>> = {
  proposed: "neutral",
  planned: "neutral",
  active: "info",
  on_hold: "neutral",
  blocked: "danger",
  achieved: "ok",
  completed: "ok",
  abandoned: "neutral",
  cancelled: "neutral",
};

export function StatusBadge({ status }: { status: WorkItemFacts["status"] }) {
  return <Badge tone={STATUS_TONES[status]}>{STATUS_LABELS[status]}</Badge>;
}

const MILESTONE_TONES: Readonly<Record<MilestoneStatus, Tone>> = {
  not_started: "neutral",
  in_progress: "info",
  completed: "ok",
  blocked: "danger",
};

export function MilestoneStatusBadge({ status }: { status: MilestoneStatus }) {
  return <Badge tone={MILESTONE_TONES[status]}>{MILESTONE_STATUS_LABELS[status]}</Badge>;
}

export const HEALTH_TONES: Readonly<Record<HealthRating, Tone>> = { on_track: "ok", at_risk: "warn", off_track: "danger" };

export function HealthBadge({ rating }: { rating: HealthRating }) {
  return <Badge tone={HEALTH_TONES[rating]}>{HEALTH_LABELS[rating]}</Badge>;
}

export const CONFIDENCE_TONES: Readonly<Record<ConfidenceRating, Tone>> = { low: "warn", medium: "info", high: "ok" };

export function ConfidenceBadge({ rating }: { rating: ConfidenceRating }) {
  return <Badge tone={CONFIDENCE_TONES[rating]}>{CONFIDENCE_LABELS[rating]}</Badge>;
}

const OUTCOME_TONES: Readonly<Record<GateOutcome, Tone>> = { go: "ok", conditional_go: "info", pivot: "warn", no_go: "danger", defer: "neutral" };

export function OutcomeBadge({ outcome }: { outcome: GateOutcome }) {
  return <Badge tone={OUTCOME_TONES[outcome]}>{OUTCOME_LABELS[outcome]}</Badge>;
}
