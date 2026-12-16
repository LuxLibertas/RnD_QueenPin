"use server";

import { z } from "zod";
import { UNAVAILABILITY_KINDS } from "@/domain/vocabulary";
import { capacityToMfte, fields, runAction } from "@/server/action-helpers";
import { recordActual } from "@/server/services/actuals";
import { removeCostRate, setCostRate } from "@/server/services/finance";
import { addUnavailability, archivePerson, createPerson, removeUnavailability, unarchivePerson, updatePerson } from "@/server/services/people";
import { setAllocationFromToday, setAllocationPeriod } from "@/server/services/resources";
import type { ActionResult } from "@/ui/action-result";

const details = {
  name: fields.requiredText("A name"),
  role: fields.text,
  capacity: z.coerce.number().min(0, "Capacity can't be negative."),
  notes: fields.text,
  skills: fields.text,
};

function skillsOf(text: string): string[] {
  return text
    .split(",")
    .map((skill) => skill.trim())
    .filter((skill) => skill.length > 0);
}

export async function createPersonAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object(details), formData, (input, { ctx, settings }) => {
    const id = createPerson(ctx, { name: input.name, role: input.role, capacityMfte: capacityToMfte(input.capacity, settings), notes: input.notes, skills: skillsOf(input.skills) });
    return { message: "Person added.", redirectTo: `/people/${id}` };
  });
}

export async function updatePersonAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), ...details }), formData, (input, { ctx, settings }) => {
    updatePerson(ctx, input.id, { name: input.name, role: input.role, capacityMfte: capacityToMfte(input.capacity, settings), notes: input.notes, skills: skillsOf(input.skills) });
    return { message: "Person updated." };
  });
}

export async function addUnavailabilityAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(
    z.object({
      id: z.string(),
      kind: z.enum(UNAVAILABILITY_KINDS),
      startDate: fields.date("The start"),
      endDate: fields.optionalDate("The end"),
      capacityLostPercent: z.coerce.number().min(1, "The share of capacity lost must be between 1 and 100.").max(100, "The share of capacity lost must be between 1 and 100."),
      note: fields.text,
    }),
    formData,
    (input, { ctx }) => {
      addUnavailability(ctx, { personId: input.id, kind: input.kind, startDate: input.startDate, endDate: input.endDate, capacityLostPermille: Math.round(input.capacityLostPercent * 10), note: input.note });
      return { message: "Saved." };
    },
  );
}

export async function removeUnavailabilityAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ unavailabilityId: z.string() }), formData, (input, { ctx }) => {
    removeUnavailability(ctx, input.unavailabilityId);
    return { message: "Removed." };
  });
}

export async function archivePersonAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), reason: fields.requiredText("A reason") }), formData, (input, { ctx }) => {
    archivePerson(ctx, input.id, input.reason);
    return { message: "Archived." };
  });
}

export async function unarchivePersonAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string() }), formData, (input, { ctx }) => {
    unarchivePerson(ctx, input.id);
    return { message: "Brought back." };
  });
}

export async function recordActualAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(
    z.object({
      personId: fields.requiredText("A person"),
      workItemId: z.string(),
      month: fields.date("The month"),
      value: z.coerce.number().min(0, "An amount can't be negative."),
      note: fields.text,
    }),
    formData,
    (input, { ctx, today, settings }) => {
      recordActual(ctx, { personId: input.personId, workItemId: input.workItemId, month: input.month, mfte: capacityToMfte(input.value, settings), note: input.note, today });
      return { message: "Saved." };
    },
  );
}

export async function setAllocationPeriodAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(
    z.object({
      personId: z.string(),
      workItemId: z.string(),
      startDate: fields.date("The start"),
      endDate: fields.optionalDate("The end"),
      value: z.coerce.number().min(0, "An allocation can't be negative."),
    }),
    formData,
    (input, { ctx, today, settings }) => {
      setAllocationPeriod(ctx, { personId: input.personId, workItemId: input.workItemId, startDate: input.startDate, endDate: input.endDate, mfte: capacityToMfte(input.value, settings), today });
      return { message: "Saved." };
    },
  );
}

export async function setAllocationAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ personId: z.string(), workItemId: z.string(), value: z.coerce.number().min(0, "An allocation can't be negative.") }), formData, (input, { ctx, today, settings }) => {
    setAllocationFromToday(ctx, { personId: input.personId, workItemId: input.workItemId, mfte: capacityToMfte(input.value, settings), today });
    return { message: "Saved." };
  });
}

export async function setCostRateAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(
    z.object({
      id: z.string(),
      effectiveFrom: z
        .string()
        .regex(/^\d{4}-\d{2}$/, "Give the first month it applies to as YYYY-MM, for example 2027-01.")
        .transform((value) => `${value}-01`),
      monthlyCost: z
        .string()
        .transform((value) => value.replace(/[,\s]/g, ""))
        .refine((value) => /^\d+$/.test(value), "The monthly cost is a whole number, with no pence.")
        .transform(Number),
    }),
    formData,
    (input, { ctx }) => {
      setCostRate(ctx, { personId: input.id, effectiveFrom: input.effectiveFrom, monthlyCost: input.monthlyCost });
      return { message: "Monthly cost saved." };
    },
  );
}

export async function removeCostRateAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ rateId: z.string() }), formData, (input, { ctx }) => {
    removeCostRate(ctx, input.rateId);
    return { message: "Removed." };
  });
}
