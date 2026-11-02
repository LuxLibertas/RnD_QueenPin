import { desc, eq } from "drizzle-orm";
import type {
  ConfidenceRating,
  HealthRating,
  HypothesisStatus,
  ObjectiveStatus,
  Priority,
  ProjectStatus,
  StrategicImportance,
} from "@/domain/vocabulary";
import {
  criterionMeasurement,
  criterionVersion,
  hypothesis,
  hypothesisProject,
  objective,
  objectiveVersion,
  progressSignal,
  project,
  projectObjective,
  rebaseline,
  successCriterion,
  workItem,
  workItemSkill,
} from "@/server/db/schema";
import { DomainError, inTransaction, logChange, type ServiceContext } from "./context";
import { ensureSkill } from "./people";

interface WorkItemFields {
  name: string;
  ownerId: string | null;
  priority: Priority;
  strategicImportance: StrategicImportance;
  isCritical?: boolean;
  requiredSkills?: string[];
}

function insertWorkItem(
  ctx: ServiceContext,
  id: string,
  kind: "objective" | "project",
  status: ObjectiveStatus | ProjectStatus,
  fields: WorkItemFields,
): void {
  ctx.db
    .insert(workItem)
    .values({
      id,
      kind,
      name: fields.name,
      ownerId: fields.ownerId,
      priority: fields.priority,
      strategicImportance: fields.strategicImportance,
      status,
      isCritical: fields.isCritical ? 1 : 0,
      createdAt: ctx.now(),
    })
    .run();
  for (const name of fields.requiredSkills ?? []) {
    ctx.db.insert(workItemSkill).values({ workItemId: id, skillId: ensureSkill(ctx, name) }).run();
  }
}

export interface CriterionInput {
  /** Present when carrying a criterion into a new version; absent for a new criterion. */
  criterionId?: string;
  metric: string;
  unit?: string;
  baselineValue?: number | null;
  targetValue?: number | null;
}

export interface ObjectiveSubstance {
  description: string;
  rationale: string;
  targetOutcome: string;
  criteria: CriterionInput[];
}

export interface CreatedObjective {
  id: string;
  versionId: string;
  criterionIds: string[];
}

function insertObjectiveVersion(
  ctx: ServiceContext,
  objectiveId: string,
  versionNo: number,
  substance: ObjectiveSubstance,
  reason: string | null,
): { versionId: string; criterionIds: string[] } {
  const versionId = ctx.newId();
  ctx.db
    .insert(objectiveVersion)
    .values({
      id: versionId,
      objectiveId,
      versionNo,
      description: substance.description,
      rationale: substance.rationale,
      targetOutcome: substance.targetOutcome,
      reason,
      createdAt: ctx.now(),
    })
    .run();

  const criterionIds = substance.criteria.map((criterion) => {
    let criterionId = criterion.criterionId;
    if (criterionId === undefined) {
      criterionId = ctx.newId();
      ctx.db.insert(successCriterion).values({ id: criterionId, objectiveId, createdAt: ctx.now() }).run();
    }
    ctx.db
      .insert(criterionVersion)
      .values({
        objectiveVersionId: versionId,
        criterionId,
        metric: criterion.metric,
        unit: criterion.unit ?? "",
        baselineValue: criterion.baselineValue ?? null,
        targetValue: criterion.targetValue ?? null,
      })
      .run();
    return criterionId;
  });
  return { versionId, criterionIds };
}

export interface CreateObjectiveInput extends WorkItemFields, ObjectiveSubstance {
  status?: ObjectiveStatus;
  targetDate?: string | null;
  reviewDate?: string | null;
}

export function createObjective(ctx: ServiceContext, input: CreateObjectiveInput): CreatedObjective {
  return inTransaction(ctx, (tx) => {
    const id = tx.newId();
    insertWorkItem(tx, id, "objective", input.status ?? "active", input);
    tx.db
      .insert(objective)
      .values({ workItemId: id, targetDate: input.targetDate ?? null, reviewDate: input.reviewDate ?? null })
      .run();
    const created = insertObjectiveVersion(tx, id, 1, input, null);
    logChange(tx, {
      entityType: "objective",
      entityId: id,
      workItemId: id,
      action: "created",
      summary: `Created objective "${input.name}"`,
    });
    return { id, ...created };
  });
}

export function currentObjectiveVersion(ctx: ServiceContext, objectiveId: string): { id: string; versionNo: number } | undefined {
  return ctx.db
    .select({ id: objectiveVersion.id, versionNo: objectiveVersion.versionNo })
    .from(objectiveVersion)
    .where(eq(objectiveVersion.objectiveId, objectiveId))
    .orderBy(desc(objectiveVersion.versionNo))
    .limit(1)
    .get();
}

