// Money over time (ADR 0011). One project model: a work item's dates, its people and its cost lines give its spend,
// month by month. Nothing here is stored. Every figure is worked out again from the facts, so a slip or a changed
// allocation reaches the forecast at once, and only a budget, frozen on purpose, holds still.
//
// Amounts are integers in whole currency units. Two rounding rules keep every table adding up exactly:
// - a total shared across months goes by largest remainder, so the months always add up to the total;
// - people cost is rounded on its running total, so every running total is the exact figure rounded, and each month
//   is the difference between two of them.
import { addMonths, endOfMonth, startOfMonth, type CalendarDate } from "./calendar-date";
import { standingCorrections, type ActualCorrection } from "./resource-consumption";
import { weekdayMfteTotal, type MfteRange } from "./utilisation";
import { BUDGET_CATEGORIES, type BudgetCategory, type CostCategory, type CostProfile, type CostTiming, type Currency, type WorkItemKind } from "./vocabulary";

/** A month, always stored and passed as its first day. */
export type Month = CalendarDate;

/** The most months one line can run across: ten years. Keeps a typo from making a 1,000-year table. */
export const MAX_LINE_MONTHS = 120;

/** The largest amount one line or rate can hold. Far above any R&D budget, and safe for exact integer sums. */
export const MAX_AMOUNT = 1_000_000_000;

export function isFirstOfMonth(date: CalendarDate): boolean {
  return date.endsWith("-01") && startOfMonth(date) === date;
}

/** Months from `from` to `to`, both included. Empty when `to` comes first. */
export function monthsFrom(from: Month, to: Month): Month[] {
  const months: Month[] = [];
  for (let month = startOfMonth(from); month <= to; month = addMonths(month, 1)) months.push(month);
  return months;
}

/** Whole months from `from` to `to`: 0 for the same month, negative when `to` is earlier. */
export function monthsBetween(from: Month, to: Month): number {
  const [fromYear, fromMonth] = from.split("-").map(Number) as [number, number];
  const [toYear, toMonth] = to.split("-").map(Number) as [number, number];
  return (toYear - fromYear) * 12 + (toMonth - fromMonth);
}

// ---------------------------------------------------------------------------------------------------------------------
// Exact arithmetic. People cost is a fraction (rate x mFTE-days / weekdays / 1000), so it's added up as one.
// ---------------------------------------------------------------------------------------------------------------------

interface Ratio {
  n: bigint;
  d: bigint;
}

const ZERO: Ratio = { n: 0n, d: 1n };

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b;
  while (y !== 0n) [x, y] = [y, x % y];
  return x === 0n ? 1n : x;
}

function ratio(n: bigint, d: bigint): Ratio {
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}

function add(a: Ratio, b: Ratio): Ratio {
  return ratio(a.n * b.d + b.n * a.d, a.d * b.d);
}

/** Nearest whole number, halves rounding up. Only ever given amounts of zero or more. */
function roundHalfUp(value: Ratio): number {
  return Number((2n * value.n + value.d) / (2n * value.d));
}

// ---------------------------------------------------------------------------------------------------------------------
// Sharing a total across months
// ---------------------------------------------------------------------------------------------------------------------

/** How a total is weighted across `count` months. Ramps are straight lines; "up then down" peaks in the middle. */
export function profileWeights(profile: Exclude<CostProfile, "monthly" | "custom">, count: number): number[] {
  return Array.from({ length: count }, (_, index) => {
    const k = index + 1;
    switch (profile) {
      case "spread":
        return 1;
      case "ramp_up":
        return k;
      case "ramp_down":
        return count + 1 - k;
      case "ramp_up_down":
        return Math.min(k, count + 1 - k);
    }
  });
}

/**
 * Shares a whole-number total in proportion to the weights, in whole numbers that add up to exactly the total.
 * Each share is first rounded down; the units left over go to the largest remainders, the earliest month first
 * on a tie.
 */
