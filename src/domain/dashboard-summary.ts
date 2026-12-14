// The executive dashboard's summaries: each turns a list the app already builds into one figure that can be
// drawn, and keeps the list behind it so every mark can lead to the real items (ADR 0010).
import type { AttentionItem } from "./attention";
import { daysBetween, type CalendarDate } from "./calendar-date";
import type { DecisionNeeded } from "./decisions-needed";
import type { PersonFacts, PortfolioRow } from "./portfolio";
import { isOverCapacity, type PersonLoad } from "./utilisation";
import { CONFIDENCE_RATINGS, HEALTH_RATINGS, type ConfidenceRating, type HealthRating } from "./vocabulary";

export type HealthBand = HealthRating | "not_rated";
export type ConfidenceBand = ConfidenceRating | "not_rated";

export interface MixSegment<Band extends string> {
  band: Band;
  count: number;
}

/** Best first, so the bar always reads the same way round. */
const HEALTH_ORDER: readonly HealthBand[] = ["on_track", "at_risk", "off_track", "not_rated"];
const CONFIDENCE_ORDER: readonly ConfidenceBand[] = ["high", "medium", "low", "not_rated"];

function isHealthRating(value: string): value is HealthRating {
  return (HEALTH_RATINGS as readonly string[]).includes(value);
}

function isConfidenceRating(value: string): value is ConfidenceRating {
  return (CONFIDENCE_RATINGS as readonly string[]).includes(value);
}

/** A project's latest health signal, or "not_rated" when it has none. */
export function healthBandOf(row: PortfolioRow): HealthBand {
  if (row.progress.kind !== "project" || row.progress.health === null) return "not_rated";
  const rating = row.progress.health.rating;
  return isHealthRating(rating) ? rating : "not_rated";
}

/** An objective's latest confidence signal, or "not_rated" when it has none. */
export function confidenceBandOf(row: PortfolioRow): ConfidenceBand {
  if (row.progress.kind !== "objective" || row.progress.confidence === null) return "not_rated";
  const rating = row.progress.confidence.rating;
  return isConfidenceRating(rating) ? rating : "not_rated";
}

function mix<Band extends string>(rows: readonly PortfolioRow[], order: readonly Band[], bandOf: (row: PortfolioRow) => Band): MixSegment<Band>[] {
  return order.map((band) => ({ band, count: rows.filter((row) => bandOf(row) === band).length })).filter((segment) => segment.count > 0);
}

/** Projects by latest health, best first. Bands with nobody in them are left out. */
export function projectHealthMix(rows: readonly PortfolioRow[]): MixSegment<HealthBand>[] {
  return mix(
    rows.filter((row) => row.kind === "project"),
    HEALTH_ORDER,
    healthBandOf,
  );
}

/** Objectives by latest confidence, highest first. Bands with nobody in them are left out. */
export function objectiveConfidenceMix(rows: readonly PortfolioRow[]): MixSegment<ConfidenceBand>[] {
  return mix(
    rows.filter((row) => row.kind === "objective"),
    CONFIDENCE_ORDER,
    confidenceBandOf,
  );
}

export interface TeamLoadRow {
  personId: string;
  name: string;
  /** Null when the person has no capacity in the window, such as leave throughout. */
  utilisationPercent: number | null;
  isOverCapacity: boolean;
}

/** One row per person, the most loaded first, so the people to talk to are at the top. */
export function teamLoadRows(people: readonly PersonFacts[], loads: ReadonlyMap<string, PersonLoad>, tolerancePercent: number): TeamLoadRow[] {
  return people
    .map((person) => {
      const load = loads.get(person.id);
      return {
        personId: person.id,
        name: person.name,
        utilisationPercent: load?.utilisationPercent ?? null,
        isOverCapacity: load === undefined ? false : isOverCapacity(load, tolerancePercent),
      };
    })
    .sort((a, b) => Number(b.isOverCapacity) - Number(a.isOverCapacity) || (b.utilisationPercent ?? -1) - (a.utilisationPercent ?? -1) || a.name.localeCompare(b.name));
}

/** The top of the load chart's scale: at least 125%, so 100% never sits at the edge, and room for the most loaded. */
export function loadScaleMaxPercent(rows: readonly TeamLoadRow[]): number {
  const highest = Math.max(0, ...rows.map((row) => row.utilisationPercent ?? 0));
  return Math.max(125, Math.ceil(highest / 25) * 25);
}

export interface RunwayAxis {
  /** Days shown before today. Zero when nothing is overdue. */
  pastDays: number;
  /** Days shown after today. */
  aheadDays: number;
}

export interface RunwayMark {
  decision: DecisionNeeded;
  /** Days from today: negative is overdue. Null for a condition with no due date. */
  offsetDays: number | null;
  /** 0 is the axis start and 1 its end. Null when there's no date to place. */
  position: number | null;
  /** True when the date lies beyond the axis and is pinned to its edge. */
  isClipped: boolean;
}

export interface DecisionRunway {
  axis: RunwayAxis;
  marks: RunwayMark[];
}

/** The fewest overdue days the axis shows once anything is overdue, so an overdue mark isn't squeezed onto today. */
const MIN_PAST_DAYS = 7;

/**
 * Decisions on one time axis around today: the look-ahead after it, and the worst overdue item before it. The past
 * side takes no more room than the look-ahead, or a week if that is shorter, so a long-overdue item is pinned to the
 * edge instead of squashing everything else.
 */
export function decisionRunway(decisions: readonly DecisionNeeded[], today: CalendarDate, lookaheadDays: number): DecisionRunway {
  const aheadDays = Math.max(1, lookaheadDays);
  const offsets = decisions.map((decision) => (decision.date === null ? null : daysBetween(today, decision.date)));
  const worstOverdue = Math.max(0, ...offsets.map((offset) => (offset === null ? 0 : -offset)));
  const pastDays = worstOverdue === 0 ? 0 : Math.min(Math.max(worstOverdue, MIN_PAST_DAYS), Math.max(aheadDays, MIN_PAST_DAYS));
  const span = pastDays + aheadDays;

  const marks = decisions.map((decision, index): RunwayMark => {
    const offset = offsets[index] ?? null;
    if (offset === null) return { decision, offsetDays: null, position: null, isClipped: false };
    const clamped = Math.min(Math.max(offset, -pastDays), aheadDays);
    return { decision, offsetDays: offset, position: (clamped + pastDays) / span, isClipped: clamped !== offset };
  });
  return { axis: { pastDays, aheadDays }, marks };
}

/** Where today sits on the runway, from 0 to 1. */
export function runwayTodayPosition(axis: RunwayAxis): number {
  return axis.pastDays / (axis.pastDays + axis.aheadDays);
}

export interface SeverityCounts {
  act: number;
  watch: number;
}

export function severityCounts(items: readonly Pick<AttentionItem, "severity">[]): SeverityCounts {
  return {
    act: items.filter((item) => item.severity === "act").length,
    watch: items.filter((item) => item.severity === "watch").length,
  };
}
