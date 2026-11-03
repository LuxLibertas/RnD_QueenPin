import { eq, isNull } from "drizzle-orm";
import { formatCalendarDate as day } from "@/domain/calendar-date";
import { wouldCreateCycle, type DependencyEnd as GraphEnd, type DependencyFacts } from "@/domain/dependencies";
import { riskScore } from "@/domain/risks";
import type { DecisionCategory, DependencyType, EvidenceKind, RiskStatus } from "@/domain/vocabulary";
import { decisionLog, dependency, evidence, evidenceLink, gate, hypothesis, milestone, risk, workItem } from "@/server/db/schema";
import { DomainError, inTransaction, logChange, type ServiceContext } from "./context";
import { RISK_STATUS_LABELS } from "@/ui/labels";
import { lockGateCriteria } from "./gates";
import { currentObjectiveVersion } from "./work-items";

export type DependencyEnd = { workItemId: string } | { milestoneId: string };

function endColumns(end: DependencyEnd): { workItemId: string | null; milestoneId: string | null } {
  return "workItemId" in end ? { workItemId: end.workItemId, milestoneId: null } : { workItemId: null, milestoneId: end.milestoneId };
}

function graphEnd(workItemId: string | null, milestoneId: string | null): GraphEnd {
  return workItemId !== null ? { kind: "workItem", id: workItemId } : { kind: "milestone", id: milestoneId as string };
}

function endName(ctx: ServiceContext, workItemId: string | null, milestoneId: string | null): string {
  if (workItemId !== null) {
    const row = ctx.db.select({ name: workItem.name }).from(workItem).where(eq(workItem.id, workItemId)).get();
    if (!row) throw new DomainError(`Work item ${workItemId} not found`);
    return row.name;
  }
  const row = ctx.db.select({ name: milestone.name }).from(milestone).where(eq(milestone.id, milestoneId as string)).get();
  if (!row) throw new DomainError(`Milestone ${milestoneId} not found`);
  return row.name;
}

/** The work a change to something waiting belongs to, so its history shows there. */
function workItemOfEnd(ctx: ServiceContext, workItemId: string | null, milestoneId: string | null): string | null {
  if (workItemId !== null) return workItemId;
  return ctx.db.select({ workItemId: milestone.workItemId }).from(milestone).where(eq(milestone.id, milestoneId as string)).get()?.workItemId ?? null;
}

export function createDependency(
  ctx: ServiceContext,
  input: { type: DependencyType; blocker: DependencyEnd; blocked: DependencyEnd; note?: string },
): string {
  return inTransaction(ctx, (tx) => {
    const blocker = endColumns(input.blocker);
    const blocked = endColumns(input.blocked);
    const newBlocker = graphEnd(blocker.workItemId, blocker.milestoneId);
    const newBlocked = graphEnd(blocked.workItemId, blocked.milestoneId);
    const existing: DependencyFacts[] = tx.db
      .select()
      .from(dependency)
      .where(isNull(dependency.archivedAt))
      .all()
      .map((row) => ({
        id: row.id,
        type: row.type as DependencyType,
        note: row.note,
        blocker: graphEnd(row.blockerWorkItemId, row.blockerMilestoneId),
        blocked: graphEnd(row.blockedWorkItemId, row.blockedMilestoneId),
        blockerArchivedName: null,
      }));
    const blockerName = endName(tx, blocker.workItemId, blocker.milestoneId);
    const blockedName = endName(tx, blocked.workItemId, blocked.milestoneId);
    if (existing.some((row) => row.blocker.id === newBlocker.id && row.blocked.id === newBlocked.id && row.blocker.kind === newBlocker.kind && row.blocked.kind === newBlocked.kind)) {
      throw new DomainError(`"${blockedName}" already waits on "${blockerName}".`);
    }
    if (wouldCreateCycle(existing, newBlocker, newBlocked)) {
      throw new DomainError(`That would make a loop: "${blockerName}" already waits on "${blockedName}", directly or through something else.`);
    }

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
      workItemId: workItemOfEnd(tx, blocked.workItemId, blocked.milestoneId),
      action: "created",
      summary: `"${blockedName}" now waits for "${blockerName}" to ${input.type === "requires_start" ? "start" : "finish"}${input.note ? `: ${input.note}` : ""}`,
    });
    return id;
  });
}

