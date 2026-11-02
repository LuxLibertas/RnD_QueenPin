import { eq } from "drizzle-orm";
import type { DecisionCategory, DependencyType, EvidenceKind, RiskStatus } from "@/domain/vocabulary";
import { decisionLog, dependency, evidence, evidenceLink, gate, hypothesis, milestone, risk, workItem } from "@/server/db/schema";
import { DomainError, inTransaction, logChange, type ServiceContext } from "./context";
import { lockGateCriteria } from "./gates";
import { currentObjectiveVersion } from "./work-items";

export type DependencyEnd = { workItemId: string } | { milestoneId: string };

function endColumns(end: DependencyEnd): { workItemId: string | null; milestoneId: string | null } {
  return "workItemId" in end ? { workItemId: end.workItemId, milestoneId: null } : { workItemId: null, milestoneId: end.milestoneId };
}

export function createDependency(
  ctx: ServiceContext,
  input: { type: DependencyType; blocker: DependencyEnd; blocked: DependencyEnd; note?: string },
): string {
  return inTransaction(ctx, (tx) => {
    const blocker = endColumns(input.blocker);
    const blocked = endColumns(input.blocked);
    const id = tx.newId();
    tx.db
      .insert(dependency)
      .values({
        id,
        type: input.type,
        blockerWorkItemId: blocker.workItemId,
        blockerMilestoneId: blocker.milestoneId,
        blockedWorkItemId: blocked.workItemId,
        blockedMilestoneId: blocked.milestoneId,
        note: input.note ?? "",
        createdAt: tx.now(),
      })
      .run();
    logChange(tx, {
      entityType: "dependency",
      entityId: id,
      workItemId: blocked.workItemId,
      action: "created",
      summary: `Added a dependency${input.note ? `: ${input.note}` : ""}`,
    });
    return id;
  });
}

export function createRisk(
  ctx: ServiceContext,
  input: {
    workItemId: string;
    description: string;
    probability: number;
    impact: number;
    ownerId?: string | null;
    mitigation?: string;
    status?: RiskStatus;
    reviewDate?: string | null;
  },
): string {
  return inTransaction(ctx, (tx) => {
    const id = tx.newId();
    tx.db
      .insert(risk)
      .values({
        id,
        workItemId: input.workItemId,
        description: input.description,
        probability: input.probability,
        impact: input.impact,
        ownerId: input.ownerId ?? null,
        mitigation: input.mitigation ?? "",
        status: input.status ?? "open",
        reviewDate: input.reviewDate ?? null,
        createdAt: tx.now(),
      })
      .run();
    logChange(tx, {
      entityType: "risk",
      entityId: id,
      workItemId: input.workItemId,
      action: "created",
      summary: `Raised risk: ${input.description}`,
    });
    return id;
  });
}

export function recordDecision(
  ctx: ServiceContext,
  input: {
    workItemId?: string | null;
    category: DecisionCategory;
    title: string;
    rationale: string;
    decidedById: string | null;
    decidedOn: string;
    correction?: { supersedesId: string; reason: string };
  },
): string {
  return inTransaction(ctx, (tx) => {
    const id = tx.newId();
    tx.db
      .insert(decisionLog)
      .values({
        id,
        workItemId: input.workItemId ?? null,
        category: input.category,
        title: input.title,
        rationale: input.rationale,
        decidedById: input.decidedById,
        decidedOn: input.decidedOn,
        supersedesId: input.correction?.supersedesId ?? null,
        correctionReason: input.correction?.reason ?? null,
        createdAt: tx.now(),
      })
      .run();
    logChange(tx, {
      entityType: "decision",
      entityId: id,
      workItemId: input.workItemId ?? null,
      action: input.correction ? "corrected" : "recorded",
      summary: `Decision: ${input.title}`,
    });
    return id;
  });
}

export type EvidenceTarget =
  | { workItemId: string }
  | { milestoneId: string }
  | { gateId: string }
  | { hypothesisId: string };

/** The objective a target belongs to, if any, so evidence can note which version it was gathered against. */
function objectiveOfTarget(ctx: ServiceContext, target: EvidenceTarget): string | null {
  if ("hypothesisId" in target) {
    const row = ctx.db.select({ objectiveId: hypothesis.objectiveId }).from(hypothesis).where(eq(hypothesis.id, target.hypothesisId)).get();
    if (!row) throw new DomainError(`Hypothesis ${target.hypothesisId} not found`);
    return row.objectiveId;
  }
  let workItemId: string;
  if ("workItemId" in target) {
    workItemId = target.workItemId;
  } else if ("gateId" in target) {
    const row = ctx.db.select({ workItemId: gate.workItemId }).from(gate).where(eq(gate.id, target.gateId)).get();
    if (!row) throw new DomainError(`Gate ${target.gateId} not found`);
    workItemId = row.workItemId;
  } else {
    const row = ctx.db.select({ workItemId: milestone.workItemId }).from(milestone).where(eq(milestone.id, target.milestoneId)).get();
    if (!row) throw new DomainError(`Milestone ${target.milestoneId} not found`);
    workItemId = row.workItemId;
  }
  const item = ctx.db.select({ kind: workItem.kind }).from(workItem).where(eq(workItem.id, workItemId)).get();
  if (!item) throw new DomainError(`Work item ${workItemId} not found`);
  return item.kind === "objective" ? workItemId : null;
}

/**
 * Records evidence against one or more targets. Linking to a gate counts as evidence collection
 * beginning, so it locks that gate's acceptance criteria.
 */
export function addEvidence(
  ctx: ServiceContext,
  input: {
    kind: EvidenceKind;
    title: string;
    uri?: string | null;
    summary?: string;
    recordedOn: string;
    targets: EvidenceTarget[];
  },
): string {
  if (input.targets.length === 0) throw new DomainError("Evidence must support something: link it to at least one item");
  return inTransaction(ctx, (tx) => {
    const objectiveIds = input.targets.map((target) => objectiveOfTarget(tx, target)).filter((id) => id !== null);
    const firstObjectiveId = objectiveIds[0];
    const version = firstObjectiveId === undefined ? undefined : currentObjectiveVersion(tx, firstObjectiveId);

    const id = tx.newId();
    tx.db
      .insert(evidence)
      .values({
        id,
        kind: input.kind,
        title: input.title,
        uri: input.uri ?? null,
        summary: input.summary ?? "",
        recordedOn: input.recordedOn,
        objectiveVersionId: version?.id ?? null,
        createdAt: tx.now(),
      })
      .run();

    for (const target of input.targets) {
      tx.db
        .insert(evidenceLink)
        .values({
          id: tx.newId(),
          evidenceId: id,
          workItemId: "workItemId" in target ? target.workItemId : null,
          milestoneId: "milestoneId" in target ? target.milestoneId : null,
          gateId: "gateId" in target ? target.gateId : null,
          hypothesisId: "hypothesisId" in target ? target.hypothesisId : null,
        })
        .run();
      if ("gateId" in target) lockGateCriteria(tx, target.gateId, "evidence collection began");
    }

    logChange(tx, {
      entityType: "evidence",
      entityId: id,
      workItemId: firstObjectiveId ?? null,
      action: "created",
      summary: `Added evidence: ${input.title}`,
    });
    return id;
  });
}
