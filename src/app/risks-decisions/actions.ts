"use server";

import { z } from "zod";
import { DECISION_CATEGORIES, RISK_STATUSES } from "@/domain/vocabulary";
import { fields, runAction } from "@/server/action-helpers";
import { DomainError } from "@/server/services/context";
import { archiveRisk, closeRisk, createRisk, recordDecision, unarchiveRisk, updateRisk } from "@/server/services/register";
import type { ActionResult } from "@/ui/action-result";

const rating = (label: string) => z.coerce.number({ error: `${label} must be from 1 to 5.` }).int(`${label} must be from 1 to 5.`).min(1, `${label} must be from 1 to 5.`).max(5, `${label} must be from 1 to 5.`);

const riskFields = {
  description: fields.requiredText("A description"),
  probability: rating("Probability"),
  impact: rating("Impact"),
  ownerId: fields.optionalId,
  mitigation: fields.text,
  reviewDate: fields.optionalDate("The review date"),
};

export async function createRiskAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ ...riskFields, workItemId: fields.requiredText("The work it affects") }), formData, (input, { ctx }) => {
    createRisk(ctx, input);
    return { message: "Risk added." };
  });
}

export async function updateRiskAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ ...riskFields, id: z.string(), status: z.enum(RISK_STATUSES) }), formData, (input, { ctx }) => {
    const { id, ...values } = input;
    updateRisk(ctx, id, values);
    return { message: "Risk saved." };
  });
}

export async function closeRiskAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), reason: fields.requiredText("A reason") }), formData, (input, { ctx }) => {
    closeRisk(ctx, input.id, input.reason);
    return { message: "Risk closed." };
  });
}

export async function archiveRiskAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), reason: fields.requiredText("A reason") }), formData, (input, { ctx }) => {
    archiveRisk(ctx, input.id, input.reason);
    return { message: "Risk archived." };
  });
}

export async function unarchiveRiskAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string() }), formData, (input, { ctx }) => {
    unarchiveRisk(ctx, input.id);
    return { message: "Risk brought back." };
  });
}

/** Decisions are append-only. A correction is a new record that points at the old one, which stays visible. */
export async function recordLogDecisionAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(
    z.object({
      workItemId: fields.optionalId,
      category: z.enum(DECISION_CATEGORIES),
      title: fields.requiredText("A title"),
      rationale: fields.requiredText("A rationale"),
      decidedById: fields.optionalId,
      decidedOn: fields.date("The decision date"),
      supersedesId: fields.optionalId,
      correctionReason: fields.optionalText,
    }),
    formData,
    (input, { ctx }) => {
      const { supersedesId, correctionReason, ...decision } = input;
      if (supersedesId !== null && correctionReason === null) {
        throw new DomainError("A correction needs a reason, because the original record stays visible.");
      }
      recordDecision(ctx, { ...decision, correction: supersedesId !== null && correctionReason !== null ? { supersedesId, reason: correctionReason } : undefined });
      return { message: "Decision recorded." };
    },
  );
}
