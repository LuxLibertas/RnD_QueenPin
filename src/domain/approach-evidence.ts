import type { CalendarDate } from "./calendar-date";
import { latestDecision, type DecisionFacts } from "./gate-status";
import type { GateOutcome, HypothesisStatus } from "./vocabulary";

export interface ApproachFacts {
  id: string;
  objectiveId: string;
  statement: string;
  status: HypothesisStatus;
  /** Evidence linked directly to this hypothesis. Evidence at a gate may concern a different approach. */
  evidenceDates: readonly CalendarDate[];
  gateIds: readonly string[];
}

export interface ApproachSummary {
  id: string;
  objectiveId: string;
  statement: string;
  status: HypothesisStatus;
  evidenceCount: number;
  latestEvidenceOn: CalendarDate | null;
  latestOutcome: GateOutcome | null;
  latestOutcomeOn: CalendarDate | null;
}

/** An approach still being relied on. Refuted and abandoned ones aren't being continued. */
export function isCurrentApproach(status: HypothesisStatus): boolean {
  return status === "open" || status === "supported";
}

export function summariseApproach(approach: ApproachFacts, gates: readonly { id: string; decisions: readonly DecisionFacts[] }[]): ApproachSummary {
  const decisions = gates.filter((gate) => approach.gateIds.includes(gate.id)).flatMap((gate) => latestDecision(gate.decisions) ?? []);
  const newest = decisions.reduce<DecisionFacts | null>((latest, decision) => (latest === null || decision.decidedOn > latest.decidedOn ? decision : latest), null);
  return {
    id: approach.id,
    objectiveId: approach.objectiveId,
    statement: approach.statement,
    status: approach.status,
    evidenceCount: approach.evidenceDates.length,
    latestEvidenceOn: approach.evidenceDates.reduce<CalendarDate | null>((latest, date) => (latest === null || date > latest ? date : latest), null),
    latestOutcome: newest?.outcome ?? null,
    latestOutcomeOn: newest?.decidedOn ?? null,
  };
}

export interface ApproachCounts {
  current: number;
  withoutEvidence: number;
}

/** For the objective rows: how many approaches are live, and how many have nothing behind them yet. */
export function countApproaches(approaches: readonly ApproachFacts[], objectiveId: string): ApproachCounts {
  const current = approaches.filter((approach) => approach.objectiveId === objectiveId && isCurrentApproach(approach.status));
  return { current: current.length, withoutEvidence: current.filter((approach) => approach.evidenceDates.length === 0).length };
}

/** An objective's approaches: those still being relied on first, then the most recently evidenced. */
export function approachesFor(approaches: readonly ApproachFacts[], gates: readonly { id: string; decisions: readonly DecisionFacts[] }[], objectiveId: string): ApproachSummary[] {
  return approaches
    .filter((approach) => approach.objectiveId === objectiveId)
    .map((approach) => summariseApproach(approach, gates))
    .sort((a, b) => Number(isCurrentApproach(b.status)) - Number(isCurrentApproach(a.status)) || (b.latestEvidenceOn ?? "").localeCompare(a.latestEvidenceOn ?? "") || a.statement.localeCompare(b.statement));
}
