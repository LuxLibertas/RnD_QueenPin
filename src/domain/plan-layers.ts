// Activities, people and money on one axis of months or quarters (ADR 0011): the layers the timeline switches
// between, and that a work item's Costs tab shows for itself. Built from the same functions as everything else:
// the Gantt's rows for activities, allocations for people, and workItemFinance for money.
import { endOfMonth, type CalendarDate } from "./calendar-date";
import { monthsFrom, periodsOf, runningTotals, sumPeriods, type BudgetAmount, type Month, type Period, type PeriodSize, type WorkItemFinance } from "./finance";
import { weekdayMfteTotal, type MfteRange } from "./utilisation";
import { BUDGET_CATEGORIES, type BudgetCategory, type WorkItemKind } from "./vocabulary";

export interface PlanActivityInput {
  id: string;
  name: string;
  kind: WorkItemKind;
  barStart: CalendarDate | null;
  barEnd: CalendarDate | null;
  isOpenEnded: boolean;
  /** Milestones and gates. */
  markers: readonly { date: CalendarDate }[];
}

export interface PlanActivity {
  id: string;
  name: string;
  kind: WorkItemKind;
  /** Whether the work runs in each period. */
  active: boolean[];
  /** Milestones and gates falling in each period. */
  events: number[];
}

export interface PlanPerson {
  id: string;
  name: string;
  capacityMfte: number;
  /** Weekday-average mFTE booked on the work shown, in each period. */
  mfte: number[];
}

export interface PlanCostRow {
  key: string;
  label: string;
  amounts: number[];
  total: number;
}

export interface MonthPlan {
  periods: Period[];
  activities: PlanActivity[];
  people: PlanPerson[];
  costRows: PlanCostRow[];
  byCategory: { category: BudgetCategory; amounts: number[]; total: number }[];
  total: number[];
  cumulative: number[];
  grandTotal: number;
  /** Only when every item shown has a budget to compare with. */
  budget: number[] | null;
  budgetCumulative: number[] | null;
}

function earliest(values: readonly Month[]): Month | null {
  return values.length === 0 ? null : values.reduce((a, b) => (a < b ? a : b));
}

function latest(values: readonly Month[]): Month | null {
  return values.length === 0 ? null : values.reduce((a, b) => (a > b ? a : b));
}

function periodEnd(period: Period, months: readonly Month[]): CalendarDate {
  return endOfMonth(months[period.indexes.at(-1) as number] as Month);
}

/** Lays amounts on `from` months onto the plan's months. */
function onMonths(months: readonly Month[], from: readonly Month[], amounts: readonly number[]): number[] {
  const index = new Map(months.map((month, position) => [month, position]));
  const out = new Array<number>(months.length).fill(0);
  from.forEach((month, position) => {
    const at = index.get(month);
    if (at !== undefined) out[at] = (out[at] as number) + (amounts[position] ?? 0);
  });
  return out;
}