export function shareOut(total: number, weights: readonly number[]): number[] {
  if (!Number.isSafeInteger(total) || total < 0) throw new Error(`A total must be a whole number of zero or more, got ${total}`);
  if (weights.length === 0) return [];
  if (weights.some((weight) => !Number.isSafeInteger(weight) || weight < 0)) throw new Error("Weights must be whole numbers of zero or more");
  const sum = weights.reduce((acc, weight) => acc + BigInt(weight), 0n);
  if (sum === 0n) throw new Error("At least one weight must be above zero");
  const exact = weights.map((weight) => BigInt(total) * BigInt(weight));
  const shares = exact.map((value) => value / sum);
  let left = BigInt(total) - shares.reduce((acc, share) => acc + share, 0n);
  const byRemainder = exact
    .map((value, index) => ({ index, remainder: value % sum }))
    .sort((a, b) => (a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1));
  for (const { index } of byRemainder) {
    if (left === 0n) break;
    shares[index] = (shares[index] as bigint) + 1n;
    left -= 1n;
  }
  return shares.map(Number);
}

// ---------------------------------------------------------------------------------------------------------------------
// Cost lines
// ---------------------------------------------------------------------------------------------------------------------

export interface CostLineFacts {
  id: string;
  workItemId: string;
  name: string;
  category: CostCategory;
  profile: CostProfile;
  timing: CostTiming;
  /** Per month for "monthly", the total for the shared profiles, null for "custom". */
  amount: number | null;
  /** Set only for timing "set_months". */
  fromMonth: Month | null;
  toMonth: Month | null;
  /** "custom" only. A month with no entry is nothing. */
  monthAmounts: readonly { month: Month; amount: number }[];
  isArchived: boolean;
}

export interface WorkSpan {
  start: CalendarDate | null;
  end: CalendarDate | null;
}

/** Why a line that follows the work's dates can't be placed yet. */
export type UnplacedReason = "no_start" | "no_end" | "ends_before_start";

export type LinePlacement = { kind: "placed"; months: Month[]; amounts: number[] } | { kind: "unplaced"; reason: UnplacedReason };

/** The months a line falls across: the work's own months, or those set on it. A part month counts as a month. */
export function lineMonths(line: Pick<CostLineFacts, "timing" | "fromMonth" | "toMonth">, span: WorkSpan): { months: Month[] } | { reason: UnplacedReason } {
  if (line.timing === "set_months") {
    if (line.fromMonth === null || line.toMonth === null) throw new Error("A line on set months needs both months");
    return { months: monthsFrom(line.fromMonth, line.toMonth) };
  }
  if (span.start === null) return { reason: "no_start" };
  if (span.end === null) return { reason: "no_end" };
  // Actual and forecast dates can cross, such as a project that started after its forecast end.
  if (startOfMonth(span.end) < startOfMonth(span.start)) return { reason: "ends_before_start" };
  return { months: monthsFrom(startOfMonth(span.start), startOfMonth(span.end)) };
}

/** What a line spends in each of its months. */
export function placeLine(line: Omit<CostLineFacts, "id" | "workItemId" | "name" | "category" | "isArchived">, span: WorkSpan): LinePlacement {
  const placed = lineMonths(line, span);
  if ("reason" in placed) return { kind: "unplaced", reason: placed.reason };
  const { months } = placed;
  switch (line.profile) {
    case "custom": {
      const byMonth = new Map(line.monthAmounts.map((row) => [row.month, row.amount]));
      return { kind: "placed", months, amounts: months.map((month) => byMonth.get(month) ?? 0) };
    }
    case "monthly":
      return { kind: "placed", months, amounts: months.map(() => amountOf(line)) };
    default:
      return { kind: "placed", months, amounts: shareOut(amountOf(line), profileWeights(line.profile, months.length)) };
  }
}

function amountOf(line: Pick<CostLineFacts, "amount" | "profile">): number {
  if (line.amount === null) throw new Error(`A "${line.profile}" line needs an amount`);
  return line.amount;
}

