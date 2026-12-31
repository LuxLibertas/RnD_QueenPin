// Money: forecast against budget for one item or all current work, and what people cost. Offered only with finance on.
import { z } from "zod";
import { formatMonth, startOfMonth } from "@/domain/calendar-date";
import { formatMoney, rateIn, type PeriodSize } from "@/domain/finance";
import { buildMonthPlan, type MonthPlan, type PlanActivityInput } from "@/domain/plan-layers";
import { buildTimelineRows } from "@/domain/timeline";
import { listPeopleCapacity } from "@/server/queries/details";
import { getFinanceModel, itemMoney, listCostRates, type FinanceModel, type ItemMoney } from "@/server/queries/finance";
import { COST_CATEGORY_LABELS } from "@/ui/labels";
import { costLineView } from "../records.mts";
import { costsRevisionOf } from "../revision.mts";
import { forecastCaveats, periodLabel, scheduleText, varianceText } from "../wording.mts";
import { page, paging, readTool, revisionFor, ToolInputError, unknownId, type Session } from "./shared.mts";
import { refView } from "./views.mts";

interface Query {
  id?: string | undefined;
  period: PeriodSize;
  paged: { limit: number; offset: number };
}

const moneyIn = ({ settings }: Session) => (amount: number) => formatMoney(amount, settings.currency);

function standing(session: Session, { comparison, ...rest }: ItemMoney) {
  const money = moneyIn(session);
  const status = comparison.variance === null ? "No budget" : comparison.isOverrun ? "Over budget" : comparison.variance > 0 ? "Over, but within tolerance" : "Within budget";
  return {
    forecast: money(comparison.forecastTotal),
    budget: comparison.budgetTotal === null ? "Not set" : money(comparison.budgetTotal),
    status,
    againstBudget: varianceText({ comparison, ...rest }, session.settings.currency) || null,
    spending: scheduleText({ comparison, ...rest }),
  };
}

function periodsView(session: Session, plan: MonthPlan) {
  const money = moneyIn(session);
  return plan.periods.map((period, index) => ({
    period: periodLabel(period),
    forecast: money(plan.total[index] ?? 0),
    forecastSoFar: money(plan.cumulative[index] ?? 0),
    ...(plan.budget === null || plan.budgetCumulative === null ? {} : { budget: money(plan.budget[index] ?? 0), budgetSoFar: money(plan.budgetCumulative[index] ?? 0) }),
    peopleBooked: session.capacity(plan.people.reduce((total, person) => total + (person.mfte[index] ?? 0), 0)),
    milestonesAndGates: plan.activities.reduce((total, activity) => total + (activity.events[index] ?? 0), 0),
  }));
}

const planBasis = "Forecasts are worked out from the plan: cost lines plus bookings at each person's monthly cost. They aren't invoices or measured spend.";

function workItem(session: Session, { id, period }: Query) {
  const { db, snapshot, settings, today } = session;
  const model = getFinanceModel(db);
  const item = model.items.find((row) => row.id === id);
  if (item === undefined) throw unknownId(db, id ?? "", "objective or project");
  const found = itemMoney(model, item, today, settings);
  const { finance, comparison, budget, budgetHistory } = found;
  const row = buildTimelineRows(snapshot, today).find((candidate) => candidate.id === item.id);
  const activity: PlanActivityInput = row ?? { id: item.id, name: item.name, kind: item.kind, barStart: item.span.start, barEnd: item.span.end, isOpenEnded: false, markers: [] };
  const plan = buildMonthPlan({ activities: [activity], finances: [finance], people: listPeopleCapacity(db), allocations: model.facts.allocations, rowsBy: "line", budgets: [budget?.amounts ?? null], periodSize: period });
  const money = moneyIn(session);
  const lineTotals = new Map(finance.lines.map((line) => [line.lineId, line.total]));
  return {
    ...refView(item),
    ...(item.isArchived ? { isArchived: true } : {}),
    basis: planBasis,
    ...standing(session, found),
    flaggedAbove: `${settings.budgetTolerancePercent}% over budget`,
    missingFromTheForecast: forecastCaveats(found, model),
    byCategory: comparison.categories.filter((category) => (category.budget ?? 0) !== 0 || category.forecast !== 0).map((category) => ({ category: COST_CATEGORY_LABELS[category.category], forecast: money(category.forecast), budget: category.budget === null ? "Not set" : money(category.budget) })),
    byPeriod: periodsView(session, plan),
    peopleCost: finance.people.map((person) => ({ id: person.personId, name: person.label, total: money(person.total), ...(person.correctedMonths.length === 0 ? {} : { monthsUsingRecordedActuals: person.correctedMonths.map(formatMonth) }) })),
    costLines: model.facts.lines
      .filter((line) => line.workItemId === item.id)
      .map((line) => {
        const { amount, months, ...rest } = costLineView(line, settings.currency);
        return { id: line.id, ...revisionFor(session, "cost_line", line.id), ...rest, ...(months === null ? { amount } : { months }), total: line.isArchived ? "Archived, so not counted" : lineTotals.has(line.id) ? money(lineTotals.get(line.id) ?? 0) : "Not placed" };
      }),
    budgetHistory: [...budgetHistory].reverse().map((row) => ({ total: money(row.amounts.reduce((total, amount) => total + amount.amount, 0)), setOn: row.setOn, reason: row.reason, state: row.id === budget?.id ? "In force" : "Replaced" })),
  };
}

