// The finance services (ADR 0011): what they store, what they refuse, what they log, and how the forecast follows
// the plan when work slips or people's time changes.
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { budgetBaseline, changeEvent, costLine, costLineMonth, personCostRate } from "@/server/db/schema";
import { getItemMoney } from "@/server/queries/finance";
import { getSettings } from "@/server/queries/settings";
import { archiveCostLine, createCostLine, type CostLineInput, removeCostRate, setBudget, setCostRate, unarchiveCostLine, updateCostLine } from "@/server/services/finance";
import { createPerson } from "@/server/services/people";
import { createAllocation } from "@/server/services/resources";
import { createProject, saveProject } from "@/server/services/work-items";
import { createTestDatabase } from "./helpers";

const TODAY = "2026-11-03";

const monthly = (amount: number, name = "Enzymes"): CostLineInput => ({
  name,
  category: "materials",
  profile: "monthly",
  timing: "follows_work",
  amount,
  fromMonth: null,
  toMonth: null,
  monthAmounts: [],
});

function setup() {
  const test = createTestDatabase();
  // January to June 2027: six months.
  const project = createProject(test.ctx, { name: "P", ownerId: null, priority: "high", strategicImportance: "high", baselineStartDate: "2027-01-01", baselineEndDate: "2027-06-30" });
  const money = () => {
    const result = getItemMoney(test.db, project, TODAY, getSettings(test.db));
    if (!result) throw new Error("project missing");
    return result.money;
  };
  const summaries = (entityType: string) =>
    test.db
      .select()
      .from(changeEvent)
      .all()
      .filter((row) => row.entityType === entityType)
      .map((row) => row.summary);
  const slipTo = (end: string) =>
    saveProject(test.ctx, project, {
      ownerId: null,
      priority: "high",
      strategicImportance: "high",
      isCritical: false,
      name: "P",
      status: "active",
      description: "",
      deliverables: "",
      forecastStartDate: "2027-01-01",
      forecastEndDate: end,
      actualStartDate: null,
      actualEndDate: null,
    });
  return { ...test, project, money, summaries, slipTo };
}

