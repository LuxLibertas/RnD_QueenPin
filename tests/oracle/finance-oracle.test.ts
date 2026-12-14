// Checks the finance domain against an independent model written in Python with exact fractions
// (tests/oracle/finance_oracle.py). Set FINANCE_ORACLE_FIXTURE to run a larger generated file.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { compareWithBudget, profileWeights, shareOut, workItemFinance, type BudgetAmount, type FinanceFacts, type FinanceItemFacts } from "@/domain/finance";

interface ShareCase {
  profile: "spread" | "ramp_up" | "ramp_down" | "ramp_up_down";
  count: number;
  total: number;
  expected: number[];
}

interface WorkItemCase {
  input: { item: FinanceItemFacts; facts: FinanceFacts; today: string; horizonMonths: number; budget: BudgetAmount[] | null; tolerancePercent: number };
  expected: { finance: Record<string, unknown>; comparison: Record<string, unknown> };
}

const file = process.env.FINANCE_ORACLE_FIXTURE ?? path.join(import.meta.dirname, "finance-cases.json");
const fixture = JSON.parse(readFileSync(file, "utf-8")) as { shares: ShareCase[]; workItems: WorkItemCase[] };

describe("finance against the Python oracle", () => {
  it("has cases to check", () => {
    expect(fixture.shares.length).toBeGreaterThan(0);
    expect(fixture.workItems.length).toBeGreaterThan(0);
  });

  it("shares every total out exactly as the oracle does", () => {
    for (const share of fixture.shares) {
      expect(shareOut(share.total, profileWeights(share.profile, share.count)), JSON.stringify(share)).toEqual(share.expected);
    }
  });

  it("works out every work item's spend and budget comparison exactly as the oracle does", () => {
    fixture.workItems.forEach((testCase, index) => {
      const { item, facts, today, horizonMonths, budget, tolerancePercent } = testCase.input;
      const finance = workItemFinance(item, facts, today, horizonMonths);
      const label = `case ${index}`;
      expect(
        {
          workItemId: finance.workItemId,
          months: finance.months,
          lines: finance.lines.map(({ lineId, label: name, category, amounts, total }) => ({ lineId, label: name, category, amounts, total })),
          people: finance.people.map(({ personId, label: name, category, amounts, total, uncostedMonths, correctedMonths }) => ({ personId, label: name, category, amounts, total, uncostedMonths, correctedMonths })),
          byCategory: finance.byCategory,
          monthly: finance.monthly,
          cumulative: finance.cumulative,
          total: finance.total,
          unplaced: finance.unplaced,
          peopleBookedShort: finance.peopleBookedShort,
        },
        label,
      ).toEqual(testCase.expected.finance);

      // Even the percentage matches exactly: both sides round the exact fraction once.
      expect(compareWithBudget(finance, budget, tolerancePercent), label).toEqual(testCase.expected.comparison);
    });
  }, 600_000);
});
