import { describe, expect, it } from "vitest";
import {
  compareWithBudget,
  formatMoney,
  freezeBudget,
  monthsBetween,
  monthsFrom,
  periodIndexOf,
  periodsOf,
  personCostSeries,
  placeLine,
  portfolioFinance,
  profileWeights,
  rateIn,
  shareOut,
  standingBudget,
  sumPeriods,
  workItemFinance,
  type BudgetBaselineFacts,
  type CostLineFacts,
  type FinanceFacts,
  type FinanceItemFacts,
} from "./finance";

const NO_FACTS: FinanceFacts = { people: [], rates: [], lines: [], allocations: [], corrections: [] };

function line(overrides: Partial<CostLineFacts>): CostLineFacts {
  return {
    id: "l1",
    workItemId: "w1",
    name: "Enzymes",
    category: "materials",
    profile: "monthly",
    timing: "follows_work",
    amount: 1000,
    fromMonth: null,
    toMonth: null,
    monthAmounts: [],
    isArchived: false,
    ...overrides,
  };
}

function item(overrides: Partial<FinanceItemFacts> = {}): FinanceItemFacts {
  return { id: "w1", name: "Lead molecule", kind: "project", isCurrent: true, span: { start: "2027-01-15", end: "2027-03-02" }, ...overrides };
}

describe("months", () => {
  it("lists months inclusively, across a year end", () => {
    expect(monthsFrom("2026-11-01", "2027-02-01")).toEqual(["2026-11-01", "2026-12-01", "2027-01-01", "2027-02-01"]);
    expect(monthsFrom("2027-02-01", "2027-01-01")).toEqual([]);
    expect(monthsBetween("2026-11-01", "2027-02-01")).toBe(3);
    expect(monthsBetween("2027-02-01", "2026-11-01")).toBe(-3);
  });

  it("groups months into calendar quarters, partial at the ends", () => {
    const months = monthsFrom("2026-11-01", "2027-04-01");
    const periods = periodsOf(months, "quarter");
    expect(periods.map((period) => [period.start, period.indexes])).toEqual([
      ["2026-10-01", [0, 1]],
      ["2027-01-01", [2, 3, 4]],
      ["2027-04-01", [5]],
    ]);
    expect(sumPeriods([1, 2, 3, 4, 5, 6], periods)).toEqual([3, 12, 6]);
    expect(periodIndexOf(periods, "2027-02-14")).toBe(1);
    expect(periodIndexOf(periods, "2026-10-03")).toBe(0);
    expect(periodIndexOf(periods, "2028-01-01")).toBeNull();
    expect(periodIndexOf(periodsOf(months, "month"), "2026-12-25")).toBe(1);
    expect(periodsOf(months, "month")).toHaveLength(6);
  });
});

