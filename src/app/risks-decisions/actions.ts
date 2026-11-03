"use server";

import { z } from "zod";
import { DECISION_CATEGORIES, EVIDENCE_KINDS, RISK_STATUSES } from "@/domain/vocabulary";
import { fields, runAction } from "@/server/action-helpers";
import { DomainError } from "@/server/services/context";
import { addEvidence, archiveEvidence, archiveRisk, closeRisk, createRisk, linkEvidence, recordDecision, unarchiveEvidence, unarchiveRisk, updateEvidence, updateRisk, type EvidenceTarget } from "@/server/services/register";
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

const EVIDENCE_TARGET = /^(workItemId|milestoneId|gateId|hypothesisId):(.+)$/;

function parseEvidenceTarget(value: string): EvidenceTarget {
  const match = EVIDENCE_TARGET.exec(value);
  if (!match) throw new DomainError("Choose what this evidence supports.");
  return { [match[1] as string]: match[2] } as EvidenceTarget;
}

const evidenceFields = {
  kind: z.enum(EVIDENCE_KINDS),
  title: fields.requiredText("A title"),
  uri: fields.optionalText,
  summary: fields.text,
  recordedOn: fields.date("The date"),
};

export async function addRepositoryEvidenceAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ ...evidenceFields, target: fields.requiredText("What it supports") }), formData, (input, { ctx }) => {
    const { target, ...values } = input;
    addEvidence(ctx, { ...values, targets: [parseEvidenceTarget(target)] });
    return { message: "Evidence added." };
  });
}

export async function updateEvidenceAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ ...evidenceFields, id: z.string() }), formData, (input, { ctx }) => {
    const { id, ...values } = input;
    updateEvidence(ctx, id, values);
    return { message: "Evidence saved." };
  });
}

export async function linkEvidenceAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), target: fields.requiredText("What it supports") }), formData, (input, { ctx }) => {
    linkEvidence(ctx, input.id, parseEvidenceTarget(input.target));
    return { message: "Evidence linked." };
  });
}

export async function archiveEvidenceAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), reason: fields.requiredText("A reason") }), formData, (input, { ctx }) => {
    archiveEvidence(ctx, input.id, input.reason);
    return { message: "Evidence archived." };
  });
}

export async function unarchiveEvidenceAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string() }), formData, (input, { ctx }) => {
    unarchiveEvidence(ctx, input.id);
    return { message: "Brought back." };
  });
}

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
