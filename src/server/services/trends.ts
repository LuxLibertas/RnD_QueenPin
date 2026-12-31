import { desc, eq } from "drizzle-orm";
import { formatCalendarDate } from "@/domain/calendar-date";
import { computeTrendMetrics, isSnapshotDue, TREND_METRICS_VERSION } from "@/domain/trend-metrics";
import { trendSnapshot } from "@/server/db/schema";
import { getPortfolioSnapshot } from "@/server/queries/portfolio";
import { getSettings } from "@/server/queries/settings";
import { DomainError, inTransaction, type ServiceContext } from "./context";

/**
 * Freezes today's figures. It writes no change_event, unlike every other write: a snapshot changes nothing, only
 * records what's derived, and logging it would fill Activity with entries nobody chose (ADR 0007).
 */
export function takeSnapshot(ctx: ServiceContext, on: string): void {
  inTransaction(ctx, (tx) => {
    const snapshot = getPortfolioSnapshot(tx.db);
    if (snapshot.workItems.length === 0) throw new DomainError("There's no work to take a snapshot of yet.");
    if (tx.db.select({ id: trendSnapshot.id }).from(trendSnapshot).where(eq(trendSnapshot.takenOn, on)).get()) {
      throw new DomainError(`There's already a snapshot for ${formatCalendarDate(on)}. Each day has one, so it can't be overwritten.`);
    }
    const metrics = computeTrendMetrics(snapshot, on, getSettings(tx.db));
    tx.db.insert(trendSnapshot).values({ id: tx.newId(), takenOn: on, metricsVersion: TREND_METRICS_VERSION, payload: JSON.stringify(metrics), createdAt: tx.now(), origin: tx.origin }).run();
  });
}

export function latestSnapshotDate(ctx: ServiceContext): string | null {
  return ctx.db.select({ takenOn: trendSnapshot.takenOn }).from(trendSnapshot).orderBy(desc(trendSnapshot.takenOn)).limit(1).get()?.takenOn ?? null;
}

/** What opening the app does. Returns whether it took one. */
export function takeSnapshotIfDue(ctx: ServiceContext, today: string): boolean {
  return inTransaction(ctx, (tx) => {
    const hasWork = getPortfolioSnapshot(tx.db).workItems.length > 0;
    if (!isSnapshotDue(latestSnapshotDate(tx), today, getSettings(tx.db).snapshotIntervalDays, hasWork)) return false;
    takeSnapshot(tx, today);
    return true;
  });
}
