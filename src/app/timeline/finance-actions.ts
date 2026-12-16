"use server";

import { z } from "zod";
import { isCalendarDate } from "@/domain/calendar-date";
import { COST_CATEGORIES, COST_PROFILES, COST_TIMINGS } from "@/domain/vocabulary";
import { fields, runAction } from "@/server/action-helpers";
import { archiveCostLine, createCostLine, setBudget, unarchiveCostLine, updateCostLine, type CostLineInput } from "@/server/services/finance";
import type { ActionResult } from "@/ui/action-result";

/** A native month picker sends "2027-03". Empty means not set. */
const optionalMonth = (label: string) =>
  z
    .string()
    .optional()
    .transform((value) => (value ? `${value}-01` : null))
    .refine((value) => value === null || isCalendarDate(value), `${label} must be a real month, as YYYY-MM, for example 2027-01.`);

/** Whole currency units. Commas and spaces are allowed, as people type them. */
const optionalAmount = z
  .string()
  .optional()
  .transform((value) => (value === undefined ? "" : value.replace(/[,\s]/g, "")))
  .refine((value) => value === "" || /^\d+$/.test(value), "Amounts are whole numbers, with no pence.")
  .transform((value) => (value === "" ? null : Number(value)));

const lineFields = {
  name: fields.requiredText("A name"),
  category: z.enum(COST_CATEGORIES),
  profile: z.enum(COST_PROFILES),
  timing: z.enum(COST_TIMINGS).optional(),
  amount: optionalAmount,
  fromMonth: optionalMonth("The first month"),
  toMonth: optionalMonth("The last month"),
  monthKey: fields.list,
  monthAmount: fields.list,
  note: fields.text,
};

type LineForm = z.output<z.ZodObject<typeof lineFields>>;

function toInput(form: LineForm): CostLineInput {
  if (form.monthKey.length !== form.monthAmount.length) throw new Error("Month amounts arrived out of step with their months");
  const monthAmounts = form.monthKey.flatMap((month, index) => {
    const raw = (form.monthAmount[index] ?? "").replace(/[,\s]/g, "");
    return raw === "" ? [] : [{ month, amount: /^\d+$/.test(raw) ? Number(raw) : Number.NaN }];
  });
  // A month-by-month line always sits on set months, whatever the radio last said.
  const timing = form.profile === "custom" ? "set_months" : (form.timing ?? "follows_work");
  return { name: form.name, category: form.category, profile: form.profile, timing, amount: form.amount, fromMonth: form.fromMonth, toMonth: form.toMonth, monthAmounts, note: form.note };
}

export async function createCostLineAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ workItemId: z.string(), ...lineFields }), formData, (input, { ctx }) => {
    createCostLine(ctx, input.workItemId, toInput(input));
    return { message: "Cost line added." };
  });
}

export async function updateCostLineAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ lineId: z.string(), ...lineFields }), formData, (input, { ctx }) => {
    updateCostLine(ctx, input.lineId, toInput(input));
    return { message: "Cost line saved." };
  });
}

export async function archiveCostLineAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string(), reason: fields.requiredText("A reason") }), formData, (input, { ctx }) => {
    archiveCostLine(ctx, input.id, input.reason);
    return { message: "Archived." };
  });
}

export async function unarchiveCostLineAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ id: z.string() }), formData, (input, { ctx }) => {
    unarchiveCostLine(ctx, input.id);
    return { message: "Brought back." };
  });
}

export async function setBudgetAction(_previous: ActionResult, formData: FormData): Promise<ActionResult> {
  return runAction(z.object({ workItemId: z.string(), reason: fields.text }), formData, (input, { ctx, today }) => {
    setBudget(ctx, { workItemId: input.workItemId, today, reason: input.reason });
    return { message: "Budget set." };
  });
}