// ---------------------------------------------------------------------------------------------------------------------
// People
// ---------------------------------------------------------------------------------------------------------------------

/** A person's fully loaded monthly cost at 1.0 FTE, from a month on, until their next rate. */
export interface CostRate {
  personId: string;
  effectiveFrom: Month;
  monthlyCost: number;
}

/** The rate in force in a month, or null when none has been set yet. */
export function rateIn(rates: readonly CostRate[], personId: string, month: Month): number | null {
  let found: CostRate | null = null;
  for (const rate of rates) {
    if (rate.personId === personId && rate.effectiveFrom <= month && (found === null || rate.effectiveFrom > found.effectiveFrom)) found = rate;
  }
  return found?.monthlyCost ?? null;
}

export interface PersonCostSeries {
  months: Month[];
  amounts: number[];
  /** Months with time booked but no rate to cost it at. They count as nothing, and say so. */
  uncostedMonths: Month[];
  /** Months where a recorded actual stood in for the plan (ADR 0008). */
  correctedMonths: Month[];
}

/**
 * What one person costs one work item, month by month, from their first booked or recorded month up to `through`.
 * A month's cost is the rate x the month's weekday-average mFTE / 1000, or the recorded actual where there is one.
 * Leave doesn't reduce it: salary is paid on leave too.
 */
export function personCostSeries(input: {
  allocations: readonly MfteRange[];
  corrections: readonly Pick<ActualCorrection, "month" | "mfte">[];
  rates: readonly CostRate[];
  personId: string;
  through: Month;
}): PersonCostSeries {
  const starts = [...input.allocations.map((row) => startOfMonth(row.start)), ...input.corrections.map((row) => row.month)];
  if (starts.length === 0) return { months: [], amounts: [], uncostedMonths: [], correctedMonths: [] };
  const months = monthsFrom(starts.reduce((a, b) => (a < b ? a : b)), input.through);
  const amounts: number[] = [];
  const uncostedMonths: Month[] = [];
  const correctedMonths: Month[] = [];
  let running = ZERO;
  let shown = 0;
  for (const month of months) {
    const correction = input.corrections.find((row) => row.month === month);
    let mfte: Ratio;
    if (correction) {
      mfte = ratio(BigInt(correction.mfte), 1n);
      correctedMonths.push(month);
    } else {
      const { mfteDays, weekdays } = weekdayMfteTotal(input.allocations, { start: month, end: endOfMonth(month) });
      mfte = weekdays === 0 ? ZERO : ratio(BigInt(mfteDays), BigInt(weekdays));
    }
    const rate = rateIn(input.rates, input.personId, month);
    if (rate === null && mfte.n > 0n) uncostedMonths.push(month);
    running = add(running, rate === null ? ZERO : ratio(BigInt(rate) * mfte.n, 1000n * mfte.d));
    const total = roundHalfUp(running);
    amounts.push(total - shown);
    shown = total;
  }
  return { months, amounts, uncostedMonths, correctedMonths };
}

// ---------------------------------------------------------------------------------------------------------------------
// One work item
// ---------------------------------------------------------------------------------------------------------------------

export interface FinanceItemFacts {
  id: string;
  name: string;
  kind: WorkItemKind;
  /** False for stopped work: it spends nothing after this month. */
  isCurrent: boolean;
  span: WorkSpan;
}

/** The money facts the portfolio snapshot carries, so flags and scenarios can cost the plan (ADR 0011). */
export interface MoneyFacts {
  /**
   * Real-plan bookings of people since archived. The snapshot's own allocations leave them out, but their time still
   * cost money, and the Costs tab counts it, so a flag mustn't disagree with it.
   */
  archivedPeopleAllocations: readonly (MfteRange & { personId: string; workItemId: string })[];
  rates: readonly CostRate[];
  lines: readonly CostLineFacts[];
  corrections: readonly ActualCorrection[];
  budgets: readonly BudgetBaselineFacts[];
}

