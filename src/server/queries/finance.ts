import { asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import type { CalendarDate } from "@/domain/calendar-date";
import {
  compareWithBudget,
  standingBudget,
  workItemFinance,
  type BudgetBaselineFacts,
  type BudgetComparison,
  type CostLineFacts,
  type CostRate,
  type FinanceFacts,
  type FinanceItemFacts,
  type MoneyFacts,
  type WorkItemFinance,
} from "@/domain/finance";
import { isCurrentWork, type WorkItemFacts } from "@/domain/portfolio";
import type { AppSettings } from "@/domain/settings";
import { workSpan } from "@/domain/timeline";
import { BUDGET_CATEGORIES, type CostCategory, type CostProfile, type CostTiming, type WorkItemKind } from "@/domain/vocabulary";
import type { Db } from "@/server/db/client";
import { actualConsumption, allocation, budgetBaseline, costLine, costLineMonth, objective, person, personCostRate, project, workItem } from "@/server/db/schema";
import { formRevision } from "@/server/revision";

/** A frozen budget's amounts are JSON, so they're checked on the way out as well as in. */
const budgetAmounts = z.array(
  z.object({
    month: z.string().regex(/^\d{4}-\d{2}-01$/),
    category: z.enum(BUDGET_CATEGORIES),
    amount: z.number().int().min(0),
  }),
);

export interface RateRow extends CostRate {
  id: string;
}

export interface LineDetail extends CostLineFacts {
  /** Sent back by the form that edits it, to notice a change made in between. */
  revision: string;
  note: string;
  createdAt: string;
}

export interface FinanceItem extends FinanceItemFacts {
  isArchived: boolean;
}

/**
 * Everything the finance layer reads. Like the consumption report it keeps archived work and people, because money
 * spent on them was still spent; screens choose what to show.
 */
export interface FinanceModel {
  items: FinanceItem[];
  facts: Omit<FinanceFacts, "lines"> & { lines: LineDetail[] };
  rates: RateRow[];
  budgets: BudgetBaselineFacts[];
}

export function getFinanceModel(db: Db): FinanceModel {
  const projects = new Map(db.select().from(project).all().map((row) => [row.workItemId, row]));
  const objectives = new Map(db.select().from(objective).all().map((row) => [row.workItemId, row]));
  const items = db
    .select()
    .from(workItem)
    .all()
    .map((row): FinanceItem => {
      const kind = row.kind as WorkItemKind;
      const status = row.status as WorkItemFacts["status"];
      const p = projects.get(row.id);
      const o = objectives.get(row.id);
      const span =
        kind === "project"
          ? workSpan({
              kind,
              actualStartDate: p?.actualStartDate ?? null,
              actualEndDate: p?.actualEndDate ?? null,
              forecastStartDate: p?.forecastStartDate ?? null,
              forecastEndDate: p?.forecastEndDate ?? null,
              baselineStartDate: p?.baselineStartDate ?? null,
              baselineEndDate: p?.baselineEndDate ?? null,
            })
          : workSpan({ kind: "objective", createdAt: row.createdAt, targetDate: o?.targetDate ?? null, reviewDate: o?.reviewDate ?? null });
      return { id: row.id, name: row.name, kind, isCurrent: row.archivedAt === null && isCurrentWork({ status }), isArchived: row.archivedAt !== null, span };
    });

  const monthRows = db.select().from(costLineMonth).orderBy(asc(costLineMonth.month)).all();
  const lines = db
    .select()
    .from(costLine)
    .orderBy(asc(costLine.createdAt))
    .all()
    .map(
      (row): LineDetail => ({
        id: row.id,
        revision: formRevision(db, "costLine", row.id),
        workItemId: row.workItemId,
        name: row.name,
        category: row.category as CostCategory,
        profile: row.profile as CostProfile,
        timing: row.timing as CostTiming,
        amount: row.amount,
        fromMonth: row.fromMonth,
        toMonth: row.toMonth,
        monthAmounts: monthRows.filter((month) => month.costLineId === row.id).map((month) => ({ month: month.month, amount: month.amount })),
        isArchived: row.archivedAt !== null,
        note: row.note,
        createdAt: row.createdAt,
      }),
    );

  const rates = db
    .select()
    .from(personCostRate)
    .orderBy(asc(personCostRate.effectiveFrom))
    .all()
    .map((row): RateRow => ({ id: row.id, personId: row.personId, effectiveFrom: row.effectiveFrom, monthlyCost: row.monthlyCost }));

  const budgets = db
    .select()
    .from(budgetBaseline)
    .orderBy(asc(budgetBaseline.createdAt))
    .all()
    .map(
      (row): BudgetBaselineFacts => ({
        id: row.id,
        workItemId: row.workItemId,
        setOn: row.setOn,
        reason: row.reason,
        supersedesId: row.supersedesId,
        amounts: budgetAmounts.parse(JSON.parse(row.amounts)),
        createdAt: row.createdAt,
      }),
    );

  return {
    items,
    rates,
    budgets,
    facts: {
      people: db
        .select({ id: person.id, name: person.name })
        .from(person)
        .all(),
      rates,
      lines,
      allocations: db
        .select()
        .from(allocation)
        .where(isNull(allocation.scenarioId))
        .all()
        .map((row) => ({ personId: row.personId, workItemId: row.workItemId, start: row.startDate, end: row.endDate, mfte: row.mfte })),
      corrections: db.select().from(actualConsumption).all(),
    },
  };
}

/** The money the portfolio snapshot carries, for the active work it holds (ADR 0011). */
export function getMoneyFacts(db: Db, activeWorkIds: ReadonlySet<string>, activePersonIds: ReadonlySet<string>): MoneyFacts {
  const model = getFinanceModel(db);
  const onActiveWork = (row: { workItemId: string }) => activeWorkIds.has(row.workItemId);
  return {
    archivedPeopleAllocations: model.facts.allocations.filter((row) => onActiveWork(row) && !activePersonIds.has(row.personId)),
    rates: model.rates,
    lines: model.facts.lines.filter(onActiveWork),
    corrections: model.facts.corrections.filter(onActiveWork),
    budgets: model.budgets.filter(onActiveWork),
  };
}

/** One person's rates, oldest first. */
export function listCostRates(db: Db, personId: string): RateRow[] {
  return db
    .select()
    .from(personCostRate)
    .where(eq(personCostRate.personId, personId))
    .orderBy(asc(personCostRate.effectiveFrom))
    .all()
    .map((row) => ({ id: row.id, personId: row.personId, effectiveFrom: row.effectiveFrom, monthlyCost: row.monthlyCost }));
}

export interface ItemMoney {
  item: FinanceItem;
  finance: WorkItemFinance;
  comparison: BudgetComparison;
  budget: BudgetBaselineFacts | null;
  /** Every budget the item has had, oldest first. */
  budgetHistory: BudgetBaselineFacts[];
}

/** One work item's spend and how it stands against its budget. */
export function itemMoney(model: FinanceModel, item: FinanceItem, today: CalendarDate, settings: Pick<AppSettings, "planningHorizonMonths" | "budgetTolerancePercent">): ItemMoney {
  const finance = workItemFinance(item, model.facts, today, settings.planningHorizonMonths);
  const budgetHistory = model.budgets.filter((row) => row.workItemId === item.id);
  const budget = standingBudget(budgetHistory);
  return { item, finance, comparison: compareWithBudget(finance, budget?.amounts ?? null, settings.budgetTolerancePercent), budget, budgetHistory };
}

export function getItemMoney(db: Db, workItemId: string, today: CalendarDate, settings: Pick<AppSettings, "planningHorizonMonths" | "budgetTolerancePercent">): { model: FinanceModel; money: ItemMoney } | null {
  const model = getFinanceModel(db);
  const item = model.items.find((row) => row.id === workItemId);
  return item ? { model, money: itemMoney(model, item, today, settings) } : null;
}
