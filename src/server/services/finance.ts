// Writes for the finance layer (ADR 0011): cost lines, people's rates and budgets.
import { and, eq } from "drizzle-orm";
import { formatCalendarDate, formatMonth, isCalendarDate, startOfMonth } from "@/domain/calendar-date";
import { formatMoney, freezeBudget, MAX_AMOUNT, MAX_LINE_MONTHS, monthsBetween } from "@/domain/finance";
import type { CostCategory, CostProfile, CostTiming, Currency } from "@/domain/vocabulary";
import { budgetBaseline, costLine, costLineMonth, person, personCostRate, workItem } from "@/server/db/schema";
import { getFinanceModel, itemMoney } from "@/server/queries/finance";
import { getSettings } from "@/server/queries/settings";
import { COST_CATEGORY_LABELS, COST_PROFILE_SHORT_LABELS } from "@/ui/labels";
import { DomainError, inTransaction, logChange, type ServiceContext } from "./context";

export interface CostLineInput {
  name: string;
  category: CostCategory;
  profile: CostProfile;
  timing: CostTiming;
  /** Per month for "monthly", the total for the shared profiles. Ignored for "custom". */
  amount: number | null;
  /** Any day in the month will do; it's stored as the first. Needed for set months. */
  fromMonth: string | null;
  toMonth: string | null;
  /** "custom" only. */
  monthAmounts: readonly { month: string; amount: number }[];
  note?: string;
}

function checkAmount(amount: number, what: string): void {
  if (!Number.isSafeInteger(amount) || amount < 0) throw new DomainError(`${what} must be a whole number of zero or more.`);
  if (amount > MAX_AMOUNT) throw new DomainError(`${what} can't be more than ${MAX_AMOUNT.toLocaleString("en-GB")}.`);
}

function toMonth(value: string, what: string): string {
  if (!isCalendarDate(value)) throw new DomainError(`${what} must be a real date.`);
  return startOfMonth(value);
}

/** The line as it will be stored, or a reason it can't be. */
function normalise(input: CostLineInput) {
  const name = input.name.trim();
  if (name.length === 0) throw new DomainError("A cost line needs a name.");
  const isCustom = input.profile === "custom";
  if (isCustom && input.timing !== "set_months") throw new DomainError("A month-by-month line needs set months.");

  let fromMonth: string | null = null;
  let toMonthValue: string | null = null;
  if (input.timing === "set_months") {
    if (input.fromMonth === null || input.toMonth === null) throw new DomainError("Set months need a first and a last month.");
    fromMonth = toMonth(input.fromMonth, "The first month");
    toMonthValue = toMonth(input.toMonth, "The last month");
    if (toMonthValue < fromMonth) throw new DomainError("The last month can't come before the first.");
    if (monthsBetween(fromMonth, toMonthValue) + 1 > MAX_LINE_MONTHS) throw new DomainError(`A line can run for at most ${MAX_LINE_MONTHS} months.`);
  }

  let amount: number | null = null;
  if (!isCustom) {
    if (input.amount === null) throw new DomainError("Enter an amount.");
    checkAmount(input.amount, "The amount");
    amount = input.amount;
  }

  const months = new Map<string, number>();
  if (isCustom) {
    for (const row of input.monthAmounts) {
      const month = toMonth(row.month, "Each month");
      checkAmount(row.amount, `The amount for ${formatMonth(month)}`);
      if (fromMonth === null || toMonthValue === null || month < fromMonth || month > toMonthValue) throw new DomainError(`${formatMonth(month)} is outside the line's months.`);
      if (months.has(month)) throw new DomainError(`${formatMonth(month)} is entered twice.`);
      if (row.amount > 0) months.set(month, row.amount);
    }
  }
  return { name, category: input.category, profile: input.profile, timing: input.timing, amount, fromMonth, toMonth: toMonthValue, months, note: input.note?.trim() ?? "" };
}

type Normalised = ReturnType<typeof normalise>;

/** "£1,000 a month across the work's dates", for history. Permanent, so it's prose, never codes. */
function describe(line: Normalised, currency: Currency): string {
  const money =
    line.profile === "monthly"
      ? `${formatMoney(line.amount ?? 0, currency)} a month`
      : line.profile === "custom"
        ? `${formatMoney([...line.months.values()].reduce((a, b) => a + b, 0), currency)} month by month`
        : `${formatMoney(line.amount ?? 0, currency)} in all, ${COST_PROFILE_SHORT_LABELS[line.profile].toLowerCase()}`;
  const when = line.timing === "follows_work" ? "across the work's dates" : `from ${formatMonth(line.fromMonth as string)} to ${formatMonth(line.toMonth as string)}`;
  return `"${line.name}" (${COST_CATEGORY_LABELS[line.category].toLowerCase()}): ${money}, ${when}`;
}

