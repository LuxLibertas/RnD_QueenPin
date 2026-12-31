import { and, eq, inArray } from "drizzle-orm";
import { formatCalendarDate as day } from "@/domain/calendar-date";
import type { GateOutcome } from "@/domain/vocabulary";
import {
  gate,
  gateCondition,
  gateCriterion,
  gateDecision,
  hypothesisGate,
  milestone,
  milestoneGate,
  rebaseline,
  workItem,
} from "@/server/db/schema";
import { OUTCOME_LABELS } from "@/ui/labels";
import { DomainError, inTransaction, logChange, type ServiceContext } from "./context";
import { currentObjectiveVersion } from "./work-items";

function getGate(ctx: ServiceContext, id: string) {
  const row = ctx.db.select().from(gate).where(eq(gate.id, id)).get();
  if (!row) throw new DomainError(`Gate ${id} not found`);
  return row;
}

export interface CreateGateInput {
  workItemId: string;
  name: string;
  decisionOwnerId?: string | null;
  baselineDate?: string | null;
  forecastDate?: string | null;
  scientificQuestion?: string;
  originalHypothesis?: string;
  evidenceRequired?: string;
  keyUncertainties?: string;
  ownerRecommendation?: string;
  criteria?: string[];
  milestoneIds?: string[];
  hypothesisIds?: string[];
}

export function createGate(ctx: ServiceContext, input: CreateGateInput): string {
  return inTransaction(ctx, (tx) => {
    const parent = tx.db.select({ kind: workItem.kind }).from(workItem).where(eq(workItem.id, input.workItemId)).get();
    if (!parent) throw new DomainError(`Work item ${input.workItemId} not found`);
    const version = parent.kind === "objective" ? currentObjectiveVersion(tx, input.workItemId) : undefined;

    const id = tx.newId();
    tx.db
      .insert(gate)
      .values({
        id,
        workItemId: input.workItemId,
        objectiveVersionId: version?.id ?? null,
        name: input.name,
        decisionOwnerId: input.decisionOwnerId ?? null,
        baselineDate: input.baselineDate ?? null,
        forecastDate: input.forecastDate ?? input.baselineDate ?? null,
        scientificQuestion: input.scientificQuestion ?? "",
        originalHypothesis: input.originalHypothesis ?? "",
        evidenceRequired: input.evidenceRequired ?? "",
        keyUncertainties: input.keyUncertainties ?? "",
        ownerRecommendation: input.ownerRecommendation ?? "",
        createdAt: tx.now(),
      })
      .run();
    for (const description of input.criteria ?? []) {
      tx.db.insert(gateCriterion).values({ id: tx.newId(), gateId: id, description, createdAt: tx.now() }).run();
    }
    for (const milestoneId of input.milestoneIds ?? []) {
      tx.db.insert(milestoneGate).values({ milestoneId, gateId: id }).run();
    }
    for (const hypothesisId of input.hypothesisIds ?? []) {
      tx.db.insert(hypothesisGate).values({ hypothesisId, gateId: id }).run();
    }
    logChange(tx, {
      entityType: "gate",
      entityId: id,
      workItemId: input.workItemId,
      action: "created",
      summary: `Added gate "${input.name}"`,
    });
    return id;
  });
}

/** Locks acceptance criteria. Already-locked is a no-op, because evidence linking calls this too. */
export function lockGateCriteria(ctx: ServiceContext, gateId: string, why: string): void {
  inTransaction(ctx, (tx) => {
    const row = getGate(tx, gateId);
    if (row.criteriaLockedAt !== null) return;
    tx.db.update(gate).set({ criteriaLockedAt: tx.now() }).where(eq(gate.id, gateId)).run();
    logChange(tx, {
      entityType: "gate",
      entityId: gateId,
      workItemId: row.workItemId,
      action: "criteria_locked",
      summary: `Acceptance criteria locked for "${row.name}": ${why}`,
    });
  });
}