describe("cost lines", () => {
  it("stores a line, costs it across the work's months, and logs it in prose", () => {
    const { ctx, project, money, summaries } = setup();
    createCostLine(ctx, project, monthly(1000));
    expect(money().finance.total).toBe(6000);
    expect(money().finance.months).toEqual(["2027-01-01", "2027-02-01", "2027-03-01", "2027-04-01", "2027-05-01", "2027-06-01"]);
    expect(summaries("cost_line")).toEqual([`Planned spend "Enzymes" (materials and consumables): £1,000 a month, across the work's dates`]);
  });

  it("follows the work when it slips, with no edit to the line", () => {
    const { ctx, project, money, slipTo } = setup();
    createCostLine(ctx, project, { ...monthly(12000, "Sequencing"), profile: "spread" });
    expect(money().finance.monthly).toEqual([2000, 2000, 2000, 2000, 2000, 2000]);
    slipTo("2027-08-31");
    // The total stays what was planned; it's spread over the longer span.
    expect(money().finance.monthly).toEqual([1500, 1500, 1500, 1500, 1500, 1500, 1500, 1500]);
    expect(money().finance.total).toBe(12000);
  });

  it("stores set months on the first of the month, whatever day was given", () => {
    const { ctx, db, project } = setup();
    const id = createCostLine(ctx, project, { ...monthly(500), timing: "set_months", fromMonth: "2027-02-14", toMonth: "2027-03-31" });
    expect(db.select().from(costLine).where(eq(costLine.id, id)).get()).toMatchObject({ fromMonth: "2027-02-01", toMonth: "2027-03-01" });
  });

  it("stores a custom line's months, leaving out the empty ones", () => {
    const { ctx, db, project, money } = setup();
    const id = createCostLine(ctx, project, {
      ...monthly(0),
      profile: "custom",
      timing: "set_months",
      amount: null,
      fromMonth: "2027-01-01",
      toMonth: "2027-03-01",
      monthAmounts: [
        { month: "2027-01-01", amount: 700 },
        { month: "2027-02-01", amount: 0 },
        { month: "2027-03-01", amount: 300 },
      ],
    });
    expect(db.select().from(costLineMonth).where(eq(costLineMonth.costLineId, id)).all().map((row) => [row.month, row.amount])).toEqual([
      ["2027-01-01", 700],
      ["2027-03-01", 300],
    ]);
    expect(money().finance.total).toBe(1000);
  });

  it.each([
    ["no name", { name: "  " }, /needs a name/],
    ["a fractional amount", { amount: 10.5 }, /whole number/],
    ["a negative amount", { amount: -1 }, /whole number/],
    ["an amount over the ceiling", { amount: 1_000_000_001 }, /can't be more than/],
    ["a custom line that follows the work", { profile: "custom", amount: null }, /needs set months/],
    ["set months with none given", { timing: "set_months" }, /first and a last month/],
    ["months in the wrong order", { timing: "set_months", fromMonth: "2027-05-01", toMonth: "2027-02-01" }, /can't come before/],
    ["a line over ten years", { timing: "set_months", fromMonth: "2027-01-01", toMonth: "2037-01-01" }, /at most 120 months/],
  ] as const)("refuses %s, and writes nothing", (_label, change, message) => {
    const { ctx, db, project } = setup();
    expect(() => createCostLine(ctx, project, { ...monthly(100), ...change })).toThrow(message);
    expect(db.select().from(costLine).all()).toEqual([]);
  });

  it("refuses a custom month outside the line's months, or one entered twice", () => {
    const { ctx, project } = setup();
    const custom = (monthAmounts: CostLineInput["monthAmounts"]) =>
      createCostLine(ctx, project, { ...monthly(0), profile: "custom", timing: "set_months", amount: null, fromMonth: "2027-01-01", toMonth: "2027-02-01", monthAmounts });
    expect(() => custom([{ month: "2027-03-01", amount: 1 }])).toThrow(/outside the line's months/);
    expect(() => custom([{ month: "2027-01-01", amount: 1 }, { month: "2027-01-15", amount: 2 }])).toThrow(/entered twice/);
  });

  it("changes a line in place, replacing its months", () => {
    const { ctx, project, money, summaries } = setup();
    const id = createCostLine(ctx, project, monthly(1000));
    updateCostLine(ctx, id, { ...monthly(500, "Enzymes and buffers") });
    expect(money().finance.total).toBe(3000);
    expect(summaries("cost_line")[1]).toBe(`Planned spend changed to "Enzymes and buffers" (materials and consumables): £500 a month, across the work's dates`);
  });

  it("takes an archived line out of the forecast, needs a reason, and brings it back", () => {
    const { ctx, project, money, summaries } = setup();
    const id = createCostLine(ctx, project, monthly(1000));
    expect(() => archiveCostLine(ctx, id, " ")).toThrow(/Say why/);
    archiveCostLine(ctx, id, "Bought in bulk elsewhere");
    expect(money().finance.total).toBe(0);
    expect(() => updateCostLine(ctx, id, monthly(10))).toThrow(/Bring the line back/);
    unarchiveCostLine(ctx, id);
    expect(money().finance.total).toBe(6000);
    expect(summaries("cost_line").slice(1)).toEqual([`Planned spend "Enzymes" archived: Bought in bulk elsewhere`, `Planned spend "Enzymes" brought back`]);
  });
});

describe("people's cost", () => {
  function withPerson() {
    const test = setup();
    const pat = createPerson(test.ctx, { name: "Pat", role: "", capacityMfte: 1000 });
    createAllocation(test.ctx, { personId: pat, workItemId: test.project, startDate: "2027-01-01", endDate: "2027-06-30", mfte: 200 });
    return { ...test, pat };
  }

  it("is the person's time on the work times their monthly cost", () => {
    const { ctx, pat, money } = withPerson();
    expect(money().finance.total).toBe(0);
    setCostRate(ctx, { personId: pat, effectiveFrom: "2027-01-01", monthlyCost: 6000 });
    // 0.2 FTE at £6,000 a month for six months.
    expect(money().finance.byCategory.people).toEqual([1200, 1200, 1200, 1200, 1200, 1200]);
  });

  it("follows a change of rate from its month on, and replaces a rate set for the same month", () => {
    const { ctx, db, pat, money } = withPerson();
    setCostRate(ctx, { personId: pat, effectiveFrom: "2027-01-01", monthlyCost: 6000 });
    setCostRate(ctx, { personId: pat, effectiveFrom: "2027-04-20", monthlyCost: 9000 });
    expect(money().finance.byCategory.people).toEqual([1200, 1200, 1200, 1800, 1800, 1800]);
    setCostRate(ctx, { personId: pat, effectiveFrom: "2027-04-01", monthlyCost: 7500 });
    expect(db.select().from(personCostRate).all()).toHaveLength(2);
    expect(money().finance.byCategory.people.slice(3)).toEqual([1500, 1500, 1500]);
  });

  it("follows a change to the person's time", () => {
    const { ctx, project, money } = setup();
    const sam = createPerson(ctx, { name: "Sam", role: "", capacityMfte: 1000 });
    setCostRate(ctx, { personId: sam, effectiveFrom: "2027-01-01", monthlyCost: 5000 });
    createAllocation(ctx, { personId: sam, workItemId: project, startDate: "2027-01-01", endDate: "2027-03-31", mfte: 500 });
    expect(money().finance.total).toBe(7500);
  });

  it("never writes the amount into history, which is permanent", () => {
    const { ctx, db, pat, summaries } = withPerson();
    setCostRate(ctx, { personId: pat, effectiveFrom: "2027-01-01", monthlyCost: 6123 });
    setCostRate(ctx, { personId: pat, effectiveFrom: "2027-01-01", monthlyCost: 6456 });
    const rate = db.select().from(personCostRate).get();
    if (!rate) throw new Error("rate missing");
    removeCostRate(ctx, rate.id);
    const log = summaries("cost_rate");
    expect(log).toEqual(["Monthly cost for Pat set from Jan 2027", "Monthly cost for Pat changed from Jan 2027", "Monthly cost for Pat from Jan 2027 removed"]);
    expect(log.join(" ")).not.toMatch(/6,?123|6,?456/);
  });

  it("logs nothing when the rate is the same", () => {
    const { ctx, pat, summaries } = withPerson();
    setCostRate(ctx, { personId: pat, effectiveFrom: "2027-01-01", monthlyCost: 6000 });
    setCostRate(ctx, { personId: pat, effectiveFrom: "2027-01-01", monthlyCost: 6000 });
    expect(summaries("cost_rate")).toHaveLength(1);
  });

  it("refuses a negative or fractional rate", () => {
    const { ctx, pat } = withPerson();
    expect(() => setCostRate(ctx, { personId: pat, effectiveFrom: "2027-01-01", monthlyCost: -1 })).toThrow(/whole number/);
    expect(() => setCostRate(ctx, { personId: pat, effectiveFrom: "2027-01-01", monthlyCost: 1.5 })).toThrow(/whole number/);
  });
});

describe("budgets", () => {
  it("refuses a budget of nothing", () => {
    const { ctx, project } = setup();
    expect(() => setBudget(ctx, { workItemId: project, today: TODAY, reason: "" })).toThrow(/nothing to budget/);
  });

  it("freezes the forecast, so a slip shows as an overrun against it", () => {
    const { ctx, project, money, slipTo, summaries } = setup();
    createCostLine(ctx, project, monthly(1000));
    setBudget(ctx, { workItemId: project, today: TODAY, reason: "" });
    expect(money().comparison).toMatchObject({ budgetTotal: 6000, forecastTotal: 6000, variance: 0, isOverrun: false });
    slipTo("2027-08-31");
    expect(money().comparison).toMatchObject({ budgetTotal: 6000, forecastTotal: 8000, variance: 2000, isOverrun: true });
    expect(money().comparison.variancePercent).toBeCloseTo(33.333, 3);
    expect(summaries("budget")).toEqual(["Budget set on 3 Nov 2026 at £6,000, Jan 2027 to Jun 2027"]);
  });

  it("re-baselines only with a reason, and keeps the budget it replaces", () => {
    const { ctx, db, project, money, slipTo, summaries } = setup();
    createCostLine(ctx, project, monthly(1000));
    const first = setBudget(ctx, { workItemId: project, today: TODAY, reason: "" });
    slipTo("2027-08-31");
    expect(() => setBudget(ctx, { workItemId: project, today: TODAY, reason: " " })).toThrow(/Say why the budget is changing/);
    const second = setBudget(ctx, { workItemId: project, today: TODAY, reason: "Stability arm added" });
    expect(db.select().from(budgetBaseline).where(eq(budgetBaseline.id, second)).get()?.supersedesId).toBe(first);
    expect(money().budgetHistory.map((row) => row.id)).toEqual([first, second]);
    expect(money().comparison).toMatchObject({ budgetTotal: 8000, variance: 0, isOverrun: false });
    expect(summaries("budget")[1]).toBe("Budget re-baselined on 3 Nov 2026 from £6,000 to £8,000, Jan 2027 to Aug 2027: Stability arm added");
  });

  it("isn't changed by archiving a line after it was set", () => {
    const { ctx, project, money } = setup();
    const line = createCostLine(ctx, project, monthly(1000));
    setBudget(ctx, { workItemId: project, today: TODAY, reason: "" });
    archiveCostLine(ctx, line, "Not needed");
    expect(money().comparison).toMatchObject({ budgetTotal: 6000, forecastTotal: 0, variance: -6000, isOverrun: false });
  });
});
