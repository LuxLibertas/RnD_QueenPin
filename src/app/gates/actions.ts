"use server";

import { z } from "zod";
import { EVIDENCE_KINDS, GATE_OUTCOMES } from "@/domain/vocabulary";
import { fields, runAction } from "@/server/action-helpers";
import { DomainError } from "@/server/services/context";
import {
  addGateCriterion,
  archiveGate,
  commitGateBaseline,
  createGate,
  lockGateCriteria,
  moveGateForecast,
  rebaselineGate,
  recordGateDecision,
  resolveGateCondition,
  setGateMilestones,
  unarchiveGate,
  updateGate,
} from "@/server/services/gates";
import { addEvidence, type EvidenceTarget } from "@/server/services/register";
import { releaseAllocations } from "@/server/services/resources";
import { pluralise } from "@/ui/format";
import type { ActionResult } from "@/ui/action-result";

const content = {
  name: fields.requiredText("A name"),
  decisionOwnerId: fields.optionalId,
  scientificQuestion: fields.text,
  originalHypothesis: fields.text,
  evidenceRequired: fields.text,
  keyUncertainties: fields.text,
  ownerRecommendation: fields.text,
};

function linesOf(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

export async function createGateAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(
    z.object({ workItemId: z.string(), ...content, baselineDate: fields.optionalDate("The decision date"), criteria: fields.text, hypothesisIds: fields.list }),
    formData,
    (input, { ctx }) => {
      const id = createGate(ctx, { ...input, criteria: linesOf(input.criteria) });
      return { message: "Gate added.", redirectTo: `/gates/${id}` };
    },
  );
}

export async function updateGateAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), ...content }), formData, (input, { ctx }) => {
    updateGate(ctx, input.id, input);
    return { message: "Gate updated." };
  });
}

export async function moveGateForecastAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), forecastDate: fields.date("The decision date"), why: fields.requiredText("A reason") }), formData, (input, { ctx }) => {
    moveGateForecast(ctx, input.id, input.forecastDate, input.why);
    return { message: "Decision date moved." };
  });
}

export async function commitGateAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), baselineDate: fields.date("The decision date") }), formData, (input, { ctx }) => {
    commitGateBaseline(ctx, input.id, input.baselineDate);
    return { message: "Committed." };
  });
}

export async function rebaselineGateAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), newDate: fields.date("The new baseline"), reason: fields.requiredText("A reason") }), formData, (input, { ctx }) => {
    rebaselineGate(ctx, input.id, input.newDate, input.reason);
    return { message: "Re-baselined." };
  });
}

export async function addCriterionAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), description: fields.requiredText("A description"), postHocReason: fields.optionalText, supersedesId: fields.optionalId }), formData, (input, { ctx }) => {
    addGateCriterion(ctx, { gateId: input.id, description: input.description, postHocReason: input.postHocReason ?? undefined, supersedesId: input.supersedesId ?? undefined });
    return { message: "Criterion saved." };
  });
}

export async function lockCriteriaAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string() }), formData, (input, { ctx }) => {
    lockGateCriteria(ctx, input.id, "Locked explicitly");
    return { message: "Criteria locked." };
  });
}

const decision = {
  id: z.string(),
  outcome: z.enum(GATE_OUTCOMES),
  rationale: fields.requiredText("A rationale"),
  resourcesAuthorised: fields.text,
  nextReviewDate: fields.optionalDate("The next review"),
  decidedById: fields.optionalId,
  decidedOn: fields.date("The decision date"),
  conditions: fields.text,
};

/** Decisions are append-only. A correction is a new record that points at the old one, which stays visible. */
export async function recordDecisionAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ ...decision, supersedesId: fields.optionalId, correctionReason: fields.optionalText }), formData, (input, { ctx }) => {
    if (input.supersedesId !== null && input.correctionReason === null) {
      throw new DomainError("A correction needs a reason, because the original record stays visible.");
    }
    recordGateDecision(ctx, {
      gateId: input.id,
      outcome: input.outcome,
      rationale: input.rationale,
      resourcesAuthorised: input.resourcesAuthorised,
      nextReviewDate: input.nextReviewDate,
      decidedById: input.decidedById,
      decidedOn: input.decidedOn,
      conditions: linesOf(input.conditions).map((description) => ({ description })),
      correction: input.supersedesId !== null && input.correctionReason !== null ? { supersedesId: input.supersedesId, reason: input.correctionReason } : undefined,
    });
    return { message: "Decision recorded." };
  });
}

export async function resolveConditionAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ conditionId: z.string(), status: z.enum(["met", "waived"]), resolvedOn: fields.date("The date"), note: fields.text }), formData, (input, { ctx }) => {
    resolveGateCondition(ctx, input);
    return { message: "Condition resolved." };
  });
}

export async function setGateMilestonesAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), milestoneIds: fields.list }), formData, (input, { ctx }) => {
    setGateMilestones(ctx, input.id, input.milestoneIds);
    return { message: "Links saved." };
  });
}

export async function archiveGateAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), reason: fields.requiredText("A reason") }), formData, (input, { ctx }) => {
    archiveGate(ctx, input.id, input.reason);
    return { message: "Archived." };
  });
}

export async function unarchiveGateAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string() }), formData, (input, { ctx }) => {
    unarchiveGate(ctx, input.id);
    return { message: "Brought back." };
  });
}

export async function releaseAllocationsAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ workItemId: z.string() }), formData, (input, { ctx, today }) => {
    const released = releaseAllocations(ctx, input.workItemId, today);
    return { message: `Released ${pluralise(released, "person", "people")}.` };
  });
}

const TARGET_KINDS = ["workItemId", "milestoneId", "gateId", "hypothesisId"] as const;

export async function addEvidenceAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(
    z.object({
      targetKind: z.enum(TARGET_KINDS),
      targetId: z.string(),
      kind: z.enum(EVIDENCE_KINDS),
      title: fields.requiredText("A title"),
      uri: fields.optionalText,
      summary: fields.text,
      recordedOn: fields.date("The date"),
    }),
    formData,
    (input, { ctx }) => {
      const target = { [input.targetKind]: input.targetId } as EvidenceTarget;
      addEvidence(ctx, { kind: input.kind, title: input.title, uri: input.uri, summary: input.summary, recordedOn: input.recordedOn, targets: [target] });
      return { message: "Evidence added." };
    },
  );
}
