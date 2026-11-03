"use server";

import { z } from "zod";
import { HEALTH_RATINGS, PRIORITIES, PROJECT_STATUSES, STRATEGIC_IMPORTANCE } from "@/domain/vocabulary";
import { capacityToMfte, fields, runAction } from "@/server/action-helpers";
import { setRequirementFromToday, setRequirementPeriod } from "@/server/services/resources";
import { commitProjectBaseline, createProject, rebaselineProject, recordProgressSignal, saveProject } from "@/server/services/work-items";
import type { ActionResult } from "@/ui/action-result";

const identity = {
  name: fields.requiredText("A name"),
  ownerId: fields.optionalId,
  priority: z.enum(PRIORITIES),
  strategicImportance: z.enum(STRATEGIC_IMPORTANCE),
  status: z.enum(PROJECT_STATUSES),
  isCritical: fields.checkbox,
  description: fields.text,
  deliverables: fields.text,
};

export async function createProjectAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(
    z.object({
      ...identity,
      baselineStartDate: fields.optionalDate("The planned start"),
      baselineEndDate: fields.optionalDate("The target completion"),
      objectiveIds: fields.list,
    }),
    formData,
    (input, { ctx }) => {
      const id = createProject(ctx, input);
      return { message: "Project created.", redirectTo: `/projects/${id}` };
    },
  );
}

export async function updateProjectAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(
    z.object({
      id: z.string(),
      ...identity,
      forecastStartDate: fields.optionalDate("The forecast start"),
      forecastEndDate: fields.optionalDate("The forecast completion"),
      actualStartDate: fields.optionalDate("The actual start"),
      actualEndDate: fields.optionalDate("The actual completion"),
    }),
    formData,
    (input, { ctx }) => {
      saveProject(ctx, input.id, input);
      return { message: "Project updated." };
    },
  );
}

export async function commitProjectBaselineAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), startDate: fields.optionalDate("The planned start"), endDate: fields.optionalDate("The target completion") }), formData, (input, { ctx }) => {
    commitProjectBaseline(ctx, input.id, input);
    return { message: "Baseline committed." };
  });
}

export async function rebaselineProjectAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), field: z.enum(["start", "end"]), newDate: fields.date("The new baseline"), reason: fields.requiredText("A reason") }), formData, (input, { ctx }) => {
    rebaselineProject(ctx, input.id, input.field, input.newDate, input.reason);
    return { message: "Re-baselined." };
  });
}

export async function recordHealthAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(
    z.object({ id: z.string(), rating: z.enum(HEALTH_RATINGS), note: fields.requiredText("A one-line note"), signalOn: fields.date("The date") }),
    formData,
    (input, { ctx }) => {
      recordProgressSignal(ctx, { kind: "project", workItemId: input.id, rating: input.rating, note: input.note, signalOn: input.signalOn });
      return { message: "Health recorded." };
    },
  );
}

export async function setRequirementPeriodAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(
    z.object({
      workItemId: z.string(),
      startDate: fields.date("The start"),
      endDate: fields.optionalDate("The end"),
      value: z.coerce.number().min(0, "A requirement can't be negative."),
    }),
    formData,
    (input, { ctx, today, settings }) => {
      setRequirementPeriod(ctx, { workItemId: input.workItemId, startDate: input.startDate, endDate: input.endDate, mfte: capacityToMfte(input.value, settings), today });
      return { message: "Requirement saved." };
    },
  );
}

export async function setRequirementAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), value: z.coerce.number().min(0, "A requirement can't be negative.") }), formData, (input, { ctx, today, settings }) => {
    setRequirementFromToday(ctx, { workItemId: input.id, mfte: capacityToMfte(input.value, settings), today });
    return { message: "Requirement saved." };
  });
}