function workItemNamed(ctx: ServiceContext, workItemId: string) {
  const item = ctx.db.select().from(workItem).where(eq(workItem.id, workItemId)).get();
  if (!item) throw new DomainError(`Work item ${workItemId} not found`);
  return item;
}

function writeMonths(ctx: ServiceContext, lineId: string, months: ReadonlyMap<string, number>): void {
  ctx.db.delete(costLineMonth).where(eq(costLineMonth.costLineId, lineId)).run();
  for (const [month, amount] of months) ctx.db.insert(costLineMonth).values({ costLineId: lineId, month, amount }).run();
}

export function createCostLine(ctx: ServiceContext, workItemId: string, input: CostLineInput): string {
  return inTransaction(ctx, (tx) => {
    const item = workItemNamed(tx, workItemId);
    if (item.archivedAt !== null) throw new DomainError("Bring the work back from the archive before planning its costs.");
    const line = normalise(input);
    const id = tx.newId();
    tx.db
      .insert(costLine)
      .values({ id, workItemId, name: line.name, category: line.category, profile: line.profile, timing: line.timing, amount: line.amount, fromMonth: line.fromMonth, toMonth: line.toMonth, note: line.note, createdAt: tx.now() })
      .run();
    writeMonths(tx, id, line.months);
    logChange(tx, { entityType: "cost_line", entityId: id, workItemId, action: "created", summary: `Planned spend ${describe(line, getSettings(tx.db).currency)}` });
    return id;
  });
}

export function updateCostLine(ctx: ServiceContext, lineId: string, input: CostLineInput): void {
  inTransaction(ctx, (tx) => {
    const existing = tx.db.select().from(costLine).where(eq(costLine.id, lineId)).get();
    if (!existing) throw new DomainError(`Cost line ${lineId} not found`);
    if (existing.archivedAt !== null) throw new DomainError("Bring the line back from the archive before changing it.");
    const line = normalise(input);
    tx.db
      .update(costLine)
      .set({ name: line.name, category: line.category, profile: line.profile, timing: line.timing, amount: line.amount, fromMonth: line.fromMonth, toMonth: line.toMonth, note: line.note })
      .where(eq(costLine.id, lineId))
      .run();
    writeMonths(tx, lineId, line.months);
    logChange(tx, { entityType: "cost_line", entityId: lineId, workItemId: existing.workItemId, action: "changed", summary: `Planned spend changed to ${describe(line, getSettings(tx.db).currency)}` });
  });
}

/** An archived line stops counting in the forecast. A budget already set keeps what it froze. */
export function archiveCostLine(ctx: ServiceContext, lineId: string, why: string): void {
  inTransaction(ctx, (tx) => {
    const existing = tx.db.select().from(costLine).where(eq(costLine.id, lineId)).get();
    if (!existing) throw new DomainError(`Cost line ${lineId} not found`);
    if (existing.archivedAt !== null) return;
    if (why.trim().length === 0) throw new DomainError("Say why the line is going.");
    tx.db.update(costLine).set({ archivedAt: tx.now() }).where(eq(costLine.id, lineId)).run();
    logChange(tx, { entityType: "cost_line", entityId: lineId, workItemId: existing.workItemId, action: "archived", summary: `Planned spend "${existing.name}" archived: ${why.trim()}` });
  });
}

export function unarchiveCostLine(ctx: ServiceContext, lineId: string): void {
  inTransaction(ctx, (tx) => {
    const existing = tx.db.select().from(costLine).where(eq(costLine.id, lineId)).get();
    if (!existing) throw new DomainError(`Cost line ${lineId} not found`);
    if (existing.archivedAt === null) return;
    tx.db.update(costLine).set({ archivedAt: null }).where(eq(costLine.id, lineId)).run();
    logChange(tx, { entityType: "cost_line", entityId: lineId, workItemId: existing.workItemId, action: "unarchived", summary: `Planned spend "${existing.name}" brought back` });
  });
}