export const NO_MONEY: MoneyFacts = { archivedPeopleAllocations: [], rates: [], lines: [], corrections: [], budgets: [] };

export interface FinanceFacts {
  people: readonly { id: string; name: string }[];
  rates: readonly CostRate[];
  lines: readonly CostLineFacts[];
  /** Real plan only. */
  allocations: readonly (MfteRange & { personId: string; workItemId: string })[];
  corrections: readonly ActualCorrection[];
}

export interface FinanceRow {
  label: string;
  category: BudgetCategory;
  /** One per month of the item's months. */
  amounts: number[];
  total: number;
}

export interface LineRow extends FinanceRow {
  lineId: string;
  profile: CostProfile;
  timing: CostTiming;
}

export interface PeopleRow extends FinanceRow {
  personId: string;
  uncostedMonths: Month[];
  correctedMonths: Month[];
}

export interface WorkItemFinance {
  workItemId: string;
  /** Every month the item spends in, or could: unbroken, oldest first. */
  months: Month[];
  lines: LineRow[];
  people: PeopleRow[];
  byCategory: Record<BudgetCategory, number[]>;
  monthly: number[];
  cumulative: number[];
  total: number;
  unplaced: { lineId: string; name: string; reason: UnplacedReason }[];
  /** Everyone's booking ends before the work does, so people cost may be short. Current work only. */
  peopleBookedShort: { until: CalendarDate; workEnd: CalendarDate } | null;
}

function emptyByCategory(length: number): Record<BudgetCategory, number[]> {
  return Object.fromEntries(BUDGET_CATEGORIES.map((category) => [category, new Array<number>(length).fill(0)])) as Record<BudgetCategory, number[]>;
}

function earliest(values: readonly Month[]): Month | null {
  return values.length === 0 ? null : values.reduce((a, b) => (a < b ? a : b));
}

function latest(values: readonly Month[]): Month | null {
  return values.length === 0 ? null : values.reduce((a, b) => (a > b ? a : b));
}

export function runningTotals(values: readonly number[]): number[] {
  let total = 0;
  return values.map((value) => (total += value));
}

/** Lays a run of months' amounts onto `months`, dropping what falls outside. */
function alignTo(months: readonly Month[], from: readonly Month[], amounts: readonly number[]): number[] {
  const index = new Map(months.map((month, position) => [month, position]));
  const aligned = new Array<number>(months.length).fill(0);
  from.forEach((month, position) => {
    const at = index.get(month);
    if (at !== undefined) aligned[at] = (aligned[at] as number) + (amounts[position] ?? 0);
  });
  return aligned;
}

/**
 * A work item's spend, month by month: its live cost lines, plus its people at their rates.
 *
 * It runs from the earliest of its start, its lines and its bookings, to the latest of its end, its lines and its
 * fixed-end bookings. An open-ended booking runs to the work's end, or across the planning horizon when the work has
 * no end either. Stopped work spends nothing after this month, though what it spent before still counts.
 */
