import { describe, expect, it } from "vitest";
import { workItemFinance, type FinanceFacts } from "./finance";
import { buildMonthPlan, type PlanActivityInput } from "./plan-layers";

const facts: FinanceFacts = {
  people: [{ id: "p1", name: "Ben" }],
  rates: [{ personId: "p1", effectiveFrom: "2026-01-01", monthlyCost: 5000 }],
  lines: [
    { id: "l1", workItemId: "w1", name: "Enzymes", category: "materials", profile: "monthly", timing: "follows_work", amount: 1000, fromMonth: null, toMonth: null, monthAmounts: [], isArchived: false },
    { id: "l2", workItemId: "w2", name: "Sequencing", category: "external_services", profile: "spread", timing: "set_months", amount: 900, fromMonth: "2027-04-01", toMonth: "2027-06-01", monthAmounts: [], isArchived: false },
  ],
  allocations: [{ personId: "p1", workItemId: "w1", start: "2027-01-01", end: "2027-02-14", mfte: 400 }],
  corrections: [],
};

const activities: PlanActivityInput[] = [
  { id: "w1", name: "Lead molecule", kind: "project", barStart: "2027-01-15", barEnd: "2027-03-02", isOpenEnded: false, markers: [{ date: "2027-02-10" }, { date: "2027-02-20" }] },
  { id: "w2", name: "Kit", kind: "project", barStart: "2027-04-01", barEnd: "2027-06-30", isOpenEnded: false, markers: [] },
];

const finances = activities.map((row) => workItemFinance({ id: row.id, name: row.name, kind: row.kind, isCurrent: true, span: { start: row.barStart, end: row.barEnd } }, facts, "2026-12-14", 6));

describe("buildMonthPlan", () => {
  it("puts activities, people and money on one run of months", () => {
    const plan = buildMonthPlan({ activities, finances, people: [{ id: "p1", name: "Ben", capacityMfte: 1000 }], allocations: facts.allocations, rowsBy: "item", budgets: [null, null], periodSize: "month" });
    expect(plan.periods.map((period) => period.start)).toEqual(["2027-01-01", "2027-02-01", "2027-03-01", "2027-04-01", "2027-05-01", "2027-06-01"]);
    expect(plan.activities[0]).toMatchObject({ active: [true, true, true, false, false, false], events: [0, 2, 0, 0, 0, 0] });
    // Half of February's 20 weekdays at 400 mFTE.
    expect(plan.people[0]?.mfte).toEqual([400, 200, 0, 0, 0, 0]);
    expect(plan.costRows.map((row) => [row.label, row.amounts])).toEqual([
      ["Lead molecule", [3000, 2000, 1000, 0, 0, 0]],
      ["Kit", [0, 0, 0, 300, 300, 300]],
    ]);
    expect(plan.total).toEqual([3000, 2000, 1000, 300, 300, 300]);
    expect(plan.cumulative.at(-1)).toBe(6900);
    expect(plan.grandTotal).toBe(finances.reduce((total, finance) => total + finance.total, 0));
    expect(plan.byCategory.map((row) => [row.category, row.total])).toEqual([
      ["people", 3000],
      ["materials", 3000],
      ["external_services", 900],
    ]);
    expect(plan.budget).toBeNull();
  });

  it("adds up quarters from the same months, so the totals agree", () => {
    const plan = buildMonthPlan({ activities, finances, people: [], allocations: facts.allocations, rowsBy: "item", budgets: [null, null], periodSize: "quarter" });
    expect(plan.total).toEqual([6000, 900]);
    expect(plan.activities[1]?.active).toEqual([false, true]);
  });

  it("shows one item's lines and a single People row, and its budget, including months the forecast has left", () => {
    const [first] = finances;
    const plan = buildMonthPlan({
      activities: activities.slice(0, 1),
      finances: first ? [first] : [],
      people: [],
      allocations: facts.allocations,
      rowsBy: "line",
      budgets: [[{ month: "2027-04-01", category: "materials", amount: 700 }]],
      periodSize: "month",
    });
    expect(plan.costRows.map((row) => row.label)).toEqual(["Enzymes", "People"]);
    expect(plan.budget).toEqual([0, 0, 0, 700]);
    expect(plan.budgetCumulative).toEqual([0, 0, 0, 700]);
  });

  it("is empty with nothing to show", () => {
    expect(buildMonthPlan({ activities: [], finances: [], people: [], allocations: [], rowsBy: "item", budgets: [], periodSize: "month" })).toMatchObject({ periods: [], grandTotal: 0, budget: null });
  });
});
