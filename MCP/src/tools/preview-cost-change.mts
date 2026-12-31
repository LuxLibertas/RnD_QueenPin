import { z } from "zod";
import { removeCostRateAction } from "@/app/people/actions";
import { setBudgetAction } from "@/app/timeline/finance-actions";
import { formatMonth, localCalendarDate } from "@/domain/calendar-date";
import { formatMoney, freezeBudget } from "@/domain/finance";
import { CURRENCIES } from "@/domain/vocabulary";
import { getFinanceModel, itemMoney, listCostRates } from "@/server/queries/finance";
import { getSettings } from "@/server/queries/settings";
import { COST_CATEGORY_LABELS } from "@/ui/labels";
import { ChangeRefused, type Change } from "../changes.mts";
import { quoted, type Effect } from "../previews.mts";
import { findRecord, refuseArchived, toForm } from "../records.mts";
import { costsRevisionOf } from "../revision.mts";
import { forecastCaveats } from "../wording.mts";
import { changeTool, checkFields, preview, REVISION, type FieldsByAction } from "./change-tool.mts";
import { saveSettings, settingsQuestion } from "./preview-plan-or-settings.mts";
import { personWithCosts } from "./save-cost.mts";

const input = z.strictObject({
  action: z.enum(["set_budget", "remove_monthly_cost", "change_money_settings"]),
  id: z.string().optional().describe("set_budget: the objective or project. remove_monthly_cost: the person"),
  reason: z.string().optional().describe("set_budget: needed to replace a budget, as the user put it. If they gave none, ask"),
  rateId: z.string().optional().describe('remove_monthly_cost: from get_finance, view "rates"'),
  revision: REVISION.optional().describe('remove_monthly_cost: from get_finance, view "rates"'),
  currency: z.enum(CURRENCIES).optional(),
  budgetTolerancePercent: z.int().optional().describe("How far over budget a forecast may go before it's flagged"),
});
type Request = z.output<typeof input>;

const FIELDS: FieldsByAction<Request["action"], keyof Request> = {
  set_budget: { needs: ["id"], allows: ["reason"] },
  remove_monthly_cost: { needs: ["id", "rateId", "revision"], allows: [] },
  change_money_settings: { needs: [], allows: ["currency", "budgetTolerancePercent"] },
};

type Work = (change: Change, request: Request) => Promise<Effect>;

function moneyOf({ db }: Change, id: string) {
  const model = getFinanceModel(db);
  const item = model.items.find((row) => row.id === id);
  if (item === undefined) throw new Error(`No finance item has the id ${id}`);
  return { model, found: itemMoney(model, item, localCalendarDate(new Date()), getSettings(db)) };
}

const setBudget: Work = async (change, { id = "", reason = "" }) => {
  const work = findRecord(change, ["objective", "project"], id);
  refuseArchived(work);
  const { model, found } = moneyOf(change, id);
  const { finance, budget, comparison } = found;
  if (budget !== null && reason.trim() === "") throw new ChangeRefused(`"${work.name}" already has a budget, and replacing it needs a reason. Nothing was saved. Ask the user why it's changing.`);
  await change.run(setBudgetAction, toForm({ workItemId: id, reason }));
  const money = (amount: number) => formatMoney(amount, getSettings(change.db).currency);
  const months = `${formatMonth(finance.months[0] as string)} to ${formatMonth(finance.months.at(-1) as string)}`;
  const before = comparison.budgetTotal === null ? "Not set" : money(comparison.budgetTotal);
  const missing = forecastCaveats(found, model);
  const frozen = freezeBudget(finance);
  const byMonth = finance.months.map((month) => ({ month: formatMonth(month), amount: frozen.filter((row) => row.month === month).reduce((sum, row) => sum + row.amount, 0) })).filter((row) => row.amount !== 0);
  return {
    shown: {
      workItem: work.name,
      budget: { before, after: money(finance.total) },
      covers: months,
      byCategory: comparison.categories.filter((row) => row.forecast !== 0).map((row) => ({ category: COST_CATEGORY_LABELS[row.category], amount: money(row.forecast) })),
      byMonth: byMonth.map(({ month, amount }) => ({ month, amount: money(amount) })),
      ...(missing.length === 0 ? {} : { missingFromTheForecast: missing }),
      reason: reason || "None given",
      permanent: "It freezes today's forecast, month by month. A budget can't be edited or deleted, only replaced by another, with a reason.",
    },
    exactly: frozen,
    question: [
      budget === null ? `Set the budget of ${quoted(work.name)} to ${money(finance.total)}? Your AI prepared this. It can't be deleted afterwards.` : `Replace the budget of ${quoted(work.name)}? Your AI prepared this. Both stay on record.`,
      ...(budget === null ? [] : [`- ${before} becomes ${money(finance.total)}`]),
      `- It freezes today's forecast, ${months}`,
      ...missing.map((text) => `- Missing from the forecast: ${quoted(text)}`),
      `- Reason: ${reason === "" ? "none given" : quoted(reason)}`,
    ].join("\n"),
    whenSaved: { id },
  };
};

const removeMonthlyCost: Work = async (change, { id = "", rateId = "", revision = "" }) => {
  const person = personWithCosts(change, id, revision);
  const rate = listCostRates(change.db, id).find((row) => row.id === rateId);
  if (rate === undefined) throw new ChangeRefused(`${person.name} has no monthly cost with that id, so nothing was saved. Read them with get_finance, view "rates".`);
  await change.run(removeCostRateAction, toForm({ rateId }));
  const [from, amount] = [formatMonth(rate.effectiveFrom), formatMoney(rate.monthlyCost, getSettings(change.db).currency)];
  return {
    shown: { person: person.name, removed: { from, monthlyCost: amount }, permanent: "QueenPin deletes this figure and its history doesn't state it. An earlier monthly cost then carries on. With none, their time counts as nothing in forecasts." },
    question: [`Delete what ${quoted(person.name)} costs from ${from}? Your AI prepared this. The history won't show the amount.`, `- Monthly cost: ${amount}`].join("\n"),
    whenSaved: { id, revision: costsRevisionOf(change.sqlite, id) },
  };
};

const changeMoneySettings: Work = async (change, { currency, budgetTolerancePercent }) => {
  const { changed } = await saveSettings(change, { currency, budgetTolerancePercent }, true);
  const warnings = currency === undefined ? [] : ["Every amount gets the new currency's symbol. None is converted."];
  return {
    shown: { changed, ...(warnings.length === 0 ? {} : { warnings }), toReverse: 'Change them back to the values under "before". QueenPin\'s history says only that settings changed.' },
    question: [...settingsQuestion(changed), ...warnings.map((warning) => `- ${warning}`)].join("\n"),
    whenSaved: {},
  };
};

const WORK: Record<Request["action"], Work> = { set_budget: setBudget, remove_monthly_cost: removeMonthlyCost, change_money_settings: changeMoneySettings };

export const previewCostChange = changeTool({
  name: "preview_cost_change",
  title: "Preview a budget or another lasting change to money",
  description:
    "The first step of a change to money that needs the user's confirmation. It only shows what would change: confirm_change then saves it. set_budget: freezes today's forecast of an objective or project as its budget, or replaces the one it has. QueenPin takes the figure from the forecast, so a different figure means changing the costs first. remove_monthly_cost: deletes one of a person's monthly costs. change_money_settings: the currency and the budget tolerance.",
  input,
  annotations: { readOnlyHint: true, openWorldHint: false },
  isFinance: true,
  run: (context, request) => {
    checkFields(FIELDS, request.action, request);
    return preview(context, { work: (change) => WORK[request.action](change, request) });
  },
});
