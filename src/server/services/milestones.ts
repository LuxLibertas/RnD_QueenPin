import { eq } from "drizzle-orm";
import { formatCalendarDate as day } from "@/domain/calendar-date";
import type { MilestoneStatus } from "@/domain/vocabulary";
import { milestone, rebaseline } from "@/server/db/schema";
import { MILESTONE_STATUS_LABELS } from "@/ui/labels";
import { DomainError, inTransaction, logChange, type ServiceContext } from "./context";

export interface CreateMilestoneInput {
  workItemId: string;
  name: string;
  description?: string;
  ownerId?: string | null;
  /** Set when the milestone is committed; leave null while it's still tentative. */
  baselineDate?: string | null;
  forecastDate?: string | null;
  status?: Exclude<MilestoneStatus, "completed">;
  isCritical?: boolean;
}

function getMilestone(ctx: ServiceContext, id: string) {
  const row = ctx.db.select().from(milestone).where(eq(milestone.id, id)).get();
  if (!row) throw new DomainError(`Milestone ${id} not found`);
  return row;
}

export function createMilestone(ctx: ServiceContext, input: CreateMilestoneInput): string {
  return inTransaction(ctx, (tx) => {
    const id = tx.newId();
    tx.db
      .insert(milestone)
      .values({
        id,
        workItemId: input.workItemId,
        name: input.name,
        description: input.description ?? "",
        ownerId: input.ownerId ?? null,
        baselineDate: input.baselineDate ?? null,
        forecastDate: input.forecastDate ?? input.baselineDate ?? null,
        status: input.status ?? "not_started",
        isCritical: input.isCritical ? 1 : 0,
        createdAt: tx.now(),
      })
      .run();
    logChange(tx, {
      entityType: "milestone",
      entityId: id,
      workItemId: input.workItemId,
      action: "created",
      summary: `Added milestone "${input.name}"`,
    });
    return id;
  });
}

export function commitMilestoneBaseline(ctx: ServiceContext, id: string, baselineDate: string): void {
  inTransaction(ctx, (tx) => {
    const row = getMilestone(tx, id);
    if (row.baselineDate !== null) throw new DomainError("This milestone is already committed; re-baseline it instead");
    tx.db
      .update(milestone)
      .set({ baselineDate, forecastDate: row.forecastDate ?? baselineDate })
      .where(eq(milestone.id, id))
      .run();
    logChange(tx, {
      entityType: "milestone",
      entityId: id,
      workItemId: row.workItemId,
      action: "committed",
      summary: `Committed "${row.name}" with a baseline of ${day(baselineDate)}`,
    });
  });
}

/** The explicit, logged action that changes a baseline. The database refuses any other route. */
export function rebaselineMilestone(ctx: ServiceContext, id: string, newDate: string, reason: string): void {
  inTransaction(ctx, (tx) => {
    const row = getMilestone(tx, id);
    if (row.baselineDate === null) throw new DomainError("This milestone isn't committed yet, so it has no baseline to change");
    if (row.baselineDate === newDate) throw new DomainError("The new baseline is the same as the current one");
    if (reason.trim().length === 0) throw new DomainError("A re-baseline needs a reason");
    tx.db
      .insert(rebaseline)
      .values({
        id: tx.newId(),
        milestoneId: id,
        field: "date",
        oldDate: row.baselineDate,
        newDate,
        reason,
        createdAt: tx.now(),
      })
      .run();
    tx.db.update(milestone).set({ baselineDate: newDate }).where(eq(milestone.id, id)).run();
    logChange(tx, {
      entityType: "milestone",
      entityId: id,
      workItemId: row.workItemId,
      action: "rebaselined",
      summary: `Re-baselined "${row.name}" from ${day(row.baselineDate)} to ${day(newDate)}: ${reason}`,
    });
  });
}

/** Day-to-day slippage moves the forecast. The baseline stays put. */
export function moveMilestoneForecast(ctx: ServiceContext, id: string, forecastDate: string, why: string): void {
  inTransaction(ctx, (tx) => {
    const row = getMilestone(tx, id);
    tx.db.update(milestone).set({ forecastDate }).where(eq(milestone.id, id)).run();
    logChange(tx, {
      entityType: "milestone",
      entityId: id,
      workItemId: row.workItemId,
      action: "forecast_moved",
      summary: `Forecast for "${row.name}" moved from ${row.forecastDate ? day(row.forecastDate) : "no date"} to ${day(forecastDate)}: ${why}`,
    });
  });
}

export function setMilestoneStatus(
  ctx: ServiceContext,
  id: string,
  status: Exclude<MilestoneStatus, "completed">,
  why: string,
): void {
  inTransaction(ctx, (tx) => {
    const row = getMilestone(tx, id);
    tx.db.update(milestone).set({ status, actualDate: null }).where(eq(milestone.id, id)).run();
    logChange(tx, {
      entityType: "milestone",
      entityId: id,
      workItemId: row.workItemId,
      action: "status_changed",
      summary: `"${row.name}" is now ${MILESTONE_STATUS_LABELS[status].toLowerCase()}: ${why}`,
    });
  });
}

export function completeMilestone(ctx: ServiceContext, id: string, actualDate: string): void {
  inTransaction(ctx, (tx) => {
    const row = getMilestone(tx, id);
    tx.db.update(milestone).set({ status: "completed", actualDate }).where(eq(milestone.id, id)).run();
    logChange(tx, {
      entityType: "milestone",
      entityId: id,
      workItemId: row.workItemId,
      action: "completed",
      summary: `Completed "${row.name}" on ${day(actualDate)}`,
    });
  });
}

export interface MilestoneEdit {
  name: string;
  description: string;
  ownerId: string | null;
  isCritical: boolean;
}

/** Dates and status have their own actions, because each of those carries its own rules and log entry. */
export function updateMilestone(ctx: ServiceContext, id: string, edit: MilestoneEdit): void {
  inTransaction(ctx, (tx) => {
    const row = getMilestone(tx, id);
    tx.db
      .update(milestone)
      .set({ ...edit, isCritical: edit.isCritical ? 1 : 0 })
      .where(eq(milestone.id, id))
      .run();
    logChange(tx, {
      entityType: "milestone",
      entityId: id,
      workItemId: row.workItemId,
      action: "edited",
      summary: `Edited "${edit.name}"`,
      isSignificant: row.ownerId !== edit.ownerId || (row.isCritical === 1) !== edit.isCritical,
    });
  });
}

export function archiveMilestone(ctx: ServiceContext, id: string, why: string): void {
  inTransaction(ctx, (tx) => {
    const row = getMilestone(tx, id);
    tx.db.update(milestone).set({ archivedAt: tx.now() }).where(eq(milestone.id, id)).run();
    logChange(tx, { entityType: "milestone", entityId: id, workItemId: row.workItemId, action: "archived", summary: `Archived "${row.name}": ${why}` });
  });
}

export function unarchiveMilestone(ctx: ServiceContext, id: string): void {
  inTransaction(ctx, (tx) => {
    const row = getMilestone(tx, id);
    tx.db.update(milestone).set({ archivedAt: null }).where(eq(milestone.id, id)).run();
    logChange(tx, { entityType: "milestone", entityId: id, workItemId: row.workItemId, action: "unarchived", summary: `Brought "${row.name}" back from the archive` });
  });
}