/** Archived rather than deleted, so the record of what once depended on what stays. */
export function removeDependency(ctx: ServiceContext, id: string): void {
  inTransaction(ctx, (tx) => {
    const row = tx.db.select().from(dependency).where(eq(dependency.id, id)).get();
    if (!row) throw new DomainError(`Dependency ${id} not found`);
    if (row.archivedAt !== null) return;
    tx.db.update(dependency).set({ archivedAt: tx.now() }).where(eq(dependency.id, id)).run();
    logChange(tx, {
      entityType: "dependency",
      entityId: id,
      workItemId: workItemOfEnd(tx, row.blockedWorkItemId, row.blockedMilestoneId),
      action: "removed",
      summary: `"${endName(tx, row.blockedWorkItemId, row.blockedMilestoneId)}" no longer waits for "${endName(tx, row.blockerWorkItemId, row.blockerMilestoneId)}"`,
    });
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

function loadRisk(ctx: ServiceContext, id: string): typeof risk.$inferSelect {
  const row = ctx.db.select().from(risk).where(eq(risk.id, id)).get();
  if (!row) throw new DomainError(`Risk ${id} not found`);
  return row;
}

function requireActiveRisk(ctx: ServiceContext, id: string): typeof risk.$inferSelect {
  const row = loadRisk(ctx, id);
  if (row.archivedAt !== null) throw new DomainError("This risk is archived. Bring it back to change it.");
  return row;
}

/** Each real change is logged in words. Rewording alone isn't news, so it doesn't reset the work's age. */
export function updateRisk(
  ctx: ServiceContext,
  id: string,
  input: { description: string; probability: number; impact: number; ownerId: string | null; mitigation: string; status: RiskStatus; reviewDate: string | null },
): void {
  inTransaction(ctx, (tx) => {
    const before = requireActiveRisk(tx, id);
    const changes: string[] = [];
    if (before.probability !== input.probability || before.impact !== input.impact) {
      changes.push(`score ${riskScore(before)} to ${riskScore(input)} (${input.probability} × ${input.impact})`);
    }
    if (before.status !== input.status) changes.push(`status ${RISK_STATUS_LABELS[before.status as RiskStatus]} to ${RISK_STATUS_LABELS[input.status]}`);
    if (before.reviewDate !== input.reviewDate) changes.push(input.reviewDate === null ? "review date removed" : `review ${day(input.reviewDate)}`);
    if (before.ownerId !== input.ownerId) changes.push("owner changed");
    if (before.mitigation !== input.mitigation) changes.push("mitigation updated");
    const isReworded = before.description !== input.description;
    if (changes.length === 0 && !isReworded) return;

    tx.db.update(risk).set(input).where(eq(risk.id, id)).run();
    logChange(tx, {
      entityType: "risk",
      entityId: id,
      workItemId: before.workItemId,
      action: changes.length === 0 ? "reworded" : "updated",
      summary: changes.length === 0 ? `Reworded risk: ${input.description}` : `Risk "${input.description}": ${changes.join(", ")}`,
      isSignificant: changes.length > 0,
    });
  });
}

export function closeRisk(ctx: ServiceContext, id: string, reason: string): void {
  inTransaction(ctx, (tx) => {
    const before = requireActiveRisk(tx, id);
    if (before.status === "closed") throw new DomainError("This risk is already closed.");
    tx.db.update(risk).set({ status: "closed" }).where(eq(risk.id, id)).run();
    logChange(tx, { entityType: "risk", entityId: id, workItemId: before.workItemId, action: "closed", summary: `Closed risk "${before.description}": ${reason}` });
  });
}

export function archiveRisk(ctx: ServiceContext, id: string, reason: string): void {
  inTransaction(ctx, (tx) => {
    const before = requireActiveRisk(tx, id);
    tx.db.update(risk).set({ archivedAt: tx.now() }).where(eq(risk.id, id)).run();
    logChange(tx, { entityType: "risk", entityId: id, workItemId: before.workItemId, action: "archived", summary: `Archived risk "${before.description}": ${reason}` });
  });
}

export function unarchiveRisk(ctx: ServiceContext, id: string): void {
  inTransaction(ctx, (tx) => {
    const before = loadRisk(tx, id);
    if (before.archivedAt === null) return;
    tx.db.update(risk).set({ archivedAt: null }).where(eq(risk.id, id)).run();
    logChange(tx, { entityType: "risk", entityId: id, workItemId: before.workItemId, action: "unarchived", summary: `Brought back risk "${before.description}"` });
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

/** The objective or project a target belongs to: where the evidence counts as an update, and which version it was gathered against. */
function workItemOfTarget(ctx: ServiceContext, target: EvidenceTarget): { id: string; kind: string } {
  if ("hypothesisId" in target) {
    const row = ctx.db.select({ objectiveId: hypothesis.objectiveId }).from(hypothesis).where(eq(hypothesis.id, target.hypothesisId)).get();
    if (!row) throw new DomainError(`Hypothesis ${target.hypothesisId} not found`);
    return { id: row.objectiveId, kind: "objective" };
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
  return { id: workItemId, kind: item.kind };
}

function loadEvidenceRow(ctx: ServiceContext, id: string): typeof evidence.$inferSelect {
  const row = ctx.db.select().from(evidence).where(eq(evidence.id, id)).get();
  if (!row) throw new DomainError(`Evidence ${id} not found`);
  return row;
}

/** The work items a record of evidence counts towards, so a change to it shows in each one's history. */
function workItemsOfEvidence(ctx: ServiceContext, evidenceId: string): string[] {
  const links = ctx.db.select().from(evidenceLink).where(eq(evidenceLink.evidenceId, evidenceId)).all();
  const owners = links.map((link) => {
    if (link.workItemId !== null) return link.workItemId;
    if (link.gateId !== null) return workItemOfTarget(ctx, { gateId: link.gateId }).id;
    if (link.milestoneId !== null) return workItemOfTarget(ctx, { milestoneId: link.milestoneId }).id;
    return workItemOfTarget(ctx, { hypothesisId: link.hypothesisId as string }).id;
  });
  return [...new Set(owners)];
}

/** Correcting a record. It isn't new evidence, so it doesn't reset the work's age. Its links and version stay as they are. */
export function updateEvidence(ctx: ServiceContext, id: string, input: { kind: EvidenceKind; title: string; uri: string | null; summary: string; recordedOn: string }): void {
  inTransaction(ctx, (tx) => {
    const before = loadEvidenceRow(tx, id);
    if (before.archivedAt !== null) throw new DomainError("This evidence is archived. Bring it back to change it.");
    tx.db.update(evidence).set(input).where(eq(evidence.id, id)).run();
    for (const workItemId of workItemsOfEvidence(tx, id)) {
      logChange(tx, { entityType: "evidence", entityId: id, workItemId, action: "updated", summary: `Corrected evidence: ${input.title}`, isSignificant: false });
    }
  });
}

/** Keeps its links, so what a gate decision rested on stays reachable. */
export function archiveEvidence(ctx: ServiceContext, id: string, reason: string): void {
  inTransaction(ctx, (tx) => {
    const before = loadEvidenceRow(tx, id);
    if (before.archivedAt !== null) return;
    tx.db.update(evidence).set({ archivedAt: tx.now() }).where(eq(evidence.id, id)).run();
    for (const workItemId of workItemsOfEvidence(tx, id)) {
      logChange(tx, { entityType: "evidence", entityId: id, workItemId, action: "archived", summary: `Archived evidence "${before.title}": ${reason}` });
    }
  });
}

export function unarchiveEvidence(ctx: ServiceContext, id: string): void {
  inTransaction(ctx, (tx) => {
    const before = loadEvidenceRow(tx, id);
    if (before.archivedAt === null) return;
    tx.db.update(evidence).set({ archivedAt: null }).where(eq(evidence.id, id)).run();
    for (const workItemId of workItemsOfEvidence(tx, id)) {
      logChange(tx, { entityType: "evidence", entityId: id, workItemId, action: "unarchived", summary: `Brought back evidence "${before.title}"` });
    }
  });
}

/**
 * Links existing evidence to one more thing. There's deliberately no way to unlink: that could rewrite what a past
 * gate decision rested on. Linking to a gate locks its criteria, as adding evidence does.
 */
export function linkEvidence(ctx: ServiceContext, evidenceId: string, target: EvidenceTarget): void {
  inTransaction(ctx, (tx) => {
    const row = loadEvidenceRow(tx, evidenceId);
    if (row.archivedAt !== null) throw new DomainError("This evidence is archived. Bring it back to link it.");
    const owner = workItemOfTarget(tx, target);
    const links = tx.db.select().from(evidenceLink).where(eq(evidenceLink.evidenceId, evidenceId)).all();
    const isLinked = links.some((link) => ("workItemId" in target && link.workItemId === target.workItemId) || ("milestoneId" in target && link.milestoneId === target.milestoneId) || ("gateId" in target && link.gateId === target.gateId) || ("hypothesisId" in target && link.hypothesisId === target.hypothesisId));
    if (isLinked) throw new DomainError("This evidence already supports that.");

    tx.db
      .insert(evidenceLink)
      .values({
        id: tx.newId(),
        evidenceId,
        workItemId: "workItemId" in target ? target.workItemId : null,
        milestoneId: "milestoneId" in target ? target.milestoneId : null,
        gateId: "gateId" in target ? target.gateId : null,
        hypothesisId: "hypothesisId" in target ? target.hypothesisId : null,
      })
      .run();
    if ("gateId" in target) lockGateCriteria(tx, target.gateId, "evidence collection began");
    logChange(tx, { entityType: "evidence", entityId: evidenceId, workItemId: owner.id, action: "linked", summary: `Linked evidence: ${row.title}` });
  });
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
    const owners = input.targets.map((target) => workItemOfTarget(tx, target));
    const firstObjectiveId = owners.find((owner) => owner.kind === "objective")?.id;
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

    // Once per work item it supports, so each one's history shows it and each one counts as updated.
    for (const workItemId of new Set(owners.map((owner) => owner.id))) {
      logChange(tx, {
        entityType: "evidence",
        entityId: id,
        workItemId,
        action: "created",
        summary: `Added evidence: ${input.title}`,
      });
    }
    return id;
  });
}