/** After the lock, a change is allowed but must give a reason, and it's permanently marked post-hoc. */
export function addGateCriterion(
  ctx: ServiceContext,
  input: { gateId: string; description: string; supersedesId?: string; isWithdrawn?: boolean; postHocReason?: string },
): string {
  return inTransaction(ctx, (tx) => {
    const row = getGate(tx, input.gateId);
    const isPostHoc = row.criteriaLockedAt !== null;
    if (isPostHoc && !input.postHocReason?.trim()) {
      throw new DomainError("Criteria are locked: changing them needs a reason, and the change will be marked post-hoc");
    }
    const id = tx.newId();
    tx.db
      .insert(gateCriterion)
      .values({
        id,
        gateId: input.gateId,
        description: input.description,
        supersedesId: input.supersedesId ?? null,
        isWithdrawn: input.isWithdrawn ? 1 : 0,
        isPostHoc: isPostHoc ? 1 : 0,
        postHocReason: isPostHoc ? input.postHocReason : null,
        createdAt: tx.now(),
      })
      .run();
    logChange(tx, {
      entityType: "gate",
      entityId: input.gateId,
      workItemId: row.workItemId,
      action: isPostHoc ? "criterion_changed_post_hoc" : "criterion_added",
      summary: isPostHoc
        ? `Post-hoc criterion change on "${row.name}": ${input.postHocReason}`
        : `Added an acceptance criterion to "${row.name}"`,
    });
    return id;
  });
}

export interface RecordGateDecisionInput {
  gateId: string;
  outcome: GateOutcome;
  rationale: string;
  decidedById: string | null;
  decidedOn: string;
  resourcesAuthorised?: string;
  nextReviewDate?: string | null;
  conditions?: { description: string; dueDate?: string | null }[];
  /** Corrects an earlier record. The original stays visible. */
  correction?: { supersedesId: string; reason: string };
}

export interface RecordedGateDecision {
  id: string;
  conditionIds: string[];
}

export function recordGateDecision(ctx: ServiceContext, input: RecordGateDecisionInput): RecordedGateDecision {
  return inTransaction(ctx, (tx) => {
    const row = getGate(tx, input.gateId);
    const conditions = input.conditions ?? [];
    if (conditions.length > 0 && input.outcome !== "conditional_go") {
      throw new DomainError("Only a CONDITIONAL GO can carry conditions");
    }
    if (input.outcome === "conditional_go" && conditions.length === 0) {
      throw new DomainError("A CONDITIONAL GO needs at least one condition");
    }
    const id = tx.newId();
    tx.db
      .insert(gateDecision)
      .values({
        id,
        gateId: input.gateId,
        outcome: input.outcome,
        rationale: input.rationale,
        resourcesAuthorised: input.resourcesAuthorised ?? "",
        nextReviewDate: input.nextReviewDate ?? null,
        decidedById: input.decidedById,
        decidedOn: input.decidedOn,
        supersedesId: input.correction?.supersedesId ?? null,
        correctionReason: input.correction?.reason ?? null,
        createdAt: tx.now(),
      })
      .run();
    const conditionIds = conditions.map((condition) => {
      const conditionId = tx.newId();
      tx.db
        .insert(gateCondition)
        .values({
          id: conditionId,
          decisionId: id,
          description: condition.description,
          dueDate: condition.dueDate ?? null,
          createdAt: tx.now(),
        })
        .run();
      return conditionId;
    });
    logChange(tx, {
      entityType: "gate",
      entityId: input.gateId,
      workItemId: row.workItemId,
      action: input.correction ? "decision_corrected" : "decision_recorded",
      summary: `${OUTCOME_LABELS[input.outcome]} at "${row.name}": ${input.rationale}`,
    });
    return { id, conditionIds };
  });
}

