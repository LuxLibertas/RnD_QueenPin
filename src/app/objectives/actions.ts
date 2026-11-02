"use server";

import { z } from "zod";
import { CONFIDENCE_RATINGS, HYPOTHESIS_STATUSES, OBJECTIVE_STATUSES, PRIORITIES, STRATEGIC_IMPORTANCE } from "@/domain/vocabulary";
import { fields, runAction } from "@/server/action-helpers";
import { DomainError } from "@/server/services/context";
import {
  archiveWorkItem,
  createHypothesis,
  createObjective,
  linkProjectToObjective,
  recordMeasurement,
  recordProgressSignal,
  reviseObjective,
  setHypothesisStatus,
  unarchiveWorkItem,
  unlinkProjectFromObjective,
  updateObjectiveDates,
  updateWorkItem,
  type CriterionInput,
} from "@/server/services/work-items";
import type { ActionResult } from "@/ui/action-result";

function optionalNumber(value: string | undefined, label: string): number | null {
  if (value === undefined || value.trim() === "") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new DomainError(`${label} must be a number.`);
  return parsed;
}

/** Criteria rows arrive as parallel repeated fields, in row order. A row with no metric is an unused blank. */
function criteriaFromForm(input: { criterionId: string[]; metric: string[]; unit: string[]; baseline: string[]; target: string[] }): CriterionInput[] {
  return input.metric.flatMap((metric, index) => {
    if (metric.trim() === "") return [];
    const criterionId = input.criterionId[index];
    return [
      {
        criterionId: criterionId ? criterionId : undefined,
        metric: metric.trim(),
        unit: input.unit[index]?.trim() ?? "",
        baselineValue: optionalNumber(input.baseline[index], `The baseline for "${metric.trim()}"`),
        targetValue: optionalNumber(input.target[index], `The target for "${metric.trim()}"`),
      },
    ];
  });
}

const substance = {
  description: fields.text,
  rationale: fields.text,
  targetOutcome: fields.text,
  criterionId: fields.list,
  metric: fields.list,
  unit: fields.list,
  baseline: fields.list,
  target: fields.list,
};

const details = {
  name: fields.requiredText("A name"),
  ownerId: fields.optionalId,
  priority: z.enum(PRIORITIES),
  strategicImportance: z.enum(STRATEGIC_IMPORTANCE),
  isCritical: fields.checkbox,
  targetDate: fields.optionalDate("The target date"),
  reviewDate: fields.optionalDate("The review date"),
};

export async function createObjectiveAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ ...details, ...substance, status: z.enum(OBJECTIVE_STATUSES) }), formData, (input, { ctx }) => {
    const created = createObjective(ctx, { ...input, criteria: criteriaFromForm(input) });
    return { message: "Objective created.", redirectTo: `/objectives/${created.id}` };
  });
}

export async function updateObjectiveAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), ...details, status: z.enum(OBJECTIVE_STATUSES) }), formData, (input, { ctx }) => {
    updateWorkItem(ctx, input.id, input);
    updateObjectiveDates(ctx, input.id, { targetDate: input.targetDate, reviewDate: input.reviewDate });
    return { message: "Objective updated." };
  });
}

/** Changing an objective's substance adds a version. It never overwrites the last one. */
export async function reviseObjectiveAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), ...substance, reason: fields.optionalText }), formData, (input, { ctx }) => {
    const { versionNo } = reviseObjective(ctx, input.id, { description: input.description, rationale: input.rationale, targetOutcome: input.targetOutcome, criteria: criteriaFromForm(input) }, input.reason);
    return { message: `Saved as version ${versionNo}.` };
  });
}

export async function recordConfidenceAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(
    z.object({ id: z.string(), rating: z.enum(CONFIDENCE_RATINGS), note: fields.requiredText("A one-line justification"), signalOn: fields.date("The date") }),
    formData,
    (input, { ctx }) => {
      recordProgressSignal(ctx, { kind: "objective", workItemId: input.id, rating: input.rating, note: input.note, signalOn: input.signalOn });
      return { message: "Confidence recorded." };
    },
  );
}

export async function recordMeasurementAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(
    z.object({ id: z.string(), criterionId: z.string().min(1, "Choose a criterion."), value: z.coerce.number(), measuredOn: fields.date("The date"), note: fields.text }),
    formData,
    (input, { ctx }) => {
      recordMeasurement(ctx, { objectiveId: input.id, criterionId: input.criterionId, value: input.value, measuredOn: input.measuredOn, note: input.note });
      return { message: "Value recorded." };
    },
  );
}

export async function addHypothesisAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), statement: fields.requiredText("A statement"), projectIds: fields.list }), formData, (input, { ctx }) => {
    createHypothesis(ctx, { objectiveId: input.id, statement: input.statement, projectIds: input.projectIds });
    return { message: "Hypothesis added." };
  });
}

export async function setHypothesisStatusAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ hypothesisId: z.string(), status: z.enum(HYPOTHESIS_STATUSES), reason: fields.requiredText("A reason") }), formData, (input, { ctx }) => {
    setHypothesisStatus(ctx, input.hypothesisId, input.status, input.reason);
    return { message: "Hypothesis updated." };
  });
}

export async function linkProjectAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ projectId: z.string().min(1, "Choose a project."), objectiveId: z.string().min(1, "Choose an objective.") }), formData, (input, { ctx }) => {
    linkProjectToObjective(ctx, input.projectId, input.objectiveId);
    return { message: "Linked." };
  });
}

export async function unlinkProjectAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ projectId: z.string(), objectiveId: z.string() }), formData, (input, { ctx }) => {
    unlinkProjectFromObjective(ctx, input.projectId, input.objectiveId);
    return { message: "Unlinked." };
  });
}

export async function archiveWorkItemAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), reason: fields.requiredText("A reason") }), formData, (input, { ctx }) => {
    archiveWorkItem(ctx, input.id, input.reason);
    return { message: "Archived." };
  });
}

export async function unarchiveWorkItemAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string() }), formData, (input, { ctx }) => {
    unarchiveWorkItem(ctx, input.id);
    return { message: "Brought back." };
  });
}