export function buildMonthPlan(input: {
  activities: readonly PlanActivityInput[];
  finances: readonly WorkItemFinance[];
  people: readonly { id: string; name: string; capacityMfte: number }[];
  /** Real plan only, for the work shown. */
  allocations: readonly (MfteRange & { personId: string; workItemId: string })[];
  /** One item: its lines and a People row. Several: a row per item. */
  rowsBy: "line" | "item";
  /** The standing budget of each item shown, or null where it has none. */
  budgets: readonly (readonly BudgetAmount[] | null)[];
  periodSize: PeriodSize;
}): MonthPlan {
  const spanMonths = input.activities.flatMap((row) => [row.barStart, row.barEnd].filter((date) => date !== null).map((date) => `${date.slice(0, 7)}-01`));
  const budgetMonths = input.budgets.flatMap((amounts) => (amounts ?? []).map((row) => row.month));
  const allMonths = [...input.finances.flatMap((finance) => finance.months), ...spanMonths, ...budgetMonths];
  const first = earliest(allMonths);
  const last = latest(allMonths);
  const months = first === null || last === null ? [] : monthsFrom(first, last);
  const periods = periodsOf(months, input.periodSize);
  const sum = (amounts: readonly number[]) => sumPeriods(amounts, periods);

  const activities = input.activities.map((row): PlanActivity => ({
    id: row.id,
    name: row.name,
    kind: row.kind,
    active: periods.map((period) => {
      const start = months[period.indexes[0] as number] as Month;
      const end = periodEnd(period, months);
      return row.barStart !== null && row.barStart <= end && (row.isOpenEnded || (row.barEnd !== null && row.barEnd >= start));
    }),
    events: periods.map((period) => {
      const start = months[period.indexes[0] as number] as Month;
      const end = periodEnd(period, months);
      return row.markers.filter((marker) => marker.date >= start && marker.date <= end).length;
    }),
  }));

  const shownWork = new Set(input.finances.map((finance) => finance.workItemId));
  const people = input.people
    .map((person): PlanPerson => {
      const ranges = input.allocations.filter((row) => row.personId === person.id && shownWork.has(row.workItemId));
      return {
        id: person.id,
        name: person.name,
        capacityMfte: person.capacityMfte,
        mfte: periods.map((period) => {
          const start = months[period.indexes[0] as number] as Month;
          const { mfteDays, weekdays } = weekdayMfteTotal(ranges, { start, end: periodEnd(period, months) });
          return weekdays === 0 ? 0 : mfteDays / weekdays;
        }),
      };
    })
    .filter((person) => person.mfte.some((value) => value > 0))
    .sort((a, b) => a.name.localeCompare(b.name));

  const aligned = input.finances.map((finance) => ({ finance, monthly: onMonths(months, finance.months, finance.monthly) }));
  let costRows: PlanCostRow[];
  if (input.rowsBy === "item") {
    const names = new Map(input.activities.map((row) => [row.id, row.name]));
    costRows = aligned.map(({ finance, monthly }) => ({ key: finance.workItemId, label: names.get(finance.workItemId) ?? "Work", amounts: sum(monthly), total: finance.total }));
  } else {
    costRows = input.finances.flatMap((finance) => [
      ...finance.lines.map((line) => ({ key: line.lineId, label: line.label, amounts: sum(onMonths(months, finance.months, line.amounts)), total: line.total })),
      ...(finance.people.length > 0
        ? [{ key: "people", label: "People", amounts: sum(onMonths(months, finance.months, finance.byCategory.people)), total: finance.byCategory.people.reduce((a, b) => a + b, 0) }]
        : []),
    ]);
  }

  const byCategory = BUDGET_CATEGORIES.map((category) => {
    const amounts = sum(input.finances.map((finance) => onMonths(months, finance.months, finance.byCategory[category])).reduce((acc, row) => acc.map((value, index) => value + (row[index] ?? 0)), new Array<number>(months.length).fill(0)));
    return { category, amounts, total: amounts.reduce((a, b) => a + b, 0) };
  }).filter((row) => row.total !== 0);

  const totalMonthly = aligned.reduce((acc, { monthly }) => acc.map((value, index) => value + (monthly[index] ?? 0)), new Array<number>(months.length).fill(0));
  const total = sum(totalMonthly);
  const hasEveryBudget = input.budgets.length > 0 && input.budgets.every((budget) => budget !== null);
  const budget = hasEveryBudget
    ? sum(
        input.budgets
          .map((amounts) => onMonths(months, (amounts ?? []).map((row) => row.month), (amounts ?? []).map((row) => row.amount)))
          .reduce((acc, row) => acc.map((value, index) => value + (row[index] ?? 0)), new Array<number>(months.length).fill(0)),
      )
    : null;

  return {
    periods,
    activities,
    people,
    costRows,
    byCategory,
    total,
    cumulative: runningTotals(total),
    grandTotal: total.reduce((a, b) => a + b, 0),
    budget,
    budgetCumulative: budget === null ? null : runningTotals(budget),
  };
}