function portfolio(session: Session, { period, paged }: Query) {
  const { db, snapshot, settings, today } = session;
  const model: FinanceModel = getFinanceModel(db);
  const rows = buildTimelineRows(snapshot, today);
  const monies = rows.flatMap((row) => {
    const item = model.items.find((candidate) => candidate.id === row.id);
    return item === undefined ? [] : [itemMoney(model, item, today, settings)];
  });
  const plan = buildMonthPlan({ activities: rows, finances: monies.map((found) => found.finance), people: listPeopleCapacity(db), allocations: model.facts.allocations, rowsBy: "item", budgets: monies.map((found) => found.budget?.amounts ?? null), periodSize: period });
  const money = moneyIn(session);
  return {
    basis: `${planBasis} Current work only.`,
    forecast: money(plan.grandTotal),
    itemsOverBudget: monies.filter((found) => found.comparison.isOverrun).length,
    itemsWithABudget: monies.filter((found) => found.budget !== null).length,
    byCategory: plan.byCategory.map((row) => ({ category: COST_CATEGORY_LABELS[row.category], forecast: money(row.total) })),
    byPeriod: periodsView(session, plan),
    ...page(
      monies.map((found) => {
        const missing = forecastCaveats(found, model);
        return { ...refView(found.item), ...standing(session, found), ...(missing.length === 0 ? {} : { missingFromTheForecast: missing }) };
      }),
      paged,
    ),
  };
}

function rates(session: Session, { id, paged }: Query) {
  const { db, today } = session;
  const everyone = listPeopleCapacity(db);
  if (id !== undefined && !everyone.some((person) => person.id === id)) throw unknownId(db, id, "person");
  const money = moneyIn(session);
  return {
    basis: "Fully loaded monthly cost at full time (1.0 FTE). Part-time bookings cost their share.",
    ...page(
      everyone
        .filter((person) => id === undefined || person.id === id)
        .map((person) => {
          const own = listCostRates(db, person.id);
          const now = rateIn(own, person.id, startOfMonth(today));
          return { id: person.id, name: person.name, ...(session.config.allowChanges ? { revision: costsRevisionOf(session.sqlite, person.id) } : {}), thisMonth: now === null ? "Not set" : money(now), rates: own.map((rate) => ({ id: rate.id, from: formatMonth(rate.effectiveFrom), monthlyCost: money(rate.monthlyCost) })) };
        }),
      paged,
    ),
  };
}

/** An id with no view must never bring back the whole portfolio's figures as if they were that item's. */
function viewFor({ db }: Session, id: string | undefined) {
  if (id === undefined) return "portfolio";
  return listPeopleCapacity(db).some((person) => person.id === id) ? "rates" : "work_item";
}

export const getFinance = readTool({
  name: "get_finance",
  title: "Costs and budgets",
  description:
    'Money. "portfolio": forecast against budget for all current work. "work_item": one objective or project in full, with cost lines, people cost, categories, periods, budget history and what the forecast is missing; needs id. "rates": what each person costs a month; id is optional.',
  input: z.strictObject({
    view: z.enum(["portfolio", "work_item", "rates"]).optional().describe("Default: portfolio, or the view an id belongs to"),
    id: z.string().optional().describe("An objective or project for work_item, a person for rates"),
    period: z.enum(["month", "quarter"]).default("quarter"),
    ...paging(25),
  }),
  isFinance: true,
  run: (session, { id, view = viewFor(session, id), period, ...paged }) => {
    if (view === "portfolio" && id !== undefined) throw new ToolInputError('"portfolio" covers all current work, so it takes no id. For one objective or project, use the view "work_item".');
    if (view === "work_item" && id === undefined) throw new ToolInputError('"work_item" needs id: the objective or project. Use find_items to look it up by name.');
    return { view, ...{ portfolio, work_item: workItem, rates }[view](session, { id, period, paged }) };
  },
});
