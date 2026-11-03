"use server";

import { z } from "zod";
import { capacityToMfte, fields, runAction } from "@/server/action-helpers";
import { createScenario } from "@/server/services/resources";
import { addScenarioMove, discardScenario, promoteScenario, removeScenarioRow, setScenarioPeriod } from "@/server/services/scenarios";
import type { ActionResult } from "@/ui/action-result";

const period = {
  startDate: fields.date("The start"),
  endDate: fields.optionalDate("The end"),
};

export async function createScenarioAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ name: fields.requiredText("A name"), description: fields.text }), formData, (input, { ctx }) => {
    const id = createScenario(ctx, input);
    return { message: "Scenario created.", redirectTo: `/people/scenarios/${id}` };
  });
}

export async function addScenarioMoveAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(
    z.object({
      scenarioId: z.string(),
      personId: fields.requiredText("Who moves"),
      fromWorkItemId: fields.requiredText("The work they move from"),
      toWorkItemId: fields.requiredText("The work they move to"),
      ...period,
      value: z.coerce.number().positive("A move needs an amount above zero."),
    }),
    formData,
    (input, { ctx, today, settings }) => {
      const { value, ...move } = input;
      addScenarioMove(ctx, { ...move, mfte: capacityToMfte(value, settings), today });
      return { message: "Move added." };
    },
  );
}

export async function setScenarioPeriodAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(
    z.object({
      scenarioId: z.string(),
      personId: fields.requiredText("A person"),
      workItemId: fields.requiredText("The work"),
      ...period,
      value: z.coerce.number().min(0, "An amount can't be negative."),
    }),
    formData,
    (input, { ctx, today, settings }) => {
      const { value, ...rest } = input;
      setScenarioPeriod(ctx, { ...rest, mfte: capacityToMfte(value, settings), today });
      return { message: "Saved." };
    },
  );
}

export async function removeScenarioRowAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ scenarioId: z.string(), rowId: z.string() }), formData, (input, { ctx }) => {
    removeScenarioRow(ctx, input.scenarioId, input.rowId);
    return { message: "Removed." };
  });
}

export async function promoteScenarioAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ scenarioId: z.string(), rationale: fields.requiredText("A rationale"), decidedById: fields.optionalId }), formData, (input, { ctx, today }) => {
    promoteScenario(ctx, { ...input, today });
    return { message: "Scenario promoted." };
  });
}

export async function discardScenarioAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ scenarioId: z.string(), reason: fields.optionalText }), formData, (input, { ctx }) => {
    discardScenario(ctx, input);
    return { message: "Scenario discarded." };
  });
}
