"use server";

import { z } from "zod";
import { fields, runAction } from "@/server/action-helpers";
import {
  archiveMilestone,
  commitMilestoneBaseline,
  completeMilestone,
  createMilestone,
  moveMilestoneForecast,
  rebaselineMilestone,
  setMilestoneStatus,
  unarchiveMilestone,
  updateMilestone,
} from "@/server/services/milestones";
import type { ActionResult } from "@/ui/action-result";

export async function createMilestoneAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(
    z.object({
      workItemId: z.string(),
      name: fields.requiredText("A name"),
      description: fields.text,
      ownerId: fields.optionalId,
      baselineDate: fields.optionalDate("The baseline"),
      forecastDate: fields.optionalDate("The forecast"),
      isCritical: fields.checkbox,
    }),
    formData,
    (input, { ctx }) => {
      createMilestone(ctx, input);
      return { message: "Milestone added." };
    },
  );
}

export async function updateMilestoneAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), name: fields.requiredText("A name"), description: fields.text, ownerId: fields.optionalId, isCritical: fields.checkbox }), formData, (input, { ctx }) => {
    updateMilestone(ctx, input.id, input);
    return { message: "Milestone updated." };
  });
}

export async function moveMilestoneForecastAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), forecastDate: fields.date("The forecast"), why: fields.requiredText("A reason") }), formData, (input, { ctx }) => {
    moveMilestoneForecast(ctx, input.id, input.forecastDate, input.why);
    return { message: "Forecast moved." };
  });
}

export async function commitMilestoneAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), baselineDate: fields.date("The baseline") }), formData, (input, { ctx }) => {
    commitMilestoneBaseline(ctx, input.id, input.baselineDate);
    return { message: "Committed." };
  });
}

export async function rebaselineMilestoneAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), newDate: fields.date("The new baseline"), reason: fields.requiredText("A reason") }), formData, (input, { ctx }) => {
    rebaselineMilestone(ctx, input.id, input.newDate, input.reason);
    return { message: "Re-baselined." };
  });
}

export async function setMilestoneStatusAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), status: z.enum(["not_started", "in_progress", "blocked"]), why: fields.requiredText("A reason") }), formData, (input, { ctx }) => {
    setMilestoneStatus(ctx, input.id, input.status, input.why);
    return { message: "Status changed." };
  });
}

export async function completeMilestoneAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), actualDate: fields.date("The completion date") }), formData, (input, { ctx }) => {
    completeMilestone(ctx, input.id, input.actualDate);
    return { message: "Milestone completed." };
  });
}

export async function archiveMilestoneAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), reason: fields.requiredText("A reason") }), formData, (input, { ctx }) => {
    archiveMilestone(ctx, input.id, input.reason);
    return { message: "Archived." };
  });
}

export async function unarchiveMilestoneAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string() }), formData, (input, { ctx }) => {
    unarchiveMilestone(ctx, input.id);
    return { message: "Brought back." };
  });
}
