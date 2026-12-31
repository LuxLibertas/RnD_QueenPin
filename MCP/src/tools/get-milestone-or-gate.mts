// One milestone or gate, as on its own page.
import { z } from "zod";
import { waitingReasons } from "@/domain/attention";
import { analyseDependencies, knockOnFor } from "@/domain/dependencies";
import type { ConditionStatus } from "@/domain/vocabulary";
import { getGateDetail, getMilestoneDetail, type GateDetail, type MilestoneDetail } from "@/server/queries/details";
import { HYPOTHESIS_LABELS, OUTCOME_LABELS, STATUS_LABELS } from "@/ui/labels";
import { limited, readTool, revisionFor, unknownId, type Session } from "./shared.mts";
import { dependencyViews, evidenceView, gateView, historyView, localTime, milestoneView, rebaselineView, refView } from "./views.mts";

const CONDITION_LABELS: Readonly<Record<ConditionStatus, string>> = { open: "Open", met: "Met", waived: "Waived" };

function sharedFacts(detail: MilestoneDetail | GateDetail, limit: number) {
  const raise = "Raise the limit to see more.";
  return {
    belongsTo: detail.parent === null ? null : { ...refView(detail.parent), status: STATUS_LABELS[detail.parent.status], ...(detail.parent.isArchived ? { isArchived: true } : {}) },
    ...(detail.archivedAt === null ? {} : { archivedOn: localTime(detail.archivedAt) }),
    baselineChanges: detail.rebaselines.map(rebaselineView),
    evidence: limited(detail.evidence.map(evidenceView), limit, raise),
    history: limited(detail.changes.map(historyView), limit, raise),
  };
}

function milestoneAnswer(session: Session, detail: MilestoneDetail, limit: number) {
  const { snapshot, today } = session;
  return {
    ...milestoneView(detail, today),
    ...revisionFor(session, "milestone", detail.id),
    owner: detail.ownerName,
    description: detail.description,
    feedsGates: detail.gates,
    dependencies: dependencyViews(session, detail.dependencies),
    warnings: waitingReasons(knockOnFor(analyseDependencies(snapshot, today), { kind: "milestone", id: detail.id })),
    ...sharedFacts(detail, limit),
  };
}

function gateAnswer(session: Session, detail: GateDetail, limit: number) {
  const { today } = session;
  const corrected = new Set(detail.decisions.map((decision) => decision.supersedesId));
  const replaced = new Set(detail.criteria.map((criterion) => criterion.supersedesId));
  return {
    ...gateView(detail, today),
    ...revisionFor(session, "gate", detail.id),
    decisionOwner: detail.decisionOwnerName,
    scientificQuestion: detail.scientificQuestion,
    originalHypothesis: detail.originalHypothesis,
    evidenceRequired: detail.evidenceRequired,
    keyUncertainties: detail.keyUncertainties,
    ownerRecommendation: detail.ownerRecommendation,
    objectiveVersion: detail.versionNo === null ? null : { setAgainst: detail.versionNo, current: detail.currentVersionNo },
    criteriaLockedOn: detail.criteriaLockedAt === null ? null : localTime(detail.criteriaLockedAt),
    acceptanceCriteria: detail.criteria.map((criterion) => ({
      id: criterion.id,
      text: criterion.description,
      state: criterion.isWithdrawn ? "Withdrawn" : replaced.has(criterion.id) ? "Replaced by a later criterion" : "In force",
      ...(criterion.isPostHoc ? { addedAfterLocking: true, reason: criterion.postHocReason } : {}),
    })),
    decisions: [...detail.decisions].reverse().map((decision) => ({
      id: decision.id,
      outcome: OUTCOME_LABELS[decision.outcome],
      decidedOn: decision.decidedOn,
      decidedBy: decision.decidedBy,
      rationale: decision.rationale,
      resourcesAuthorised: decision.resourcesAuthorised,
      nextReviewDate: decision.nextReviewDate,
      ...(corrected.has(decision.id) ? { note: "Superseded by a later correction" } : {}),
      ...(decision.correctionReason === null ? {} : { correctsAnEarlierRecordBecause: decision.correctionReason }),
      conditions: detail.conditions
        .filter((condition) => condition.decisionId === decision.id)
        .map((condition) => ({ id: condition.id, text: condition.description, status: CONDITION_LABELS[condition.status], dueDate: condition.dueDate, resolvedOn: condition.resolvedOn, resolutionNote: condition.resolutionNote })),
    })),
    linkedMilestones: detail.milestones,
    approachesTested: detail.hypotheses.map((row) => ({ id: row.id, statement: row.statement, status: HYPOTHESIS_LABELS[row.status], objectiveId: row.objectiveId })),
    peopleAllocatedToItsWorkToday: detail.allocationsToday,
    ...sharedFacts(detail, limit),
  };
}

export const getMilestoneOrGate = readTool({
  name: "get_milestone_or_gate",
  title: "One milestone or gate",
  description:
    "Everything about one milestone (a deliverable or event) or one decision gate. For a gate: the question it settles, acceptance criteria and whether they're locked, every decision with its rationale and conditions, corrections, and evidence. For a milestone: dates, what it waits on, the gates it feeds, and evidence.",
  input: z.strictObject({
    id: z.string().describe("From find_items or another tool"),
    limit: z.int().min(1).max(100).default(20).describe("Most evidence and history records"),
  }),
  run: (session, { id, limit }) => {
    const milestone = getMilestoneDetail(session.db, id);
    if (milestone !== null) return milestoneAnswer(session, milestone, limit);
    const gate = getGateDetail(session.db, id, session.today);
    if (gate !== null) return gateAnswer(session, gate, limit);
    throw unknownId(session.db, id, "milestone or gate");
  },
});
