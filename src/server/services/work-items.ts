import { and, desc, eq } from "drizzle-orm";
import { formatCalendarDate as day } from "@/domain/calendar-date";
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
import { CONFIDENCE_LABELS, HEALTH_LABELS, IMPORTANCE_LABELS, PRIORITY_LABELS, STATUS_LABELS } from "@/ui/labels";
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

const BASELINE_COLUMNS = { start: "baselineStartDate", end: "baselineEndDate" } as const;

/** The explicit, logged action that changes a project's baseline. The database refuses any other route. */
export function rebaselineProject(ctx: ServiceContext, projectId: string, field: "start" | "end", newDate: string, reason: string): void {
  inTransaction(ctx, (tx) => {
    const current = tx.db.select().from(project).where(eq(project.workItemId, projectId)).get();
    if (!current) throw new DomainError(`Project ${projectId} not found`);
    const column = BASELINE_COLUMNS[field];
    const oldDate = current[column];
    if (oldDate === null) throw new DomainError("This project has no baseline to change yet");
    if (oldDate === newDate) throw new DomainError("The new baseline is the same as the current one");
    if (reason.trim().length === 0) throw new DomainError("A re-baseline needs a reason");
    tx.db.insert(rebaseline).values({ id: tx.newId(), projectId, field, oldDate, newDate, reason, createdAt: tx.now() }).run();
    tx.db.update(project).set({ [column]: newDate }).where(eq(project.workItemId, projectId)).run();
    logChange(tx, {
      entityType: "project",
      entityId: projectId,
      workItemId: projectId,
      action: "rebaselined",
      summary: `Re-baselined the ${field === "start" ? "start" : "target completion"} from ${day(oldDate)} to ${day(newDate)}: ${reason}`,
    });
  });
}

/** Sets a baseline that isn't set yet. Once set, only `rebaselineProject` can change it, so a different date is refused rather than dropped. */
export function commitProjectBaseline(ctx: ServiceContext, projectId: string, dates: { startDate: string | null; endDate: string | null }): void {
  inTransaction(ctx, (tx) => {
    const current = tx.db.select().from(project).where(eq(project.workItemId, projectId)).get();
    if (!current) throw new DomainError(`Project ${projectId} not found`);
    const refuseChange = (label: string, saved: string | null, wanted: string | null) => {
      if (saved !== null && wanted !== null && saved !== wanted) throw new DomainError(`The ${label} is already set, to ${day(saved)}. Use Re-baseline to change it.`);
    };
    refuseChange("planned start", current.baselineStartDate, dates.startDate);
    refuseChange("target completion", current.baselineEndDate, dates.endDate);
    const setsStart = current.baselineStartDate === null && dates.startDate !== null;
    const setsEnd = current.baselineEndDate === null && dates.endDate !== null;
    if (!setsStart && !setsEnd) throw new DomainError("There's no new date to commit.");
    tx.db
      .update(project)
      .set({
        baselineStartDate: current.baselineStartDate ?? dates.startDate,
        baselineEndDate: current.baselineEndDate ?? dates.endDate,
        forecastStartDate: current.forecastStartDate ?? current.baselineStartDate ?? dates.startDate,
        forecastEndDate: current.forecastEndDate ?? current.baselineEndDate ?? dates.endDate,
      })
      .where(eq(project.workItemId, projectId))
      .run();
    logChange(tx, { entityType: "project", entityId: projectId, workItemId: projectId, action: "committed", summary: "Committed the project's baseline dates" });
  });
}

export interface ProjectEdit {
  description: string;
  deliverables: string;
  forecastStartDate: string | null;
  forecastEndDate: string | null;
  actualStartDate: string | null;
  actualEndDate: string | null;
}

