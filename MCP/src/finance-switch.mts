import type { PortfolioSnapshot } from "@/domain/portfolio";
import type { ChangeEntityType } from "@/domain/vocabulary";

/** With finance off, money is taken out before anything is worked out from it, so no flag or figure can carry it. */
export function withoutFinance(snapshot: PortfolioSnapshot): PortfolioSnapshot {
  return { ...snapshot, money: { ...snapshot.money, rates: [], lines: [], budgets: [], corrections: [], archivedPeopleAllocations: [] } };
}

/** The history the app writes about money. Only its finance service puts amounts into history. */
export const FINANCE_ENTITY_TYPES = ["cost_line", "cost_rate", "budget"] as const satisfies readonly ChangeEntityType[];

export function isFinanceEntity(entityType: string): boolean {
  return (FINANCE_ENTITY_TYPES as readonly string[]).includes(entityType);
}
