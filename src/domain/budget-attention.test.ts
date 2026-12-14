// The over-budget flag (ADR 0011): it reads the same forecast as the Costs tab, so the two can't disagree.
import { describe, expect, it } from "vitest";
import { buildAttention } from "./attention";
import { NO_MONEY, type CostLineFacts, type MoneyFacts } from "./finance";
import type { PortfolioSnapshot, ProjectFacts } from "./portfolio";
import { applyScenarioOverlay } from "./scenario";
import { DEFAULT_SETTINGS } from "./settings";

const TODAY = "2027-01-10";

function project(overrides: Partial<ProjectFacts> = {}): ProjectFacts {
  return {
    kind: "project",
    id: "p",
    name: "Lead molecule",
    ownerId: null,
    priority: "high",
    strategicImportance: "high",
    isCritical: false,
    createdAt: "2026-01-01T12:00:00.000Z",
    lastUpdatedAt: TODAY,
    status: "active",
    baselineStartDate: "2027-01-01",
    baselineEndDate: "2027-03-31",
    forecastStartDate: "2027-01-01",
    forecastEndDate: "2027-03-31",
    actualStartDate: null,
    actualEndDate: null,
    ...overrides,
  };
}

const enzymes: CostLineFacts = { id: "l", workItemId: "p", name: "Enzymes", category: "materials", profile: "monthly", timing: "follows_work", amount: 1000, fromMonth: null, toMonth: null, monthAmounts: [], isArchived: false };

/** A budget of £1,000 a month for January to March: £3,000. */
const budgeted: MoneyFacts = {
  ...NO_MONEY,
  lines: [enzymes],
  budgets: [
    {
      id: "b",
      workItemId: "p",
      setOn: "2027-01-02",
      reason: "",
      supersedesId: null,
      amounts: ["2027-01-01", "2027-02-01", "2027-03-01"].map((month) => ({ month, category: "materials" as const, amount: 1000 })),
      createdAt: "2027-01-02T09:00:00Z",
    },
  ],
};

function snapshot(overrides: Partial<PortfolioSnapshot> = {}): PortfolioSnapshot {
  return {
    people: [],
    workItems: [project()],
    milestones: [],
    gates: [],
    signals: [],
    criteria: {},
    projectObjectiveLinks: [],
    archivedPeopleNames: {},
    risks: [],
    dependencies: [],
    personSkills: [],
    requiredSkills: [],
    approaches: [],
    allocations: [],
    unavailability: [],
    requirements: [],
    money: budgeted,
    ...overrides,
  };
}

const overBudget = (s: PortfolioSnapshot) => buildAttention(s, TODAY, DEFAULT_SETTINGS).resources.filter((item) => item.reasons.some((reason) => reason.startsWith("Over budget")));

describe("the over-budget flag", () => {
  it("stays quiet while the forecast matches the budget", () => {
    expect(overBudget(snapshot())).toEqual([]);
  });

  it("flags a slip that pushes spend past the budget, and says by how much and how much later", () => {
    const [flag] = overBudget(snapshot({ workItems: [project({ forecastEndDate: "2027-04-30" })] }));
    expect(flag).toMatchObject({ severity: "watch", subject: { type: "workItem", id: "p" } });
    expect(flag?.reasons).toEqual(["Over budget: forecast £4,000 against £3,000, £1,000 (33.3%) over, above the tolerance of 5%, and spending runs 1 month past it"]);
  });

  it("allows the tolerance in Settings", () => {
    const pricier = snapshot({ money: { ...budgeted, lines: [{ ...enzymes, amount: 1050 }] } });
    expect(overBudget(pricier)).toEqual([]);
    expect(buildAttention(pricier, TODAY, { ...DEFAULT_SETTINGS, budgetTolerancePercent: 4 }).resources).toHaveLength(1);
  });

  it("acts on critical work", () => {
    expect(overBudget(snapshot({ workItems: [project({ isCritical: true, forecastEndDate: "2027-04-30" })] }))[0]?.severity).toBe("act");
  });

  it("ignores work with no budget, and stopped work", () => {
    expect(overBudget(snapshot({ money: { ...budgeted, budgets: [] }, workItems: [project({ forecastEndDate: "2027-12-31" })] }))).toEqual([]);
    expect(overBudget(snapshot({ workItems: [project({ status: "cancelled", forecastEndDate: "2027-12-31" })] }))).toEqual([]);
  });

  it("costs people at their rate, archived people included, and shows a scenario's cost impact", () => {
    const withPeople = snapshot({
      people: [{ id: "a", name: "Ben", role: "", capacityMfte: 1000 }],
      money: { ...budgeted, lines: [], rates: [{ personId: "a", effectiveFrom: "2026-01-01", monthlyCost: 2000 }, { personId: "gone", effectiveFrom: "2026-01-01", monthlyCost: 1000 }] },
      allocations: [{ personId: "a", workItemId: "p", start: "2027-01-01", end: "2027-03-31", mfte: 500 }],
    });
    // Half of Ben at £2,000 a month for three months is exactly the £3,000 budget.
    expect(overBudget(withPeople)).toEqual([]);
    const withArchived = { ...withPeople, money: { ...withPeople.money, archivedPeopleAllocations: [{ personId: "gone", workItemId: "p", start: "2027-01-01", end: "2027-03-31", mfte: 1000 }] } };
    expect(overBudget(withArchived)).toHaveLength(1);
    // Doubling Ben's time in a scenario raises the flag on the overlaid plan.
    const overlaid = applyScenarioOverlay(withPeople, [{ id: "s1", personId: "a", workItemId: "p", startDate: "2027-01-01", endDate: "2027-03-31", mfte: 1000 }]);
    expect(overBudget(overlaid)).toHaveLength(1);
  });
});
