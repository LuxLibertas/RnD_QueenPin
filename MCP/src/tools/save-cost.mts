import { z } from "zod";
import { setCostRateAction } from "@/app/people/actions";
import { createCostLineAction, updateCostLineAction } from "@/app/timeline/finance-actions";
import { formatMonth } from "@/domain/calendar-date";
import { formatMoney } from "@/domain/finance";
import { COST_CATEGORIES, COST_PROFILES, COST_TIMINGS, type CostCategory, type CostProfile, type CostTiming } from "@/domain/vocabulary";
import { getFinanceModel, listCostRates, type FinanceModel } from "@/server/queries/finance";
import { getSettings } from "@/server/queries/settings";
import { ChangeRefused, type Change } from "../changes.mts";
import { edit, findRecord, recordToChange, refuseArchived, stateOf, toForm } from "../records.mts";
import { costsRevisionOf, revisionOf } from "../revision.mts";
import { changeTool, checkFields, REVISION, savedEdit, savedView, saveNow, type ChangeContext, type FieldsByAction } from "./change-tool.mts";
import { ALLOW_DUPLICATE, createOnce, notGiven } from "./creating.mts";
import { ToolInputError } from "./shared.mts";

const input = z.strictObject({
  what: z.enum(["new_cost_line", "cost_line", "monthly_cost"]).describe("new_cost_line: planned spend on anything but people. cost_line: change one. monthly_cost: what a person costs"),
  id: z.string().optional().describe("new_cost_line: the objective or project. cost_line: the line. monthly_cost: the person"),
  revision: REVISION.optional().describe("cost_line, monthly_cost: from get_finance"),
  name: z.string().optional().describe("Cost line: what it's for"),
  category: z.enum(COST_CATEGORIES).optional(),
  pattern: z.enum(COST_PROFILES).optional().describe("Cost line. monthly: the same amount every month. spread, ramp_up, ramp_down, ramp_up_down: a total, shared out. custom: month by month, in monthAmounts"),
  timing: z.enum(COST_TIMINGS).optional().describe("Cost line. follows_work: across the work's own dates, and moves with them. set_months: from fromMonth to toMonth"),
  amount: z.int().min(0).optional().describe("Whole units of the workspace's currency. Cost line: a month's amount if monthly, otherwise the total. monthly_cost: a full-time month, fully loaded"),
  fromMonth: z.string().optional().describe("YYYY-MM. Cost line: the first month. monthly_cost: the month it applies from"),
  toMonth: z.string().optional().describe("Cost line: the last month, as YYYY-MM"),
  monthAmounts: z.array(z.strictObject({ month: z.string().describe("YYYY-MM"), amount: z.int().min(0) })).default([]).describe("custom: only the months that change. 0 empties one"),
  note: z.string().optional().describe("Cost line"),
  allowDuplicate: ALLOW_DUPLICATE,
});
type Request = z.output<typeof input>;

const LINE = ["name", "category", "pattern", "timing", "amount", "fromMonth", "toMonth", "monthAmounts", "note"] as const;
const FIELDS: FieldsByAction<Request["what"], keyof Request> = {
  new_cost_line: { needs: ["id", "name"], allows: [...LINE, "allowDuplicate"] },
  cost_line: { needs: ["id", "revision"], allows: [...LINE] },
  monthly_cost: { needs: ["id", "revision", "amount", "fromMonth"], allows: [] },
};

interface Line {
  name: string;
  category: CostCategory;
  profile: CostProfile;
  timing: CostTiming;
  amount: number | null;
  fromMonth: string | null;
  toMonth: string | null;
  monthAmounts: readonly { month: string; amount: number }[];
  note: string;
}

/** What the app's form starts with. The tests check that it still does. */
export const NEW_LINE: Line = { name: "", category: "materials", profile: "monthly", timing: "follows_work", amount: null, fromMonth: null, toMonth: null, monthAmounts: [], note: "" };

const isMonth = (value: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);

/** The line as the form would send it: only the fields that its pattern and timing have. */
function lineForm(current: Line, given: Request) {
  const wrong = [given.fromMonth, given.toMonth, ...given.monthAmounts.map((row) => row.month)].find((month) => month !== undefined && !isMonth(month));
  if (wrong !== undefined) throw new ToolInputError(`"${wrong}" isn't a month. Give months as YYYY-MM, such as 2027-01. Nothing was saved.`);
  const profile = given.pattern ?? current.profile;
  const isCustom = profile === "custom";
  const hasMonths = given.fromMonth !== undefined || given.toMonth !== undefined;
  if (given.timing === "follows_work" && (hasMonths || isCustom)) throw new ToolInputError(`A line that follows the work's dates can't have ${isCustom ? "an amount for each month" : "months of its own"}, so nothing was saved.`);
  if (isCustom && given.amount !== undefined) throw new ToolInputError("A custom line has an amount for each month and no other, so nothing was saved. Use monthAmounts.");
  if (!isCustom && given.monthAmounts.length > 0) throw new ToolInputError('monthAmounts is only for the pattern "custom", so nothing was saved.');
  const timing = isCustom || hasMonths ? "set_months" : (given.timing ?? current.timing);
  const [fromMonth, toMonth] = [given.fromMonth ?? current.fromMonth?.slice(0, 7), given.toMonth ?? current.toMonth?.slice(0, 7)];
  if (timing === "set_months" && (fromMonth === undefined || toMonth === undefined)) throw new ToolInputError("A line on set months needs fromMonth and toMonth, so nothing was saved. If the user didn't say which months, ask.");
  if (!isCustom && given.amount === undefined && current.amount === null) throw new ToolInputError("This needs amount, so nothing was saved. If the user gave none, ask.");
  // "monthly" is an amount a month and the others are a total, so the old number would mean something else.
  if (!isCustom && given.amount === undefined && (profile === "monthly") !== (current.profile === "monthly")) throw new ToolInputError("Changing between a monthly amount and a total needs amount too, so nothing was saved.");
  const months = new Map(current.monthAmounts.map((row) => [row.month.slice(0, 7), row.amount]));
  for (const { month, amount } of given.monthAmounts) months.set(month, amount);
  const kept = [...months].filter(([, amount]) => amount > 0).sort(([a], [b]) => a.localeCompare(b));
  if (isCustom && kept.length === 0) throw new ToolInputError("A custom line needs monthAmounts, so nothing was saved.");
  const outside = isCustom ? kept.find(([month]) => month < (fromMonth ?? "") || month > (toMonth ?? "")) : undefined;
  if (outside !== undefined) throw new ToolInputError(`${outside[0]} has an amount but falls outside the line's months, so nothing was saved. Set it to 0 or widen the months.`);
  return {
    name: given.name ?? current.name,
    category: given.category ?? current.category,
    profile,
    timing,
    ...(isCustom ? { monthKey: kept.map(([month]) => `${month}-01`), monthAmount: kept.map(([, amount]) => String(amount)) } : { amount: given.amount ?? current.amount }),
    ...(timing === "set_months" ? { fromMonth, toMonth } : {}),
    note: given.note ?? current.note,
  };
}