/** Baseline dates are deliberately not here. Slippage moves the forecast, and the baseline stays put. */
export function updateProject(ctx: ServiceContext, projectId: string, edit: ProjectEdit): void {
  inTransaction(ctx, (tx) => {
    const current = tx.db.select().from(project).where(eq(project.workItemId, projectId)).get();
    if (!current) throw new DomainError(`Project ${projectId} not found`);
    tx.db.update(project).set(edit).where(eq(project.workItemId, projectId)).run();
    const scopeChanged = current.description !== edit.description || current.deliverables !== edit.deliverables;
    const datesChanged =
      current.forecastStartDate !== edit.forecastStartDate ||
      current.forecastEndDate !== edit.forecastEndDate ||
      current.actualStartDate !== edit.actualStartDate ||
      current.actualEndDate !== edit.actualEndDate;
    if (scopeChanged) logChange(tx, { entityType: "project", entityId: projectId, workItemId: projectId, action: "scope_changed", summary: "Scope or deliverables changed" });
    if (datesChanged) {
      logChange(tx, {
        entityType: "project",
        entityId: projectId,
        workItemId: projectId,
        action: "forecast_moved",
        summary: `Dates changed: forecast ${edit.forecastStartDate ? day(edit.forecastStartDate) : "not set"} to ${edit.forecastEndDate ? day(edit.forecastEndDate) : "not set"}${edit.actualEndDate ? `, finished ${day(edit.actualEndDate)}` : ""}`,
      });
    }
  });
}

export function updateObjectiveDates(ctx: ServiceContext, objectiveId: string, dates: { targetDate: string | null; reviewDate: string | null }): void {
  inTransaction(ctx, (tx) => {
    const current = tx.db.select().from(objective).where(eq(objective.workItemId, objectiveId)).get();
    if (!current) throw new DomainError(`Objective ${objectiveId} not found`);
    if (current.targetDate === dates.targetDate && current.reviewDate === dates.reviewDate) return;
    tx.db.update(objective).set(dates).where(eq(objective.workItemId, objectiveId)).run();
    logChange(tx, {
      entityType: "objective",
      entityId: objectiveId,
      workItemId: objectiveId,
      action: "dates_changed",
      summary: `Target date ${dates.targetDate ? day(dates.targetDate) : "not set"}, review date ${dates.reviewDate ? day(dates.reviewDate) : "not set"}`,
    });
  });
}

export interface WorkItemEdit {
  name: string;
  ownerId: string | null;
  priority: Priority;
  strategicImportance: StrategicImportance;
  status: ObjectiveStatus | ProjectStatus;
  isCritical: boolean;
}

/** A rename alone isn't a meaningful update, so it doesn't reset the item's "last updated" age. */
export function updateWorkItem(ctx: ServiceContext, workItemId: string, edit: WorkItemEdit): void {
  inTransaction(ctx, (tx) => {
    const current = tx.db.select().from(workItem).where(eq(workItem.id, workItemId)).get();
    if (!current) throw new DomainError(`Work item ${workItemId} not found`);
    tx.db
      .update(workItem)
      .set({ ...edit, isCritical: edit.isCritical ? 1 : 0 })
      .where(eq(workItem.id, workItemId))
      .run();

    const entityType = current.kind === "objective" ? "objective" : "project";
    const log = (action: string, summary: string, isSignificant = true) => logChange(tx, { entityType, entityId: workItemId, workItemId, action, summary, isSignificant });
    if (current.name !== edit.name) log("renamed", `Renamed from "${current.name}" to "${edit.name}"`, false);
    if (current.ownerId !== edit.ownerId) log("owner_changed", "Owner changed");
    if (current.priority !== edit.priority) log("priority_changed", `Priority changed from ${PRIORITY_LABELS[current.priority as Priority]} to ${PRIORITY_LABELS[edit.priority]}`);
    if (current.strategicImportance !== edit.strategicImportance) log("importance_changed", `Strategic importance changed from ${IMPORTANCE_LABELS[current.strategicImportance as StrategicImportance]} to ${IMPORTANCE_LABELS[edit.strategicImportance]}`);
    if (current.status !== edit.status) log("status_changed", `Status changed from ${STATUS_LABELS[current.status as ObjectiveStatus | ProjectStatus]} to ${STATUS_LABELS[edit.status]}`);
    if ((current.isCritical === 1) !== edit.isCritical) log("criticality_changed", edit.isCritical ? "Marked as critical" : "No longer marked as critical");
  });
}

