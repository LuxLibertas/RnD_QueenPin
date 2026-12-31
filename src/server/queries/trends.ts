import { asc, desc } from "drizzle-orm";
import { z } from "zod";
import { isSnapshotDue, type TrendMetrics, type TrendRecord } from "@/domain/trend-metrics";
import { OBJECTIVE_STATUSES, PRIORITIES, PROJECT_STATUSES, STRATEGIC_IMPORTANCE, WORK_ITEM_KINDS, type Priority, type StrategicImportance } from "@/domain/vocabulary";
import type { Db } from "@/server/db/client";
import { trendSnapshot, workItem } from "@/server/db/schema";
import { getSettings } from "./settings";

function recordOf<K extends string>(keys: readonly K[]) {
  return z.object(Object.fromEntries(keys.map((key) => [key, z.number()])) as Record<K, z.ZodNumber>);
}

/** A payload is a stored document, so it's checked on the way back in rather than trusted. */
const metricsV1 = z.object({
  kpis: z.object({
    activeObjectives: z.number(),
    activeProjects: z.number(),
    milestonesDueSoon: z.number(),
    gatesAwaitingDecision: z.number(),
    overdueMilestones: z.number(),
    teamUtilisationPercent: z.number().nullable(),
  }),
  flags: z.object({
    act: z.number(),
    watch: z.number(),
    byGroup: z.object({ schedule: z.number(), resources: z.number(), risks: z.number(), freshness: z.number() }),
  }),
  capacity: z.object({
    totalMfte: z.number(),
    byPriority: recordOf<Priority>(PRIORITIES),
    byImportance: recordOf<StrategicImportance>(STRATEGIC_IMPORTANCE),
  }),
  work: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      kind: z.enum(WORK_ITEM_KINDS),
      status: z.enum([...OBJECTIVE_STATUSES, ...PROJECT_STATUSES]),
      rating: z.string().nullable(),
      allocatedMfte: z.number(),
      requiredMfte: z.number().nullable(),
      slipDays: z.number().nullable(),
    }),
  ),
  people: z.array(z.object({ id: z.string(), name: z.string(), allocatedMfte: z.number(), utilisationPercent: z.number().nullable() })),
  thresholds: z.object({
    utilisationWindowDays: z.number(),
    overAllocationTolerancePercent: z.number(),
    staleAfterDays: z.number(),
    milestoneLookaheadDays: z.number(),
    gateLookaheadDays: z.number(),
    maxSimultaneousPriorities: z.number(),
    criticalRiskScore: z.number(),
  }),
}) satisfies z.ZodType<TrendMetrics>;

/** Oldest first. A payload that doesn't parse is corruption or a missed version, so it fails loudly. */
export function listTrendRecords(db: Db): TrendRecord[] {
  return db
    .select()
    .from(trendSnapshot)
    .orderBy(asc(trendSnapshot.takenOn))
    .all()
    .map((row) => {
      if (row.metricsVersion !== 1) throw new Error(`Snapshot of ${row.takenOn} has version ${row.metricsVersion}, which this version of the app can't read`);
      return { takenOn: row.takenOn, isByAi: row.origin === "ai", metrics: metricsV1.parse(JSON.parse(row.payload)) };
    });
}

/** Read on every page, so it only asks the two cheap questions it needs. */
export function isTrendSnapshotDue(db: Db, today: string): boolean {
  const latest = db.select({ takenOn: trendSnapshot.takenOn }).from(trendSnapshot).orderBy(desc(trendSnapshot.takenOn)).limit(1).get()?.takenOn ?? null;
  const hasWork = db.select({ id: workItem.id }).from(workItem).limit(1).get() !== undefined;
  return isSnapshotDue(latest, today, getSettings(db).snapshotIntervalDays, hasWork);
}