/** Editing an objective's substance adds a version. Earlier versions stay, so moved goalposts remain visible. */
export function reviseObjective(
  ctx: ServiceContext,
  objectiveId: string,
  substance: ObjectiveSubstance,
  reason: string | null,
): { versionId: string; versionNo: number; criterionIds: string[] } {
  return inTransaction(ctx, (tx) => {
    const current = currentObjectiveVersion(tx, objectiveId);
    if (!current) throw new DomainError(`Objective ${objectiveId} not found`);
    const versionNo = current.versionNo + 1;
    const created = insertObjectiveVersion(tx, objectiveId, versionNo, substance, reason);
    logChange(tx, {
      entityType: "objective",
      entityId: objectiveId,
      workItemId: objectiveId,
      action: "revised",
      summary: `Objective revised to version ${versionNo}${reason ? `: ${reason}` : ""}`,
    });
    return { versionNo, ...created };
  });
}

export function recordMeasurement(
  ctx: ServiceContext,
  input: { objectiveId: string; criterionId: string; value: number; measuredOn: string; note?: string },
): string {
  return inTransaction(ctx, (tx) => {
    const id = tx.newId();
    tx.db
      .insert(criterionMeasurement)
      .values({
        id,
        criterionId: input.criterionId,
        value: input.value,
        measuredOn: input.measuredOn,
        note: input.note ?? "",
        createdAt: tx.now(),
      })
      .run();
    logChange(tx, {
      entityType: "objective",
      entityId: input.objectiveId,
      workItemId: input.objectiveId,
      action: "measured",
      summary: `Recorded a success-criterion value of ${input.value}`,
    });
    return id;
  });
}

export interface CreateProjectInput extends WorkItemFields {
  status?: ProjectStatus;
  description?: string;
  deliverables?: string;
  baselineStartDate?: string | null;
  baselineEndDate?: string | null;
  forecastStartDate?: string | null;
  forecastEndDate?: string | null;
  actualStartDate?: string | null;
  objectiveIds?: string[];
}

export function createProject(ctx: ServiceContext, input: CreateProjectInput): string {
  return inTransaction(ctx, (tx) => {
    const id = tx.newId();
    insertWorkItem(tx, id, "project", input.status ?? "active", input);
    tx.db
      .insert(project)
      .values({
        workItemId: id,
        description: input.description ?? "",
        deliverables: input.deliverables ?? "",
        baselineStartDate: input.baselineStartDate ?? null,
        baselineEndDate: input.baselineEndDate ?? null,
        forecastStartDate: input.forecastStartDate ?? input.baselineStartDate ?? null,
        forecastEndDate: input.forecastEndDate ?? input.baselineEndDate ?? null,
        actualStartDate: input.actualStartDate ?? null,
      })
      .run();
    for (const objectiveId of input.objectiveIds ?? []) {
      tx.db.insert(projectObjective).values({ projectId: id, objectiveId }).run();
    }
    logChange(tx, {
      entityType: "project",
      entityId: id,
      workItemId: id,
      action: "created",
      summary: `Created project "${input.name}"`,
    });
    return id;
  });
}

export function rebaselineProjectEnd(ctx: ServiceContext, projectId: string, newDate: string, reason: string): void {
  inTransaction(ctx, (tx) => {
    const current = tx.db
      .select({ date: project.baselineEndDate })
      .from(project)
      .where(eq(project.workItemId, projectId))
      .get();
    if (!current) throw new DomainError(`Project ${projectId} not found`);
    if (current.date === null) throw new DomainError("This project has no baseline yet");
    if (current.date === newDate) throw new DomainError("The new baseline is the same as the current one");
    tx.db
      .insert(rebaseline)
      .values({
        id: tx.newId(),
        projectId,
        field: "end",
        oldDate: current.date,
        newDate,
        reason,
        createdAt: tx.now(),
      })
      .run();
    tx.db.update(project).set({ baselineEndDate: newDate }).where(eq(project.workItemId, projectId)).run();
    logChange(tx, {
      entityType: "project",
      entityId: projectId,
      workItemId: projectId,
      action: "rebaselined",
      summary: `Re-baselined target completion from ${current.date} to ${newDate}: ${reason}`,
    });
  });
}

