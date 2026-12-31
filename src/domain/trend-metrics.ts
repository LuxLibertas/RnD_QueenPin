// What a trend snapshot records, and how to read a run of them (ADR 0007). Each one is frozen as it stood, names
// included, so renaming something or changing a threshold later can't rewrite what was true then.
import { buildAttention, type AttentionGroup } from "./attention";
import { daysBetween, type CalendarDate } from "./calendar-date";
import { capacityMix, type CapacityMix } from "./capacity-mix";
import { computeKpis, type Kpis } from "./kpis";
import { buildPortfolioRows, personLoads, type PortfolioRow, type PortfolioSnapshot, type WorkItemFacts } from "./portfolio";
import type { AppSettings } from "./settings";
import { nextDaysWindow } from "./utilisation";

/** Raise this when the shape changes, and teach the reader the old shape: snapshots are never rewritten. */
export const TREND_METRICS_VERSION = 1;

export type TrendThresholds = Pick<AppSettings, "utilisationWindowDays" | "overAllocationTolerancePercent" | "staleAfterDays" | "milestoneLookaheadDays" | "gateLookaheadDays" | "maxSimultaneousPriorities" | "criticalRiskScore">;

export interface TrendWorkRow {
  id: string;
  name: string;
  kind: WorkItemFacts["kind"];
  status: WorkItemFacts["status"];
  /** Health on a project, confidence on an objective. */
  rating: string | null;
  allocatedMfte: number;
  requiredMfte: number | null;
  /** Only projects have a schedule position, and only once there are dates to compare. */
  slipDays: number | null;
}

export interface TrendPersonRow {
  id: string;
  name: string;
  allocatedMfte: number;
  utilisationPercent: number | null;
}

export interface TrendMetrics {
  kpis: Kpis;
  flags: { act: number; watch: number; byGroup: Readonly<Record<AttentionGroup, number>> };
  capacity: CapacityMix;
  work: TrendWorkRow[];
  people: TrendPersonRow[];
  thresholds: TrendThresholds;
}

function workRow(row: PortfolioRow): TrendWorkRow {
  const progress = row.progress;
  const signal = progress.kind === "project" ? progress.health : progress.confidence;
  const schedule = progress.kind === "project" ? progress.schedule : null;
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    status: row.status,
    rating: signal?.rating ?? null,
    allocatedMfte: row.resources.allocatedMfte,
    requiredMfte: row.resources.requiredMfte,
    slipDays: schedule === null || schedule.basis === "not_set" ? null : schedule.slipDays,
  };
}

export function computeTrendMetrics(snapshot: PortfolioSnapshot, today: CalendarDate, settings: AppSettings): TrendMetrics {
  const attention = buildAttention(snapshot, today, settings);
  const all = Object.values(attention).flat();
  const { objectives, projects } = buildPortfolioRows(snapshot, today, settings);
  const loads = personLoads(snapshot, today, settings);
  return {
    kpis: computeKpis(snapshot, today, settings),
    flags: {
      act: all.filter((item) => item.severity === "act").length,
      watch: all.filter((item) => item.severity === "watch").length,
      byGroup: { schedule: attention.schedule.length, resources: attention.resources.length, risks: attention.risks.length, freshness: attention.freshness.length },
    },
    capacity: capacityMix(snapshot, nextDaysWindow(today, settings.utilisationWindowDays)),
    work: [...objectives, ...projects].map(workRow),
    people: snapshot.people.map((person) => {
      const load = loads.get(person.id);
      return { id: person.id, name: person.name, allocatedMfte: load?.allocatedMfte ?? 0, utilisationPercent: load?.utilisationPercent ?? null };
    }),
    thresholds: {
      utilisationWindowDays: settings.utilisationWindowDays,
      overAllocationTolerancePercent: settings.overAllocationTolerancePercent,
      staleAfterDays: settings.staleAfterDays,
      milestoneLookaheadDays: settings.milestoneLookaheadDays,
      gateLookaheadDays: settings.gateLookaheadDays,
      maxSimultaneousPriorities: settings.maxSimultaneousPriorities,
      criticalRiskScore: settings.criticalRiskScore,
    },
  };
}

/** An empty portfolio has nothing to record, and a snapshot of it would stop an import, which needs an empty database. */
export function isSnapshotDue(latestTakenOn: CalendarDate | null, today: CalendarDate, intervalDays: number, hasWork: boolean): boolean {
  if (!hasWork) return false;
  return latestTakenOn === null || daysBetween(latestTakenOn, today) >= intervalDays;
}

export interface TrendRecord {
  takenOn: CalendarDate;
  /** Taken by an AI through the MCP extension, rather than by opening the app. */
  isByAi: boolean;
  metrics: TrendMetrics;
}

export interface TrendPoint {
  date: CalendarDate;
  /** Null where there was nothing to measure, which the chart shows as a gap rather than a zero. */
  value: number | null;
}

/** One figure across the snapshots, oldest first. */
export function trendSeries(records: readonly TrendRecord[], read: (metrics: TrendMetrics) => number | null): TrendPoint[] {
  return [...records].sort((a, b) => a.takenOn.localeCompare(b.takenOn)).map((record) => ({ date: record.takenOn, value: read(record.metrics) }));
}

/** The top of a chart's scale: a round number at or above the largest value, and never zero. */
export function niceMax(values: readonly (number | null)[]): number {
  const largest = Math.max(0, ...values.filter((value): value is number => value !== null));
  if (largest <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(largest));
  const step = [1, 1.5, 2, 2.5, 5, 10].find((candidate) => candidate * magnitude >= largest) ?? 10;
  return step * magnitude;
}

/** The snapshot dates where the thresholds differ from the one before, because figures either side aren't strictly comparable. */
export function thresholdChanges(records: readonly TrendRecord[]): CalendarDate[] {
  const ordered = [...records].sort((a, b) => a.takenOn.localeCompare(b.takenOn));
  return ordered.filter((record, index) => {
    const previous = ordered[index - 1];
    return previous !== undefined && JSON.stringify(previous.metrics.thresholds) !== JSON.stringify(record.metrics.thresholds);
  }).map((record) => record.takenOn);
}

export interface WorkTrend {
  id: string;
  name: string;
  kind: WorkItemFacts["kind"];
  /** Null when it wasn't in the earliest snapshot, such as work begun since. */
  first: TrendWorkRow | null;
  /** Null when it has since finished, stopped or been archived, so it left the latest snapshot. */
  latest: TrendWorkRow | null;
}

/** Each piece of work, then and now, using its latest name. */
export function workTrends(records: readonly TrendRecord[]): WorkTrend[] {
  const ordered = [...records].sort((a, b) => a.takenOn.localeCompare(b.takenOn));
  const first = ordered[0]?.metrics.work ?? [];
  const latest = ordered.at(-1)?.metrics.work ?? [];
  const ids = new Set([...first, ...latest].map((row) => row.id));
  return [...ids]
    .map((id): WorkTrend => {
      const then = first.find((row) => row.id === id) ?? null;
      const now = latest.find((row) => row.id === id) ?? null;
      const shown = (now ?? then) as TrendWorkRow;
      return { id, name: shown.name, kind: shown.kind, first: then, latest: now };
    })
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
}
