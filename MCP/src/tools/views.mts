// How records read in an answer: labels rather than codes, and baseline, forecast and actual dates always apart.
import type { AttentionGroups, AttentionItem } from "@/domain/attention";
import { localCalendarDate, type CalendarDate } from "@/domain/calendar-date";
import { analyseDependencies, describeLinks, type DependencyEnd } from "@/domain/dependencies";
import { evidenceLocation } from "@/domain/evidence";
import { gateState, openConditions, type ConditionFacts, type GateDates } from "@/domain/gate-status";
import { daysLate, isDelayed, isOverdue, varianceDays, type MilestoneDates } from "@/domain/milestone-status";
import type { CriterionProgress } from "@/domain/objective-progress";
import type { PortfolioRow, PortfolioSnapshot } from "@/domain/portfolio";
import type { WorkItemResources } from "@/domain/resource-summary";
import { isCriticalRisk, isPastReview, riskScore } from "@/domain/risks";
import type { SchedulePosition } from "@/domain/schedule-position";
import type { ConfidenceRating, DependencyType, EvidenceKind, HealthRating, RiskStatus } from "@/domain/vocabulary";
import type { AllocationRow, ChangeEntry, DecisionEntry, DependencyRow, RebaselineRow, WorkItemRef } from "@/server/queries/details";
import { formatApproachCounts, formatMeasure, pluralise } from "@/ui/format";
import { CONFIDENCE_LABELS, DECISION_CATEGORY_LABELS, DEPENDENCY_TYPE_VERBS, EVIDENCE_LABELS, HEALTH_LABELS, IMPORTANCE_LABELS, LINK_STATE_LABELS, MILESTONE_STATUS_LABELS, OUTCOME_LABELS, PRIORITY_LABELS, RISK_STATUS_LABELS, STATUS_LABELS } from "@/ui/labels";
import { AI_ID_PREFIX } from "../ai-label.mts";
import type { Session } from "./shared.mts";

type Reader = Pick<Session, "today" | "settings" | "capacity">;

