import { and, eq } from "drizzle-orm";
import { formatCalendarDate, formatMonth, startOfMonth } from "@/domain/calendar-date";
import { formatFte } from "@/domain/capacity";
import { standingCorrections } from "@/domain/resource-consumption";
import { actualConsumption, person, workItem } from "@/server/db/schema";
import { DomainError, inTransaction, logChange, type ServiceContext } from "./context";

/**
 * Records what someone really spent on a work item in a month, where it differed from the plan. A second record for
 * the same month supersedes the first, and both stay. Correcting the past isn't news about the work, so it doesn't
 * reset the item's age: a stale item mustn't look fresh because last month's figures were tidied.
 */
export function recordActual(ctx: ServiceContext, input: { personId: string; workItemId: string; month: string; mfte: number; note?: string; today: string }): void {
  inTransaction(ctx, (tx) => {
    const month = startOfMonth(input.month);
    if (month > startOfMonth(input.today)) throw new DomainError(`${formatMonth(month)} hasn't happened yet, on ${formatCalendarDate(input.today)}. Use the plan for time ahead.`);
    if (!Number.isInteger(input.mfte) || input.mfte < 0) throw new DomainError("An amount can't be negative.");

    const who = tx.db.select({ name: person.name }).from(person).where(eq(person.id, input.personId)).get();
    const what = tx.db.select({ name: workItem.name }).from(workItem).where(eq(workItem.id, input.workItemId)).get();
    if (!who) throw new DomainError(`Person ${input.personId} not found`);
    if (!what) throw new DomainError(`Work item ${input.workItemId} not found`);

    const rows = tx.db
      .select()
      .from(actualConsumption)
      .where(and(eq(actualConsumption.personId, input.personId), eq(actualConsumption.workItemId, input.workItemId), eq(actualConsumption.month, month)))
      .all();
    const [standing] = standingCorrections(rows);
    const note = input.note ?? "";
    if (standing && standing.mfte === input.mfte && standing.note === note) return;

    const id = tx.newId();
    tx.db
      .insert(actualConsumption)
      .values({ id, personId: input.personId, workItemId: input.workItemId, month, mfte: input.mfte, note, supersedesId: standing?.id ?? null, createdAt: tx.now() })
      .run();
    logChange(tx, {
      entityType: "allocation",
      entityId: input.personId,
      workItemId: input.workItemId,
      action: standing ? "actual corrected" : "actual recorded",
      summary: `${who.name} really spent ${formatFte(input.mfte)} on "${what.name}" in ${formatMonth(month)}${note ? `: ${note}` : ""}`,
      isSignificant: false,
    });
  });
}
