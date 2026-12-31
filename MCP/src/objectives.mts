// What only objectives have: aims and success criteria that are kept in versions, and the forms that carry them.
import { diffVersions, type VersionDiff } from "@/domain/version-diff";
import type { ObjectiveStatus, Priority, StrategicImportance } from "@/domain/vocabulary";
import type { Db } from "@/server/db/client";
import { getObjectiveDetail, getProjectDetail, type ObjectiveDetail } from "@/server/queries/details";
import { IMPORTANCE_LABELS, PRIORITY_LABELS, STATUS_LABELS } from "@/ui/labels";
import { ChangeRefused } from "./changes.mts";
import { unknownId } from "./tools/shared.mts";

export interface ObjectiveFields {
  name: string;
  ownerId: string | null;
  status: ObjectiveStatus;
  priority: Priority;
  importance: StrategicImportance;
  isCritical: boolean;
  targetDate: string | null;
  reviewDate: string | null;
}

export interface Criterion {
  /** Null for one that doesn't exist yet. */
  criterionId: string | null;
  metric: string;
  unit: string;
  baseline: number | null;
  target: number | null;
}

export interface Substance {
  description: string;
  rationale: string;
  targetOutcome: string;
  criteria: Criterion[];
}

export function readObjective(db: Db, id: string): ObjectiveDetail {
  const detail = getObjectiveDetail(db, id);
  if (detail !== null) return detail;
  const project = getProjectDetail(db, id);
  if (project !== null) throw new ChangeRefused(`"${project.ref.name}" is a project. Only objectives have versions, so nothing was changed. A project's details are edited with edit_work_item.`);
  throw unknownId(db, id, "objective");
}

export function fieldsOf(detail: ObjectiveDetail): ObjectiveFields {
  return {
    name: detail.ref.name,
    ownerId: detail.ownerId,
    status: detail.ref.status as ObjectiveStatus,
    priority: detail.priority,
    importance: detail.strategicImportance,
    isCritical: detail.isCritical,
    targetDate: detail.targetDate,
    reviewDate: detail.reviewDate,
  };
}

export function substanceOf(detail: ObjectiveDetail): Substance {
  const current = detail.versions.at(-1);
  if (current === undefined) throw new Error(`Objective ${detail.ref.id} has no version`);
  const { description, rationale, targetOutcome, criteria } = current;
  return { description, rationale, targetOutcome, criteria: criteria.map((row) => ({ criterionId: row.criterionId, metric: row.metric, unit: row.unit, baseline: row.baselineValue, target: row.targetValue })) };
}

/** The fields the app's own objective forms send, by the names they send them under. */
export function formOf({ id, fields, substance, reason }: { id?: string; fields?: ObjectiveFields; substance?: Substance; reason?: string | null }): FormData {
  const form = new FormData();
  const set = (name: string, value: string | null) => form.set(name, value ?? "");
  if (id !== undefined) set("id", id);
  if (fields !== undefined) {
    set("name", fields.name);
    set("ownerId", fields.ownerId);
    set("status", fields.status);
    set("priority", fields.priority);
    set("strategicImportance", fields.importance);
    if (fields.isCritical) set("isCritical", "on");
    set("targetDate", fields.targetDate);
    set("reviewDate", fields.reviewDate);
  }
  if (substance !== undefined) {
    set("description", substance.description);
    set("rationale", substance.rationale);
    set("targetOutcome", substance.targetOutcome);
    for (const row of substance.criteria) {
      // The app takes a criterion without a name for an unused row and drops it.
      if (row.metric.trim() === "") throw new ChangeRefused("Every success criterion needs a metric, so nothing was saved.");
      form.append("criterionId", row.criterionId ?? "");
      form.append("metric", row.metric);
      form.append("unit", row.unit);
      form.append("baseline", row.baseline === null ? "" : String(row.baseline));
      form.append("target", row.target === null ? "" : String(row.target));
    }
  }
  if (reason !== undefined) set("reason", reason);
  return form;
}

/** The details in the words the read tools use. */
export function detailsView(detail: ObjectiveDetail) {
  return {
    name: detail.ref.name,
    owner: detail.ownerId === null ? null : { id: detail.ownerId, name: detail.ownerName },
    status: STATUS_LABELS[detail.ref.status],
    priority: PRIORITY_LABELS[detail.priority],
    importance: IMPORTANCE_LABELS[detail.strategicImportance],
    isCritical: detail.isCritical,
    targetDate: detail.targetDate,
    reviewDate: detail.reviewDate,
  };
}

export function diffOfLatest(before: ObjectiveDetail, after: ObjectiveDetail): VersionDiff {
  const [from, to] = [before.versions.at(-1), after.versions.at(-1)];
  if (from === undefined || to === undefined) throw new Error(`Objective ${before.ref.id} has no version`);
  return diffVersions(from, to);
}

/** In full, unlike the app's rounded figures, because someone may be about to approve it. */
export function exactValue(value: number | null, unit: string): string {
  if (value === null) return "none";
  return unit === "%" ? `${value}%` : unit === "" ? String(value) : `${value} ${unit}`;
}