/** "2026-12-30 14:05" on this computer's clock. */
export function localTime(isoTimestamp: string): string {
  const instant = new Date(isoTimestamp);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${localCalendarDate(instant)} ${pad(instant.getHours())}:${pad(instant.getMinutes())}`;
}

export function refView(ref: Pick<WorkItemRef, "id" | "name" | "kind">) {
  return { type: ref.kind, id: ref.id, name: ref.name };
}

export function scheduleView(schedule: SchedulePosition) {
  if (schedule.basis === "not_set") return { position: "Not set", basis: "There are no dates to compare" };
  const { slipDays } = schedule;
  return {
    position: slipDays === 0 ? "On schedule" : slipDays > 0 ? `${pluralise(slipDays, "day")} behind` : `${pluralise(-slipDays, "day")} ahead`,
    basis: schedule.basis === "critical_milestones" ? `The worst slip among ${pluralise(schedule.milestoneCount, "unfinished critical milestone")}` : "End date against the baseline end date",
  };
}

export function resourcesView({ capacity, settings }: Reader, resources: WorkItemResources) {
  return {
    allocated: capacity(resources.allocatedMfte),
    required: resources.requiredMfte === null ? "Not set" : capacity(resources.requiredMfte),
    people: resources.peopleCount,
    isUnderResourced: resources.isUnderResourced,
    basis: `Planned, averaged over the next ${settings.utilisationWindowDays} days`,
  };
}

const healthLabel = (rating: string | undefined) => (rating === undefined ? "No health set" : HEALTH_LABELS[rating as HealthRating]);
const confidenceLabel = (rating: string | undefined) => (rating === undefined ? "No confidence set" : CONFIDENCE_LABELS[rating as ConfidenceRating]);

/** Health on a project, confidence on an objective: a person's own judgement, with the day they gave it. */
export function ratingView(kind: "objective" | "project", signal: { rating: string; note: string; signalOn: CalendarDate } | null) {
  return { rating: kind === "project" ? healthLabel(signal?.rating) : confidenceLabel(signal?.rating), setOn: signal?.signalOn ?? null, note: signal?.note ?? null };
}

/** A row of the objectives or projects list. */
export function workRowView(reader: Reader, row: PortfolioRow) {
  const { progress, nextEvent } = row;
  return {
    type: row.kind,
    id: row.id,
    name: row.name,
    status: STATUS_LABELS[row.status],
    priority: PRIORITY_LABELS[row.priority],
    importance: IMPORTANCE_LABELS[row.strategicImportance],
    isCritical: row.isCritical,
    owner: row.ownerName,
    ...(progress.kind === "project"
      ? { health: healthLabel(progress.health?.rating), schedule: scheduleView(progress.schedule).position, forecastOrBaselineEnd: row.targetDate }
      : { confidence: confidenceLabel(progress.confidence?.rating), approaches: formatApproachCounts(progress.approaches), targetOrReviewDate: row.targetDate }),
    allocated: reader.capacity(row.resources.allocatedMfte),
    required: row.resources.requiredMfte === null ? "Not set" : reader.capacity(row.resources.requiredMfte),
    nextEvent: nextEvent === null ? null : { type: nextEvent.kind, id: nextEvent.id, name: nextEvent.name, date: nextEvent.date, isOverdue: nextEvent.isOverdue, ...(row.nextEventVia === null ? {} : { fromProject: row.nextEventVia }) },
    daysSinceUpdate: row.ageDays,
    isStale: row.isStale,
  };
}

export function milestoneView(milestone: MilestoneDates & { id: string; name: string; isCritical: boolean }, today: CalendarDate) {
  return {
    type: "milestone" as const,
    id: milestone.id,
    name: milestone.name,
    status: MILESTONE_STATUS_LABELS[milestone.status],
    isCritical: milestone.isCritical,
    baselineDate: milestone.baselineDate,
    forecastDate: milestone.forecastDate,
    actualDate: milestone.actualDate,
    daysFromBaseline: varianceDays(milestone),
    isDelayed: isDelayed(milestone, today),
    daysLate: daysLate(milestone, today),
    isOverdue: isOverdue(milestone, today),
  };
}

export function gateView(gate: GateDates & { id: string; name: string; conditions: readonly ConditionFacts[] }, today: CalendarDate) {
  const state = gateState(gate, today);
  return {
    type: "gate" as const,
    id: gate.id,
    name: gate.name,
    status: state.isAwaitingDecision ? (state.isDeferred ? "Deferred, awaiting a decision" : "Awaiting a decision") : "Decided",
    decisionDue: state.dueDate,
    isOverdue: state.isOverdue,
    latestDecision: state.latest === null ? null : { outcome: OUTCOME_LABELS[state.latest.outcome], decidedOn: state.latest.decidedOn },
    openConditions: openConditions(gate.decisions, gate.conditions).length,
    baselineDate: gate.baselineDate,
    forecastDate: gate.forecastDate,
  };
}

export function criterionView(criterion: CriterionProgress) {
  const measure = (value: number | null) => (value === null ? null : formatMeasure(value, criterion.unit));
  const trends = { towards: "Moving towards target", away: "Moving away from target", flat: "No change" };
  return {
    id: criterion.id,
    metric: criterion.metric,
    baseline: measure(criterion.baselineValue),
    current: measure(criterion.currentValue),
    measuredOn: criterion.measuredOn,
    target: measure(criterion.targetValue),
    percentOfWayToTarget: criterion.fraction === null ? null : Math.round(criterion.fraction * 100),
    trend: criterion.trend === null ? "Not enough values" : trends[criterion.trend],
    targetHasMoved: criterion.targetMoved,
    measurements: criterion.history.map((row) => ({ on: row.measuredOn, value: formatMeasure(row.value, criterion.unit) })),
  };
}

export function riskView({ settings, today }: Reader, risk: { id: string; description: string; probability: number; impact: number; status: string; ownerName: string | null; mitigation: string; reviewDate: string | null }) {
  const facts = { ...risk, status: risk.status as RiskStatus };
  return {
    id: risk.id,
    description: risk.description,
    score: riskScore(risk),
    probability: `${risk.probability} of 5`,
    impact: `${risk.impact} of 5`,
    isCritical: isCriticalRisk(facts, settings.criticalRiskScore),
    status: RISK_STATUS_LABELS[facts.status],
    owner: risk.ownerName,
    mitigation: risk.mitigation,
    reviewDate: risk.reviewDate,
    isPastReview: isPastReview(facts, today),
  };
}

export function decisionView(decision: DecisionEntry) {
  return {
    id: decision.id,
    kind: decision.kind === "gate" ? "Gate decision" : "Other decision",
    title: decision.title,
    ...(decision.outcome === null ? {} : { outcome: OUTCOME_LABELS[decision.outcome] }),
    ...(decision.category === null ? {} : { category: DECISION_CATEGORY_LABELS[decision.category] }),
    decidedOn: decision.decidedOn,
    decidedBy: decision.decidedBy,
    rationale: decision.rationale,
    ...(decision.gateId === null ? {} : { gateId: decision.gateId }),
    workItem: decision.workItem === null ? null : refView(decision.workItem),
    ...(decision.isCorrected ? { note: "Superseded by a later correction" } : {}),
    ...(decision.correctionReason === null ? {} : { correctsAnEarlierRecordBecause: decision.correctionReason }),
  };
}

export function evidenceView(evidence: { id: string; kind: EvidenceKind; title: string; uri: string | null; summary: string; recordedOn: string; isArchived: boolean; versionNo: number | null }) {
  const location = evidenceLocation(evidence.uri);
  return {
    id: evidence.id,
    title: evidence.title,
    kind: EVIDENCE_LABELS[evidence.kind],
    summary: evidence.summary,
    location: location === null ? null : location.type === "web" ? location.href : location.text,
    recordedOn: evidence.recordedOn,
    ...(evidence.versionNo === null ? {} : { recordedAgainstObjectiveVersion: evidence.versionNo }),
    ...(evidence.isArchived ? { isArchived: true } : {}),
  };
}

/** One side of a dependency. A milestone carries the work it's part of, which is often not the work being asked about. */
export function endView(snapshot: PortfolioSnapshot, end: DependencyEnd, archivedName: string | null = null) {
  const milestone = end.kind === "milestone" ? snapshot.milestones.find((row) => row.id === end.id) : undefined;
  const item = snapshot.workItems.find((row) => row.id === (milestone?.workItemId ?? end.id));
  if (end.kind === "milestone") return { type: "milestone", id: end.id, name: milestone?.name ?? archivedName ?? "Archived milestone", ...(item === undefined ? {} : { belongsTo: refView(item) }) };
  return { type: item?.kind ?? "objective or project", id: end.id, name: item?.name ?? archivedName ?? "Archived work" };
}

/** An item's own dependencies, each with its state as the timeline draws it. */
export function dependencyViews({ snapshot, today }: Session, dependencies: readonly DependencyRow[]) {
  const states = new Map(describeLinks(snapshot, analyseDependencies(snapshot, today)).map((link) => [link.id, LINK_STATE_LABELS[link.state]]));
  const end = (row: DependencyRow["blocker"]) => endView(snapshot, row, row.name);
  // The app doesn't track what an archived item waits on, and would call it met.
  const isTracked = ({ kind, id }: DependencyRow["blocked"]) => (kind === "milestone" ? snapshot.milestones : snapshot.workItems).some((row) => row.id === id);
  return dependencies.map((dependency) => ({
    id: dependency.id,
    waiting: end(dependency.blocked),
    waitsFor: end(dependency.blocker),
    until: `It must ${DEPENDENCY_TYPE_VERBS[dependency.type as DependencyType]} first`,
    state: isTracked(dependency.blocked) ? states.get(dependency.id) : "Not tracked, because the item that waits is archived",
    note: dependency.note,
  }));
}

const REBASELINED = { date: "Date", start: "Start date", end: "End date" };

export function rebaselineView(row: RebaselineRow) {
  return { field: REBASELINED[row.field as keyof typeof REBASELINED], from: row.oldDate, to: row.newDate, reason: row.reason, on: localTime(row.createdAt) };
}

export function changedBy(entry: { id: string }): "AI" | "person" {
  return entry.id.startsWith(AI_ID_PREFIX) ? "AI" : "person";
}

export function historyView(entry: Pick<ChangeEntry, "id" | "occurredAt" | "summary">) {
  return { at: localTime(entry.occurredAt), by: changedBy(entry), summary: entry.summary };
}

export function allocationView({ capacity }: Reader, row: AllocationRow) {
  return { person: { id: row.personId, name: row.personName }, workItem: refView({ id: row.workItemId, name: row.workItemName, kind: row.workItemKind }), share: capacity(row.mfte), from: row.startDate, to: row.endDate };
}

/** The flags raised on one record, in the app's words. */
export function flagsOn(attention: AttentionGroups, keys: readonly string[]): string[] {
  return (Object.values(attention) as (readonly AttentionItem[])[]).flat().filter((item) => keys.includes(item.key)).flatMap((item) => item.reasons);
}