/** Day-to-day slippage moves the forecast. The baseline stays put. */
export function moveProjectForecastEnd(ctx: ServiceContext, projectId: string, forecastEndDate: string, why: string): void {
  inTransaction(ctx, (tx) => {
    tx.db.update(project).set({ forecastEndDate }).where(eq(project.workItemId, projectId)).run();
    logChange(tx, {
      entityType: "project",
      entityId: projectId,
      workItemId: projectId,
      action: "forecast_moved",
      summary: `Forecast completion moved to ${forecastEndDate}: ${why}`,
    });
  });
}

export function setWorkItemStatus(
  ctx: ServiceContext,
  workItemId: string,
  status: ObjectiveStatus | ProjectStatus,
  why: string,
): void {
  inTransaction(ctx, (tx) => {
    const item = tx.db.select({ kind: workItem.kind, status: workItem.status }).from(workItem).where(eq(workItem.id, workItemId)).get();
    if (!item) throw new DomainError(`Work item ${workItemId} not found`);
    tx.db.update(workItem).set({ status }).where(eq(workItem.id, workItemId)).run();
    logChange(tx, {
      entityType: item.kind === "objective" ? "objective" : "project",
      entityId: workItemId,
      workItemId,
      action: "status_changed",
      summary: `Status changed from ${item.status} to ${status}: ${why}`,
    });
  });
}

export function archiveWorkItem(ctx: ServiceContext, workItemId: string, why: string): void {
  inTransaction(ctx, (tx) => {
    const item = tx.db.select({ kind: workItem.kind }).from(workItem).where(eq(workItem.id, workItemId)).get();
    if (!item) throw new DomainError(`Work item ${workItemId} not found`);
    tx.db.update(workItem).set({ archivedAt: tx.now() }).where(eq(workItem.id, workItemId)).run();
    logChange(tx, {
      entityType: item.kind === "objective" ? "objective" : "project",
      entityId: workItemId,
      workItemId,
      action: "archived",
      summary: `Archived: ${why}`,
    });
  });
}

type RecordSignalInput =
  | { kind: "project"; workItemId: string; rating: HealthRating; note: string; signalOn: string }
  | { kind: "objective"; workItemId: string; rating: ConfidenceRating; note: string; signalOn: string };

/** Owner-set health (projects) or confidence (objectives). Append-only, so the trend survives. */
export function recordProgressSignal(ctx: ServiceContext, input: RecordSignalInput): string {
  return inTransaction(ctx, (tx) => {
    const id = tx.newId();
    tx.db
      .insert(progressSignal)
      .values({
        id,
        workItemId: input.workItemId,
        workItemKind: input.kind,
        rating: input.rating,
        note: input.note,
        signalOn: input.signalOn,
        createdAt: tx.now(),
      })
      .run();
    logChange(tx, {
      entityType: input.kind,
      entityId: input.workItemId,
      workItemId: input.workItemId,
      action: "signal_recorded",
      summary: `${input.kind === "project" ? "Health" : "Confidence"} set to ${input.rating}: ${input.note}`,
    });
    return id;
  });
}

export function createHypothesis(
  ctx: ServiceContext,
  input: { objectiveId: string; statement: string; status?: HypothesisStatus; statusReason?: string; projectIds?: string[] },
): string {
  return inTransaction(ctx, (tx) => {
    const id = tx.newId();
    tx.db
      .insert(hypothesis)
      .values({
        id,
        objectiveId: input.objectiveId,
        statement: input.statement,
        status: input.status ?? "open",
        statusReason: input.statusReason ?? "",
        createdAt: tx.now(),
      })
      .run();
    for (const projectId of input.projectIds ?? []) {
      tx.db.insert(hypothesisProject).values({ hypothesisId: id, projectId }).run();
    }
    logChange(tx, {
      entityType: "hypothesis",
      entityId: id,
      workItemId: input.objectiveId,
      action: "created",
      summary: `Added hypothesis: ${input.statement}`,
    });
    return id;
  });
}

export function setHypothesisStatus(ctx: ServiceContext, hypothesisId: string, status: HypothesisStatus, reason: string): void {
  inTransaction(ctx, (tx) => {
    const row = tx.db.select({ objectiveId: hypothesis.objectiveId }).from(hypothesis).where(eq(hypothesis.id, hypothesisId)).get();
    if (!row) throw new DomainError(`Hypothesis ${hypothesisId} not found`);
    tx.db.update(hypothesis).set({ status, statusReason: reason }).where(eq(hypothesis.id, hypothesisId)).run();
    logChange(tx, {
      entityType: "hypothesis",
      entityId: hypothesisId,
      workItemId: row.objectiveId,
      action: "status_changed",
      summary: `Hypothesis marked ${status}: ${reason}`,
    });
  });
}