/**
 * Sets what a person costs at 1.0 FTE from a month on, replacing any rate already set for that month. History says
 * that it changed, never the amount: the log is permanent, and a salary mustn't be impossible to remove.
 */
export function setCostRate(ctx: ServiceContext, input: { personId: string; effectiveFrom: string; monthlyCost: number }): void {
  inTransaction(ctx, (tx) => {
    const who = tx.db.select({ name: person.name }).from(person).where(eq(person.id, input.personId)).get();
    if (!who) throw new DomainError(`Person ${input.personId} not found`);
    const month = toMonth(input.effectiveFrom, "The first month");
    checkAmount(input.monthlyCost, "The monthly cost");
    const existing = tx.db
      .select()
      .from(personCostRate)
      .where(and(eq(personCostRate.personId, input.personId), eq(personCostRate.effectiveFrom, month)))
      .get();
    if (existing) {
      if (existing.monthlyCost === input.monthlyCost) return;
      tx.db.update(personCostRate).set({ monthlyCost: input.monthlyCost }).where(eq(personCostRate.id, existing.id)).run();
    } else {
      tx.db.insert(personCostRate).values({ id: tx.newId(), personId: input.personId, effectiveFrom: month, monthlyCost: input.monthlyCost, createdAt: tx.now() }).run();
    }
    logChange(tx, { entityType: "cost_rate", entityId: input.personId, workItemId: null, action: existing ? "changed" : "set", summary: `Monthly cost for ${who.name} ${existing ? "changed" : "set"} from ${formatMonth(month)}` });
  });
}

export function removeCostRate(ctx: ServiceContext, rateId: string): void {
  inTransaction(ctx, (tx) => {
    const rate = tx.db.select().from(personCostRate).where(eq(personCostRate.id, rateId)).get();
    if (!rate) throw new DomainError(`Rate ${rateId} not found`);
    const who = tx.db.select({ name: person.name }).from(person).where(eq(person.id, rate.personId)).get();
    tx.db.delete(personCostRate).where(eq(personCostRate.id, rateId)).run();
    logChange(tx, { entityType: "cost_rate", entityId: rate.personId, workItemId: null, action: "removed", summary: `Monthly cost for ${who?.name ?? "a person"} from ${formatMonth(rate.effectiveFrom)} removed` });
  });
}

/**
 * Freezes the forecast as it stands today as the work's budget. The first needs no reason. Any later one is a
 * re-baseline: it supersedes the standing budget, needs a reason, and leaves the old one in place (ADR 0011).
 */
export function setBudget(ctx: ServiceContext, input: { workItemId: string; today: string; reason: string }): string {
  return inTransaction(ctx, (tx) => {
    const item = workItemNamed(tx, input.workItemId);
    const settings = getSettings(tx.db);
    const model = getFinanceModel(tx.db);
    const facts = model.items.find((row) => row.id === item.id);
    if (!facts) throw new DomainError(`Work item ${item.id} not found`);
    const { finance, budget } = itemMoney(model, facts, input.today, settings);
    const reason = input.reason.trim();
    if (budget !== null && reason.length === 0) throw new DomainError("Say why the budget is changing. The one it replaces stays on record.");
    if (finance.total === 0) throw new DomainError("There's nothing to budget yet. Add cost lines, or book people who have a monthly cost.");

    const amounts = freezeBudget(finance);
    const id = tx.newId();
    tx.db
      .insert(budgetBaseline)
      .values({ id, workItemId: item.id, setOn: input.today, reason, supersedesId: budget?.id ?? null, total: finance.total, amounts: JSON.stringify(amounts), createdAt: tx.now() })
      .run();
    const money = (value: number) => formatMoney(value, settings.currency);
    const span = `${formatMonth(finance.months[0] as string)} to ${formatMonth(finance.months.at(-1) as string)}`;
    const previousTotal = budget?.amounts.reduce((total, row) => total + row.amount, 0);
    logChange(tx, {
      entityType: "budget",
      entityId: id,
      workItemId: item.id,
      action: budget ? "re-baselined" : "set",
      summary:
        budget && previousTotal !== undefined
          ? `Budget re-baselined on ${formatCalendarDate(input.today)} from ${money(previousTotal)} to ${money(finance.total)}, ${span}: ${reason}`
          : `Budget set on ${formatCalendarDate(input.today)} at ${money(finance.total)}, ${span}${reason ? `: ${reason}` : ""}`,
    });
    return id;
  });
}