const linesOf = (model: FinanceModel, workItemId: string) => model.facts.lines.filter((line) => line.workItemId === workItemId && !line.isArchived);

function createLine(context: ChangeContext, { id: workItemId = "", allowDuplicate, ...request }: Request) {
  const values = { workItemId, ...lineForm(NEW_LINE, { ...request, allowDuplicate }) };
  return createOnce(context, {
    entityType: "cost_line",
    noun: "a cost line on this work",
    request: null,
    allowDuplicate,
    others: ({ db }) => linesOf(getFinanceModel(db), workItemId),
    name: values.name,
    create: async (change) => {
      refuseArchived(findRecord(change, ["objective", "project"], workItemId));
      await change.run(createCostLineAction, toForm(values));
    },
    view: (change, id) => ({ id, type: "cost_line", ...stateOf(change, "cost_line", id).view, revision: revisionOf(change.sqlite, "cost_line", id) }),
    leftOut: notGiven(request, ["category", "pattern", ...(request.fromMonth === undefined && request.pattern !== "custom" ? ["timing"] : [])]),
  });
}

async function changeLine(context: ChangeContext, request: Request) {
  const { id = "", revision = "" } = request;
  const done = await saveNow(context, async (open) => {
    const before = recordToChange(open, ["cost_line"], id, revision);
    refuseArchived(before);
    const now = getFinanceModel(open.db).facts.lines.find((line) => line.id === id);
    if (now === undefined) throw new Error(`No cost line has the id ${id}`);
    const values = lineForm(now, request);
    return edit(open, before, async () => void (await open.run(updateCostLineAction, toForm({ lineId: id, ...values }))));
  });
  return savedEdit(id, done, { note: "The forecast follows at once. A budget already set keeps the figures it froze." });
}

/** A person's costs, checked against the revision that get_finance gives for them. */
export function personWithCosts(change: Change, id: string, revision: string) {
  const person = findRecord(change, ["person"], id);
  if (costsRevisionOf(change.sqlite, id) !== revision) throw new ChangeRefused(`What ${person.name} costs has changed since you read it, or this isn't its revision, so nothing was saved. Read it again with get_finance, view "rates".`);
  refuseArchived(person);
  return person;
}

async function setMonthlyCost(context: ChangeContext, { id = "", revision = "", amount = 0, fromMonth = "" }: Request) {
  const done = await saveNow(context, async (change) => {
    const person = personWithCosts(change, id, revision);
    const { currency } = getSettings(change.db);
    const now = listCostRates(change.db, id).find((rate) => rate.effectiveFrom === `${fromMonth}-01`);
    if (now?.monthlyCost === amount) throw new ChangeRefused(`${person.name} already has this cost from that month, so nothing was saved.`);
    await change.run(setCostRateAction, toForm({ id, effectiveFrom: fromMonth, monthlyCost: amount }));
    return {
      person: person.name,
      from: formatMonth(`${fromMonth}-01`),
      monthlyCost: { before: now === undefined ? "None from this month" : formatMoney(now.monthlyCost, currency), after: formatMoney(amount, currency) },
      revision: costsRevisionOf(change.sqlite, id),
    };
  });
  const isNew = done.result.monthlyCost.before === "None from this month";
  return {
    saved: true,
    id,
    ...done.result,
    applies: "To a full-time month from then on, until a later one. Part-time bookings cost their share.",
    ...savedView(done),
    toReverse: isNew ? "Remove it with preview_cost_change." : "Set the amount under \"before\" again. QueenPin's history never states what a person costs, so this answer is the only record of it.",
  };
}

export const saveCost = changeTool({
  name: "save_cost",
  title: "Plan a cost or set what someone costs",
  description:
    "Adds or changes planned spend on an objective or project, or sets what a person costs a month at full time. Send only what changes. People aren't cost lines: their cost comes from their planned time and monthly cost. The forecast follows at once, and a budget already set stays as it was. Amounts are whole units, never a guess: if the user gave none, ask.",
  input,
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  isFinance: true,
  run: (context, request) => {
    checkFields(FIELDS, request.what, { ...request, what: undefined, allowDuplicate: request.allowDuplicate || undefined });
    return { new_cost_line: createLine, cost_line: changeLine, monthly_cost: setMonthlyCost }[request.what](context, request);
  },
});
