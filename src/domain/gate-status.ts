import { daysBetween, type CalendarDate } from "./calendar-date";
import type { ConditionStatus, GateOutcome } from "./vocabulary";

export interface DecisionFacts {
  id: string;
  outcome: GateOutcome;
  decidedOn: CalendarDate;
  nextReviewDate: CalendarDate | null;
  supersedesId: string | null;
  createdAt: string;
}

export interface ConditionFacts {
  id: string;
  decisionId: string;
  description: string;
  status: ConditionStatus;
  dueDate: CalendarDate | null;
}

export interface GateDates {
  baselineDate: CalendarDate | null;
  forecastDate: CalendarDate | null;
  decisions: readonly DecisionFacts[];
}

/** A corrected record stays in history, but only its correction counts. */
export function effectiveDecisions(decisions: readonly DecisionFacts[]): DecisionFacts[] {
  const superseded = new Set(decisions.map((decision) => decision.supersedesId).filter((id) => id !== null));
  return decisions
    .filter((decision) => !superseded.has(decision.id))
    .sort((a, b) => a.decidedOn.localeCompare(b.decidedOn) || a.createdAt.localeCompare(b.createdAt));
}

export function latestDecision(decisions: readonly DecisionFacts[]): DecisionFacts | null {
  return effectiveDecisions(decisions).at(-1) ?? null;
}

export interface GateState {
  isAwaitingDecision: boolean;
  /** When a decision is due. Null once decided, or if no date is set. */
  dueDate: CalendarDate | null;
  isOverdue: boolean;
  isDeferred: boolean;
  latest: DecisionFacts | null;
}

/** A gate awaits a decision until one lands other than DEFER, and a DEFER moves the due date to its review. */
export function gateState(gate: GateDates, today: CalendarDate): GateState {
  const latest = latestDecision(gate.decisions);
  const plannedDate = gate.forecastDate ?? gate.baselineDate;
  const isDeferred = latest?.outcome === "defer";

  if (latest !== null && !isDeferred) {
    return { isAwaitingDecision: false, dueDate: null, isOverdue: false, isDeferred: false, latest };
  }
  const dueDate = isDeferred ? (latest.nextReviewDate ?? plannedDate) : plannedDate;
  return { isAwaitingDecision: true, dueDate, isOverdue: dueDate !== null && dueDate < today, isDeferred, latest };
}

/** Overdue, or due inside the look-ahead. The KPI and the filtered list both use this, so they can't disagree. */
export function needsDecisionSoon(gate: GateDates, today: CalendarDate, lookaheadDays: number): boolean {
  const state = gateState(gate, today);
  if (!state.isAwaitingDecision || state.dueDate === null) return false;
  return state.isOverdue || daysBetween(today, state.dueDate) <= lookaheadDays;
}

/**
 * Conditions still to be tracked. They belong to the gate's current decision: a correction restates them,
 * and a later decision at the same gate replaces the conditional one.
 */
export function openConditions(decisions: readonly DecisionFacts[], conditions: readonly ConditionFacts[]): ConditionFacts[] {
  const latest = latestDecision(decisions);
  if (latest === null) return [];
  return conditions.filter((condition) => condition.decisionId === latest.id && condition.status === "open");
}