/** The project panel's save. All of it or none of it, so a refused date can't leave a half-saved edit in permanent history. */
export function saveProject(ctx: ServiceContext, projectId: string, edit: WorkItemEdit & ProjectEdit): void {
  inTransaction(ctx, (tx) => {
    updateWorkItem(tx, projectId, edit);
    updateProject(tx, projectId, edit);
  });
}

/** The objective panel's save, on the same terms. */
export function saveObjective(ctx: ServiceContext, objectiveId: string, edit: WorkItemEdit & { targetDate: string | null; reviewDate: string | null }): void {
  inTransaction(ctx, (tx) => {
    updateWorkItem(tx, objectiveId, edit);
    updateObjectiveDates(tx, objectiveId, { targetDate: edit.targetDate, reviewDate: edit.reviewDate });
  });
}

export function linkProjectToObjective(ctx: ServiceContext, projectId: string, objectiveId: string): void {
  inTransaction(ctx, (tx) => {
    tx.db.insert(projectObjective).values({ projectId, objectiveId }).onConflictDoNothing().run();
    logChange(tx, { entityType: "project", entityId: projectId, workItemId: projectId, action: "linked", summary: "Linked to an objective" });
    logChange(tx, { entityType: "objective", entityId: objectiveId, workItemId: objectiveId, action: "linked", summary: "A project was linked to this objective" });
  });
}

export function unlinkProjectFromObjective(ctx: ServiceContext, projectId: string, objectiveId: string): void {
  inTransaction(ctx, (tx) => {
    tx.db
      .delete(projectObjective)
      .where(and(eq(projectObjective.projectId, projectId), eq(projectObjective.objectiveId, objectiveId)))
      .run();
    logChange(tx, { entityType: "project", entityId: projectId, workItemId: projectId, action: "unlinked", summary: "Unlinked from an objective" });
    logChange(tx, { entityType: "objective", entityId: objectiveId, workItemId: objectiveId, action: "unlinked", summary: "A project was unlinked from this objective" });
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
      summary: `Forecast completion moved to ${day(forecastEndDate)}: ${why}`,
    });
  });
}

/** Moves both forecast dates, for a project that hasn't started. The baseline stays put. */
export function moveProjectForecast(ctx: ServiceContext, projectId: string, forecastStartDate: string, forecastEndDate: string, why: string): void {
  inTransaction(ctx, (tx) => {
    tx.db.update(project).set({ forecastStartDate, forecastEndDate }).where(eq(project.workItemId, projectId)).run();
    logChange(tx, {
      entityType: "project",
      entityId: projectId,
      workItemId: projectId,
      action: "forecast_moved",
      summary: `Forecast moved to run from ${day(forecastStartDate)} to ${day(forecastEndDate)}: ${why}`,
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
      summary: `Status changed from ${STATUS_LABELS[item.status as ObjectiveStatus | ProjectStatus]} to ${STATUS_LABELS[status]}: ${why}`,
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

export function unarchiveWorkItem(ctx: ServiceContext, workItemId: string): void {
  inTransaction(ctx, (tx) => {
    const item = tx.db.select({ kind: workItem.kind }).from(workItem).where(eq(workItem.id, workItemId)).get();
    if (!item) throw new DomainError(`Work item ${workItemId} not found`);
    tx.db.update(workItem).set({ archivedAt: null }).where(eq(workItem.id, workItemId)).run();
    logChange(tx, { entityType: item.kind === "objective" ? "objective" : "project", entityId: workItemId, workItemId, action: "unarchived", summary: "Brought back from the archive" });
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
      summary: input.kind === "project" ? `Health set to ${HEALTH_LABELS[input.rating]}: ${input.note}` : `${CONFIDENCE_LABELS[input.rating]}: ${input.note}`,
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