export function workItemFinance(item: FinanceItemFacts, facts: FinanceFacts, today: CalendarDate, horizonMonths: number): WorkItemFinance {
  const lines = facts.lines.filter((line) => line.workItemId === item.id && !line.isArchived);
  const allocations = facts.allocations.filter((row) => row.workItemId === item.id);
  const corrections = standingCorrections(facts.corrections.filter((row) => row.workItemId === item.id));
  const placements = lines.map((line) => ({ line, placement: placeLine(line, item.span) }));
  const placedMonths = placements.flatMap(({ placement }) => (placement.kind === "placed" ? placement.months : []));

  const thisMonth = startOfMonth(today);
  const spanEnd = item.span.end === null ? null : startOfMonth(item.span.end);
  const openEnd = spanEnd ?? addMonths(thisMonth, Math.max(horizonMonths, 1) - 1);
  const start = earliest([
    ...(item.span.start === null ? [] : [startOfMonth(item.span.start)]),
    ...placedMonths,
    ...allocations.map((row) => startOfMonth(row.start)),
    ...corrections.map((row) => row.month),
  ]);
  let end = latest([
    ...(spanEnd === null ? [] : [spanEnd]),
    ...placedMonths,
    ...allocations.map((row) => (row.end === null ? openEnd : startOfMonth(row.end))),
    ...corrections.map((row) => row.month),
  ]);
  if (end !== null && !item.isCurrent && end > thisMonth) end = thisMonth;
  const months = start === null || end === null ? [] : monthsFrom(start, end);
  const through = months.at(-1) ?? thisMonth;

  const lineRows: LineRow[] = [];
  const unplaced: WorkItemFinance["unplaced"] = [];
  for (const { line, placement } of placements) {
    if (placement.kind === "unplaced") {
      unplaced.push({ lineId: line.id, name: line.name, reason: placement.reason });
      continue;
    }
    const amounts = alignTo(months, placement.months, placement.amounts);
    lineRows.push({ lineId: line.id, label: line.name, category: line.category, profile: line.profile, timing: line.timing, amounts, total: amounts.reduce((a, b) => a + b, 0) });
  }

  const nameOf = new Map(facts.people.map((person) => [person.id, person.name]));
  const personIds = [...new Set([...allocations.map((row) => row.personId), ...corrections.map((row) => row.personId)])];
  const peopleRows: PeopleRow[] = personIds
    .map((personId): PeopleRow => {
      // Open-ended bookings stop where the projection does.
      const series = personCostSeries({
        allocations: allocations.filter((row) => row.personId === personId).map((row) => ({ start: row.start, end: row.end ?? endOfMonth(through), mfte: row.mfte })),
        corrections: corrections.filter((row) => row.personId === personId),
        rates: facts.rates,
        personId,
        through,
      });
      const amounts = alignTo(months, series.months, series.amounts);
      return {
        personId,
        label: nameOf.get(personId) ?? "Unknown person",
        category: "people",
        amounts,
        total: amounts.reduce((a, b) => a + b, 0),
        uncostedMonths: series.uncostedMonths.filter((month) => month <= through),
        correctedMonths: series.correctedMonths.filter((month) => month <= through),
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label));

  const byCategory = emptyByCategory(months.length);
  for (const row of [...lineRows, ...peopleRows]) {
    row.amounts.forEach((amount, index) => {
      byCategory[row.category][index] = (byCategory[row.category][index] as number) + amount;
    });
  }
  const monthly = months.map((_, index) => BUDGET_CATEGORIES.reduce((total, category) => total + (byCategory[category][index] as number), 0));
  const cumulative = runningTotals(monthly);

  let peopleBookedShort: WorkItemFinance["peopleBookedShort"] = null;
  if (item.isCurrent && item.span.end !== null && item.span.end > today && allocations.length > 0 && allocations.every((row) => row.end !== null)) {
    const until = allocations.map((row) => row.end as CalendarDate).reduce((a, b) => (a > b ? a : b));
    if (until < item.span.end) peopleBookedShort = { until, workEnd: item.span.end };
  }

  return {
    workItemId: item.id,
    months,
    lines: lineRows.sort((a, b) => a.category.localeCompare(b.category) || a.label.localeCompare(b.label)),
    people: peopleRows,
    byCategory,
    monthly,
    cumulative,
    total: cumulative.at(-1) ?? 0,
    unplaced,
    peopleBookedShort,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Budget against forecast
// ---------------------------------------------------------------------------------------------------------------------

export interface BudgetAmount {
  month: Month;
  category: BudgetCategory;
  amount: number;
}

export interface BudgetBaselineFacts {
  id: string;
  workItemId: string;
  setOn: CalendarDate;
  reason: string;
  supersedesId: string | null;
  amounts: readonly BudgetAmount[];
  createdAt: string;
}

/** The budget in force: the one nothing has superseded. Null before the first is set. */
export function standingBudget(baselines: readonly BudgetBaselineFacts[]): BudgetBaselineFacts | null {
  const superseded = new Set(baselines.map((row) => row.supersedesId));
  return baselines.find((row) => !superseded.has(row.id)) ?? null;
}

/** The forecast as it stands, frozen: every month and category that spends anything. */
export function freezeBudget(finance: Pick<WorkItemFinance, "months" | "byCategory">): BudgetAmount[] {
  return finance.months.flatMap((month, index) =>
    BUDGET_CATEGORIES.map((category) => ({ month, category, amount: finance.byCategory[category][index] as number })).filter((row) => row.amount !== 0),
  );
}

export interface BudgetComparison {
  months: Month[];
  forecastMonthly: number[];
  forecastCumulative: number[];
  forecastTotal: number;
  /** Null when no budget has been set. */
  budgetMonthly: number[] | null;
  budgetCumulative: number[] | null;
  budgetTotal: number | null;
  /** Forecast less budget: above zero is an overrun. */
  variance: number | null;
  /** Of the budget. Null with no budget, or a budget of nothing. */
  variancePercent: number | null;
  /** Over budget by more than the tolerance. Anything at all over a budget of nothing counts. */
  isOverrun: boolean;
  categories: { category: BudgetCategory; budget: number | null; forecast: number }[];
  /** The last month each spends in, and how many months later the forecast's is. */
  budgetLastMonth: Month | null;
  forecastLastMonth: Month | null;
  monthsLater: number | null;
}

function lastSpendingMonth(months: readonly Month[], monthly: readonly number[]): Month | null {
  for (let index = months.length - 1; index >= 0; index -= 1) if ((monthly[index] ?? 0) !== 0) return months[index] as Month;
  return null;
}

/** `tolerancePercent` is a whole percentage, so the overrun test is exact. */
export function compareWithBudget(finance: WorkItemFinance, budget: readonly BudgetAmount[] | null, tolerancePercent: number): BudgetComparison {
  if (!Number.isInteger(tolerancePercent) || tolerancePercent < 0) throw new Error(`A tolerance must be a whole percentage, got ${tolerancePercent}`);
  const start = earliest([...finance.months, ...(budget ?? []).map((row) => row.month)]);
  const end = latest([...finance.months, ...(budget ?? []).map((row) => row.month)]);
  const months = start === null || end === null ? [] : monthsFrom(start, end);
  const forecastMonthly = alignTo(months, finance.months, finance.monthly);
  const forecastTotal = finance.total;
  const forecastByCategory = Object.fromEntries(BUDGET_CATEGORIES.map((category) => [category, finance.byCategory[category].reduce((a, b) => a + b, 0)])) as Record<BudgetCategory, number>;

  let budgetMonthly: number[] | null = null;
  let budgetTotal: number | null = null;
  let budgetByCategory: Record<BudgetCategory, number> | null = null;
  if (budget !== null) {
    budgetMonthly = alignTo(
      months,
      budget.map((row) => row.month),
      budget.map((row) => row.amount),
    );
    budgetTotal = budgetMonthly.reduce((a, b) => a + b, 0);
    budgetByCategory = Object.fromEntries(BUDGET_CATEGORIES.map((category) => [category, budget.filter((row) => row.category === category).reduce((total, row) => total + row.amount, 0)])) as Record<
      BudgetCategory,
      number
    >;
  }

  const variance = budgetTotal === null ? null : forecastTotal - budgetTotal;
  const forecastLastMonth = lastSpendingMonth(months, forecastMonthly);
  const budgetLastMonth = budgetMonthly === null ? null : lastSpendingMonth(months, budgetMonthly);
  return {
    months,
    forecastMonthly,
    forecastCumulative: runningTotals(forecastMonthly),
    forecastTotal,
    budgetMonthly,
    budgetCumulative: budgetMonthly === null ? null : runningTotals(budgetMonthly),
    budgetTotal,
    variance,
    // One division of exact integers, so the result is the exact percentage correctly rounded.
    variancePercent: variance === null || budgetTotal === null || budgetTotal === 0 ? null : (variance * 100) / budgetTotal,
    isOverrun: variance !== null && budgetTotal !== null && variance * 100 > budgetTotal * tolerancePercent,
    categories: BUDGET_CATEGORIES.map((category) => ({ category, budget: budgetByCategory?.[category] ?? null, forecast: forecastByCategory[category] })),
    budgetLastMonth,
    forecastLastMonth,
    monthsLater: budgetLastMonth === null || forecastLastMonth === null ? null : monthsBetween(budgetLastMonth, forecastLastMonth),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Many work items, and quarters
// ---------------------------------------------------------------------------------------------------------------------

export interface PortfolioFinance {
  months: Month[];
  items: { workItemId: string; amounts: number[]; total: number }[];
  byCategory: Record<BudgetCategory, number[]>;
  monthly: number[];
  cumulative: number[];
  total: number;
}

/** Several items' spend on one run of months. Totals are sums of the items' own figures, so they always agree. */
export function portfolioFinance(items: readonly WorkItemFinance[]): PortfolioFinance {
  const start = earliest(items.flatMap((item) => item.months));
  const end = latest(items.flatMap((item) => item.months));
  const months = start === null || end === null ? [] : monthsFrom(start, end);
  const byCategory = emptyByCategory(months.length);
  for (const item of items) {
    for (const category of BUDGET_CATEGORIES) {
      alignTo(months, item.months, item.byCategory[category]).forEach((amount, index) => {
        byCategory[category][index] = (byCategory[category][index] as number) + amount;
      });
    }
  }
  const monthly = months.map((_, index) => BUDGET_CATEGORIES.reduce((total, category) => total + (byCategory[category][index] as number), 0));
  const cumulative = runningTotals(monthly);
  return {
    months,
    items: items.map((item) => ({ workItemId: item.workItemId, amounts: alignTo(months, item.months, item.monthly), total: item.total })),
    byCategory,
    monthly,
    cumulative,
    total: cumulative.at(-1) ?? 0,
  };
}

export type PeriodSize = "month" | "quarter";

export interface Period {
  /** Its first month. */
  start: Month;
  size: PeriodSize;
  /** Where its months sit in the run of months it was made from. */
  indexes: number[];
}

/** The first month of the calendar quarter a month is in. */
export function quarterStart(month: Month): Month {
  return `${month.slice(0, 5)}${String(Math.floor((Number(month.slice(5, 7)) - 1) / 3) * 3 + 1).padStart(2, "0")}-01`;
}

/** Months grouped into calendar quarters, or left as they are. A quarter at either end may be partial. */
export function periodsOf(months: readonly Month[], size: PeriodSize): Period[] {
  const periods: Period[] = [];
  months.forEach((month, index) => {
    const start = size === "month" ? month : quarterStart(month);
    const last = periods.at(-1);
    if (last && last.start === start) last.indexes.push(index);
    else periods.push({ start, size, indexes: [index] });
  });
  return periods;
}

/** Which period holds a month, or null when none does. */
export function periodIndexOf(periods: readonly Period[], month: Month): number | null {
  const start = startOfMonth(month);
  const index = periods.findIndex((period) => period.start === (period.size === "month" ? start : quarterStart(start)));
  return index === -1 ? null : index;
}

export function sumPeriods(amounts: readonly number[], periods: readonly Period[]): number[] {
  return periods.map((period) => period.indexes.reduce((total, index) => total + (amounts[index] ?? 0), 0));
}

/** "£12,300". Whole units, for screens and history entries alike. */
export function formatMoney(amount: number, currency: Currency): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency, maximumFractionDigits: 0, minimumFractionDigits: 0 }).format(amount);
}
