// What changed since a moment, split into what the AI did and what people did. It makes handing over in either
// direction one question.
import { count, eq, gte } from "drizzle-orm";
import { z } from "zod";
import { addDays, isCalendarDate } from "@/domain/calendar-date";
import { changeEvent } from "@/server/db/schema";
import { getActivity, type ActivityEntry } from "@/server/queries/register";
import { isFinanceEntity } from "../finance-switch.mts";
import { checkFilter, page, paging, readTool, ToolInputError, WORK } from "./shared.mts";
import { changedBy, historyView, localTime, refView } from "./views.mts";

/** A day starts at midnight on this computer's clock, like every other date in QueenPin. */
export function startingFrom(since: string): Date {
  const match = /^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?$/.exec(since);
  const start = match !== null && isCalendarDate(match[1] as string) ? new Date(`${match[1]}T${match[2] ?? "00:00"}:00`) : null;
  if (start === null || Number.isNaN(start.getTime())) throw new ToolInputError('"since" must be a date such as 2026-12-30, or a date and time such as 2026-12-30 14:05.');
  return start;
}

const typeName = (entityType: string) => ({ hypothesis: "approach", cost_line: "cost line", cost_rate: "cost rate" })[entityType] ?? entityType;

export const getChanges = readTool({
  name: "get_changes",
  title: "What changed",
  description:
    "What changed in the portfolio since a date or time, newest first, with changes made by AI kept apart from those made by people. Use it to catch up after a break, or to see what an earlier session did. Trend snapshots and backups leave no entry here.",
  input: z.strictObject({
    since: z.string().optional().describe('Local date or time: "2026-12-30" or "2026-12-30 14:05". Default: seven days ago'),
    by: z.enum(["AI", "person"]).optional().describe("Only changes made by one of them"),
    itemId: z.string().optional().describe("Only this item, and for an objective or project, records that belong to it"),
    ...paging(40),
  }),
  withheld: "changes to costs, rates and budgets are left out.",
  run: ({ db, today, config }, { since, by, itemId, ...paged }) => {
    // Risks, evidence and the like aren't in the search index, but each has an entry here from when it was added.
    const hasEntry = itemId !== undefined && db.select({ id: changeEvent.id }).from(changeEvent).where(eq(changeEvent.entityId, itemId)).limit(1).get() !== undefined;
    if (!hasEntry) checkFilter(db, itemId, [...WORK, "Milestone", "Gate", "Person"], { hasArchived: true });
    const from = startingFrom(since ?? addDays(today, -7));
    const newer = db.select({ total: count() }).from(changeEvent).where(gte(changeEvent.occurredAt, from.toISOString())).get()?.total ?? 0;
    // The activity list is newest first, so its first entries are exactly the ones since then.
    const entries = (newer === 0 ? [] : getActivity(db, newer).entries)
      .filter((entry) => config.includeFinance || !isFinanceEntity(entry.entityType))
      .filter((entry) => itemId === undefined || entry.entityId === itemId || entry.workItem?.id === itemId);
    const madeBy = (who: "AI" | "person") => entries.filter((entry) => changedBy(entry) === who);
    const view = (entry: ActivityEntry) => ({ ...historyView(entry), about: { type: typeName(entry.entityType), id: entry.entityId }, workItem: entry.workItem === null ? null : refView(entry.workItem) });
    return { since: localTime(from.toISOString()), madeByAI: madeBy("AI").length, madeByPeople: madeBy("person").length, ...page((by === undefined ? entries : madeBy(by)).map(view), paged) };
  },
});