export function resolveGateCondition(
  ctx: ServiceContext,
  input: { conditionId: string; status: "met" | "waived"; resolvedOn: string; note?: string },
): void {
  inTransaction(ctx, (tx) => {
    const condition = tx.db
      .select({ description: gateCondition.description, decisionId: gateCondition.decisionId })
      .from(gateCondition)
      .where(eq(gateCondition.id, input.conditionId))
      .get();
    if (!condition) throw new DomainError(`Condition ${input.conditionId} not found`);
    const decision = tx.db
      .select({ gateId: gateDecision.gateId })
      .from(gateDecision)
      .where(eq(gateDecision.id, condition.decisionId))
      .get();
    if (!decision) throw new DomainError(`Decision ${condition.decisionId} not found`);
    const parent = getGate(tx, decision.gateId);
    tx.db
      .update(gateCondition)
      .set({ status: input.status, resolvedOn: input.resolvedOn, resolutionNote: input.note ?? "" })
      .where(eq(gateCondition.id, input.conditionId))
      .run();
    logChange(tx, {
      entityType: "gate",
      entityId: decision.gateId,
      workItemId: parent.workItemId,
      action: "condition_resolved",
      summary: `Condition ${input.status}: ${condition.description}`,
    });
  });
}

/** Restructuring moves a gate; it never removes it or its decision records. */
export function moveGate(ctx: ServiceContext, gateId: string, newWorkItemId: string, why: string): void {
  inTransaction(ctx, (tx) => {
    const row = getGate(tx, gateId);
    tx.db.update(gate).set({ workItemId: newWorkItemId }).where(eq(gate.id, gateId)).run();
    logChange(tx, {
      entityType: "gate",
      entityId: gateId,
      workItemId: newWorkItemId,
      action: "moved",
      summary: `Gate "${row.name}" moved during restructuring: ${why}`,
    });
  });
}

export interface GateEdit {
  name: string;
  decisionOwnerId: string | null;
  scientificQuestion: string;
  originalHypothesis: string;
  evidenceRequired: string;
  keyUncertainties: string;
  ownerRecommendation: string;
}

export function updateGate(ctx: ServiceContext, gateId: string, edit: GateEdit): void {
  inTransaction(ctx, (tx) => {
    const row = getGate(tx, gateId);
    tx.db.update(gate).set(edit).where(eq(gate.id, gateId)).run();
    const isRenameOnly =
      row.name !== edit.name &&
      row.decisionOwnerId === edit.decisionOwnerId &&
      row.scientificQuestion === edit.scientificQuestion &&
      row.originalHypothesis === edit.originalHypothesis &&
      row.evidenceRequired === edit.evidenceRequired &&
      row.keyUncertainties === edit.keyUncertainties &&
      row.ownerRecommendation === edit.ownerRecommendation;
    logChange(tx, {
      entityType: "gate",
      entityId: gateId,
      workItemId: row.workItemId,
      action: "edited",
      summary: `Edited "${edit.name}"`,
      isSignificant: !isRenameOnly,
    });
  });
}

/** Day-to-day slippage moves the forecast. The baseline stays put. */
export function moveGateForecast(ctx: ServiceContext, gateId: string, forecastDate: string, why: string): void {
  inTransaction(ctx, (tx) => {
    const row = getGate(tx, gateId);
    tx.db.update(gate).set({ forecastDate }).where(eq(gate.id, gateId)).run();
    logChange(tx, {
      entityType: "gate",
      entityId: gateId,
      workItemId: row.workItemId,
      action: "forecast_moved",
      summary: `Decision date for "${row.name}" moved from ${row.forecastDate ? day(row.forecastDate) : "no date"} to ${day(forecastDate)}: ${why}`,
    });
  });
}