describe("shareOut", () => {
  it("adds up to exactly the total, leftovers to the largest remainders, earliest first", () => {
    expect(shareOut(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(shareOut(1, [1, 1, 1])).toEqual([1, 0, 0]);
    expect(shareOut(0, [1, 2, 3])).toEqual([0, 0, 0]);
    expect(shareOut(12_000, [1, 1, 1, 1])).toEqual([3000, 3000, 3000, 3000]);
  });

  it("follows the ramp shapes", () => {
    expect(profileWeights("ramp_up", 4)).toEqual([1, 2, 3, 4]);
    expect(profileWeights("ramp_down", 4)).toEqual([4, 3, 2, 1]);
    expect(profileWeights("ramp_up_down", 5)).toEqual([1, 2, 3, 2, 1]);
    expect(profileWeights("ramp_up_down", 4)).toEqual([1, 2, 2, 1]);
    expect(shareOut(10, profileWeights("ramp_up", 4))).toEqual([1, 2, 3, 4]);
    expect(shareOut(9_000, profileWeights("ramp_up_down", 5))).toEqual([1000, 2000, 3000, 2000, 1000]);
  });

  it("refuses what it can't share", () => {
    expect(() => shareOut(-1, [1])).toThrow();
    expect(() => shareOut(1.5, [1])).toThrow();
    expect(() => shareOut(10, [0, 0])).toThrow();
    expect(shareOut(10, [])).toEqual([]);
  });
});

describe("placeLine", () => {
  it("follows the work's months, a part month counting as one", () => {
    expect(placeLine(line({}), item().span)).toEqual({ kind: "placed", months: ["2027-01-01", "2027-02-01", "2027-03-01"], amounts: [1000, 1000, 1000] });
  });

  it("runs on when the work slips, and a shared total is shared again", () => {
    const slipped = { start: "2027-01-15", end: "2027-05-20" };
    expect(placeLine(line({}), slipped)).toMatchObject({ amounts: [1000, 1000, 1000, 1000, 1000] });
    expect(placeLine(line({ profile: "spread", amount: 3000 }), item().span)).toMatchObject({ amounts: [1000, 1000, 1000] });
    expect(placeLine(line({ profile: "spread", amount: 3000 }), slipped)).toMatchObject({ amounts: [600, 600, 600, 600, 600] });
  });

  it("stays on set months whatever the work does", () => {
    const oneOff = line({ profile: "spread", amount: 12_000, timing: "set_months", fromMonth: "2027-02-01", toMonth: "2027-05-01" });
    expect(placeLine(oneOff, { start: null, end: null })).toEqual({ kind: "placed", months: ["2027-02-01", "2027-03-01", "2027-04-01", "2027-05-01"], amounts: [3000, 3000, 3000, 3000] });
  });

  it("takes month-by-month amounts as given, a missing month as nothing", () => {
    const custom = line({ profile: "custom", amount: null, timing: "set_months", fromMonth: "2027-01-01", toMonth: "2027-03-01", monthAmounts: [{ month: "2027-02-01", amount: 450 }] });
    expect(placeLine(custom, { start: null, end: null })).toMatchObject({ amounts: [0, 450, 0] });
  });

  it("can't place a line on work with no start, no end, or dates that cross", () => {
    expect(placeLine(line({}), { start: null, end: "2027-03-01" })).toEqual({ kind: "unplaced", reason: "no_start" });
    expect(placeLine(line({}), { start: "2027-01-01", end: null })).toEqual({ kind: "unplaced", reason: "no_end" });
    expect(placeLine(line({}), { start: "2027-04-01", end: "2027-03-31" })).toEqual({ kind: "unplaced", reason: "ends_before_start" });
  });
});

describe("people cost", () => {
  const rates = [
    { personId: "p1", effectiveFrom: "2027-01-01", monthlyCost: 6000 },
    { personId: "p1", effectiveFrom: "2027-03-01", monthlyCost: 9000 },
  ];

  it("takes the rate in force each month", () => {
    expect(rateIn(rates, "p1", "2026-12-01")).toBeNull();
    expect(rateIn(rates, "p1", "2027-02-01")).toBe(6000);
    expect(rateIn(rates, "p1", "2027-07-01")).toBe(9000);
    expect(rateIn(rates, "p2", "2027-07-01")).toBeNull();
  });

  it("costs 0.2 FTE at the rate, and follows a pay change", () => {
    const series = personCostSeries({ allocations: [{ start: "2027-01-01", end: null, mfte: 200 }], corrections: [], rates, personId: "p1", through: "2027-04-01" });
    expect(series.amounts).toEqual([1200, 1200, 1800, 1800]);
  });

  it("weights a part month by its weekdays", () => {
    // 1 to 14 February 2027 is 10 of the month's 20 weekdays.
    const series = personCostSeries({ allocations: [{ start: "2027-02-01", end: "2027-02-14", mfte: 1000 }], corrections: [], rates, personId: "p1", through: "2027-02-01" });
    expect(series.amounts).toEqual([3000]);
  });

  it("rounds the running total, so months add up to the exact cost", () => {
    // A third of £1,000 a month: 333.33 each month, 1,000 over three.
    const series = personCostSeries({ allocations: [{ start: "2027-01-01", end: null, mfte: 333 }], corrections: [], rates: [{ personId: "p1", effectiveFrom: "2027-01-01", monthlyCost: 1001 }], personId: "p1", through: "2027-03-01" });
    expect(series.amounts).toEqual([333, 334, 333]);
  });

  it("uses a recorded actual in place of the plan", () => {
    const series = personCostSeries({ allocations: [{ start: "2027-01-01", end: null, mfte: 200 }], corrections: [{ month: "2027-02-01", mfte: 500 }], rates, personId: "p1", through: "2027-02-01" });
    expect(series.amounts).toEqual([1200, 3000]);
    expect(series.correctedMonths).toEqual(["2027-02-01"]);
  });

  it("says which months have no rate to cost them at, rather than calling them free", () => {
    const series = personCostSeries({ allocations: [{ start: "2026-12-01", end: null, mfte: 500 }], corrections: [], rates, personId: "p1", through: "2027-01-01" });
    expect(series.amounts).toEqual([0, 3000]);
    expect(series.uncostedMonths).toEqual(["2026-12-01"]);
  });

  it("is nothing with nothing booked", () => {
    expect(personCostSeries({ allocations: [], corrections: [], rates, personId: "p1", through: "2027-01-01" }).months).toEqual([]);
  });
});

describe("workItemFinance", () => {
  const facts: FinanceFacts = {
    people: [{ id: "p1", name: "Ben" }],
    rates: [{ personId: "p1", effectiveFrom: "2026-01-01", monthlyCost: 5000 }],
    lines: [line({}), line({ id: "l2", name: "Old reagent", isArchived: true }), line({ id: "l3", workItemId: "other" })],
    allocations: [
      { personId: "p1", workItemId: "w1", start: "2027-01-01", end: null, mfte: 400 },
      { personId: "p1", workItemId: "other", start: "2027-01-01", end: null, mfte: 600 },
    ],
    corrections: [],
  };

  it("adds live lines and people over the work's months, leaving archived lines and other work out", () => {
    const finance = workItemFinance(item(), facts, "2026-12-14", 6);
    expect(finance.months).toEqual(["2027-01-01", "2027-02-01", "2027-03-01"]);
    expect(finance.lines.map((row) => row.lineId)).toEqual(["l1"]);
    expect(finance.people).toMatchObject([{ personId: "p1", label: "Ben", amounts: [2000, 2000, 2000], total: 6000 }]);
    expect(finance.byCategory.materials).toEqual([1000, 1000, 1000]);
    expect(finance.monthly).toEqual([3000, 3000, 3000]);
    expect(finance.cumulative).toEqual([3000, 6000, 9000]);
    expect(finance.total).toBe(9000);
  });

  it("recalculates when the work slips: lines and open-ended bookings run to the new end", () => {
    const finance = workItemFinance(item({ span: { start: "2027-01-15", end: "2027-05-02" } }), facts, "2026-12-14", 6);
    expect(finance.total).toBe(5 * 3000);
  });

  it("stops stopped work spending after this month, but keeps what it spent", () => {
    const finance = workItemFinance(item({ isCurrent: false }), facts, "2027-02-10", 6);
    expect(finance.months).toEqual(["2027-01-01", "2027-02-01"]);
    expect(finance.total).toBe(6000);
  });

  it("runs open-ended work across the planning horizon, and can't place lines that follow its missing end", () => {
    const finance = workItemFinance(item({ kind: "objective", span: { start: "2027-01-10", end: null } }), facts, "2027-01-05", 3);
    expect(finance.months).toEqual(["2027-01-01", "2027-02-01", "2027-03-01"]);
    expect(finance.lines).toEqual([]);
    expect(finance.unplaced).toEqual([{ lineId: "l1", name: "Enzymes", reason: "no_end" }]);
    expect(finance.total).toBe(6000);
  });

  it("warns when every booking ends before the work does", () => {
    const short = { ...facts, allocations: [{ personId: "p1", workItemId: "w1", start: "2027-01-01", end: "2027-01-31", mfte: 400 }] };
    expect(workItemFinance(item(), short, "2026-12-14", 6).peopleBookedShort).toEqual({ until: "2027-01-31", workEnd: "2027-03-02" });
    expect(workItemFinance(item(), facts, "2026-12-14", 6).peopleBookedShort).toBeNull();
    expect(workItemFinance(item({ isCurrent: false }), short, "2026-12-14", 6).peopleBookedShort).toBeNull();
  });

  it("is empty for work with nothing to cost and no dates", () => {
    const finance = workItemFinance(item({ span: { start: null, end: null } }), NO_FACTS, "2027-01-01", 6);
    expect(finance).toMatchObject({ months: [], monthly: [], total: 0 });
  });
});

describe("budget against forecast", () => {
  const facts: FinanceFacts = { ...NO_FACTS, lines: [line({})] };
  const onPlan = workItemFinance(item(), facts, "2026-12-14", 6);

  it("matches a budget frozen from the forecast exactly", () => {
    const comparison = compareWithBudget(onPlan, freezeBudget(onPlan), 5);
    expect(comparison).toMatchObject({ forecastTotal: 3000, budgetTotal: 3000, variance: 0, variancePercent: 0, isOverrun: false, monthsLater: 0 });
  });

  it("shows a slip as an overrun and a later end", () => {
    const slipped = workItemFinance(item({ span: { start: "2027-01-15", end: "2027-05-02" } }), facts, "2026-12-14", 6);
    const comparison = compareWithBudget(slipped, freezeBudget(onPlan), 5);
    expect(comparison.months).toHaveLength(5);
    expect(comparison.budgetCumulative).toEqual([1000, 2000, 3000, 3000, 3000]);
    expect(comparison.forecastCumulative).toEqual([1000, 2000, 3000, 4000, 5000]);
    expect(comparison).toMatchObject({ variance: 2000, isOverrun: true, budgetLastMonth: "2027-03-01", forecastLastMonth: "2027-05-01", monthsLater: 2 });
    expect(comparison.categories.find((row) => row.category === "materials")).toEqual({ category: "materials", budget: 3000, forecast: 5000 });
  });

  it("allows the tolerance and no more", () => {
    const budget = [{ month: "2027-01-01", category: "materials" as const, amount: 2858 }];
    // 3000 against 2858 is 142 over: 4.97% is within 5%, and 4% isn't.
    expect(compareWithBudget(onPlan, budget, 5).isOverrun).toBe(false);
    expect(compareWithBudget(onPlan, budget, 4).isOverrun).toBe(true);
    // Exactly at the tolerance isn't over it.
    expect(compareWithBudget(onPlan, [{ month: "2027-01-01", category: "materials", amount: 2500 }], 20).isOverrun).toBe(false);
  });

  it("treats any spend against a budget of nothing as an overrun, with no percentage", () => {
    expect(compareWithBudget(onPlan, [], 5)).toMatchObject({ budgetTotal: 0, variance: 3000, variancePercent: null, isOverrun: true });
  });

  it("compares nothing without a budget", () => {
    expect(compareWithBudget(onPlan, null, 5)).toMatchObject({ budgetTotal: null, variance: null, isOverrun: false, monthsLater: null });
  });

  it("refuses a tolerance that isn't a whole percentage", () => {
    expect(() => compareWithBudget(onPlan, null, 2.5)).toThrow();
  });

  it("takes the budget nothing supersedes", () => {
    const first: BudgetBaselineFacts = { id: "b1", workItemId: "w1", setOn: "2026-10-01", reason: "", supersedesId: null, amounts: [], createdAt: "2026-10-01T09:00:00Z" };
    const second: BudgetBaselineFacts = { ...first, id: "b2", supersedesId: "b1", reason: "Scope grew" };
    expect(standingBudget([first, second])?.id).toBe("b2");
    expect(standingBudget([])).toBeNull();
  });
});

describe("portfolioFinance", () => {
  it("adds items over one run of months", () => {
    const a = workItemFinance(item(), { ...NO_FACTS, lines: [line({})] }, "2026-12-14", 6);
    const b = workItemFinance(item({ id: "w2", span: { start: "2027-03-01", end: "2027-04-30" } }), { ...NO_FACTS, lines: [line({ workItemId: "w2", amount: 500 })] }, "2026-12-14", 6);
    const portfolio = portfolioFinance([a, b]);
    expect(portfolio.months).toEqual(["2027-01-01", "2027-02-01", "2027-03-01", "2027-04-01"]);
    expect(portfolio.items.map((row) => row.amounts)).toEqual([
      [1000, 1000, 1000, 0],
      [0, 0, 500, 500],
    ]);
    expect(portfolio.monthly).toEqual([1000, 1000, 1500, 500]);
    expect(portfolio.total).toBe(4000);
    expect(portfolioFinance([])).toMatchObject({ months: [], total: 0 });
  });
});

describe("formatMoney", () => {
  it("shows whole units in the chosen currency", () => {
    expect(formatMoney(12_300, "GBP")).toBe("£12,300");
    expect(formatMoney(-450, "EUR")).toBe("-€450");
    expect(formatMoney(0, "USD")).toBe("US$0");
  });
});