export function commitGateBaseline(ctx: ServiceContext, gateId: string, baselineDate: string): void {
  inTransaction(ctx, (tx) => {
    const row = getGate(tx, gateId);
    if (row.baselineDate !== null) throw new DomainError("This gate is already committed; re-baseline it instead");
    tx.db
      .update(gate)
      .set({ baselineDate, forecastDate: row.forecastDate ?? baselineDate })
      .where(eq(gate.id, gateId))
      .run();
    logChange(tx, { entityType: "gate", entityId: gateId, workItemId: row.workItemId, action: "committed", summary: `Committed "${row.name}" with a decision date of ${day(baselineDate)}` });
  });
}

/** The explicit, logged action that changes a baseline. The database refuses any other route. */
export function rebaselineGate(ctx: ServiceContext, gateId: string, newDate: string, reason: string): void {
  inTransaction(ctx, (tx) => {
    const row = getGate(tx, gateId);
    if (row.baselineDate === null) throw new DomainError("This gate isn't committed yet, so it has no baseline to change");
    if (row.baselineDate === newDate) throw new DomainError("The new baseline is the same as the current one");
    if (reason.trim().length === 0) throw new DomainError("A re-baseline needs a reason");
    tx.db.insert(rebaseline).values({ id: tx.newId(), gateId, field: "date", oldDate: row.baselineDate, newDate, reason, createdAt: tx.now() }).run();
    tx.db.update(gate).set({ baselineDate: newDate }).where(eq(gate.id, gateId)).run();
    logChange(tx, {
      entityType: "gate",
      entityId: gateId,
      workItemId: row.workItemId,
      action: "rebaselined",
      summary: `Re-baselined "${row.name}" from ${day(row.baselineDate)} to ${day(newDate)}: ${reason}`,
    });
  });
}

export function setGateMilestones(ctx: ServiceContext, gateId: string, milestoneIds: readonly string[]): void {
  inTransaction(ctx, (tx) => {
    const row = getGate(tx, gateId);
    const linked = tx.db.select({ id: milestoneGate.milestoneId }).from(milestoneGate).where(eq(milestoneGate.gateId, gateId)).all().map((link) => link.id);
    const added = milestoneIds.filter((id) => !linked.includes(id));
    const removed = linked.filter((id) => !milestoneIds.includes(id));
    if (added.length === 0 && removed.length === 0) return;

    if (removed.length > 0) tx.db.delete(milestoneGate).where(and(eq(milestoneGate.gateId, gateId), inArray(milestoneGate.milestoneId, removed))).run();
    for (const milestoneId of added) tx.db.insert(milestoneGate).values({ milestoneId, gateId }).run();
    const names = (ids: readonly string[]) => ids.map((id) => `"${tx.db.select({ name: milestone.name }).from(milestone).where(eq(milestone.id, id)).get()?.name ?? "Unknown"}"`).join(", ");
    const parts = [added.length > 0 ? `linked ${names(added)}` : null, removed.length > 0 ? `unlinked ${names(removed)}` : null];
    logChange(tx, { entityType: "gate", entityId: gateId, workItemId: row.workItemId, action: "milestones_linked", summary: `Milestones on "${row.name}": ${parts.filter((part) => part !== null).join("; ")}` });
  });
}

/** Archiving hides a gate from active views. It and its decisions stay reachable. */
export function archiveGate(ctx: ServiceContext, gateId: string, why: string): void {
  inTransaction(ctx, (tx) => {
    const row = getGate(tx, gateId);
    tx.db.update(gate).set({ archivedAt: tx.now() }).where(eq(gate.id, gateId)).run();
    logChange(tx, { entityType: "gate", entityId: gateId, workItemId: row.workItemId, action: "archived", summary: `Archived "${row.name}": ${why}` });
  });
}

export function unarchiveGate(ctx: ServiceContext, gateId: string): void {
  inTransaction(ctx, (tx) => {
    const row = getGate(tx, gateId);
    tx.db.update(gate).set({ archivedAt: null }).where(eq(gate.id, gateId)).run();
    logChange(tx, { entityType: "gate", entityId: gateId, workItemId: row.workItemId, action: "unarchived", summary: `Brought "${row.name}" back from the archive` });
  });
}
