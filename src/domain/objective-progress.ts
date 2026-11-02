import type { CalendarDate } from "./calendar-date";

export interface Measurement {
  value: number;
  measuredOn: CalendarDate;
  createdAt: string;
}

export interface CriterionFacts {
  id: string;
  metric: string;
  unit: string;
  baselineValue: number | null;
  targetValue: number | null;
  measurements: readonly Measurement[];
  /** Target in each objective version that had this criterion, oldest first. */
  targetHistory: readonly (number | null)[];
}

export type Trend = "towards" | "away" | "flat";

export interface CriterionProgress {
  id: string;
  metric: string;
  unit: string;
  baselineValue: number | null;
  targetValue: number | null;
  currentValue: number | null;
  measuredOn: CalendarDate | null;
  /**
   * How far from baseline to target, where 1 is the target. Works for targets that go down. Not clamped:
   * going backwards is below 0 and overshooting is above 1. Null if it can't be worked out.
   */
  fraction: number | null;
  /** Direction of the latest change. Null with fewer than two measurements, or no numeric target. */
  trend: Trend | null;
  targetMoved: boolean;
  history: readonly Measurement[];
}

function chronological(measurements: readonly Measurement[]): Measurement[] {
  return [...measurements].sort((a, b) => a.measuredOn.localeCompare(b.measuredOn) || a.createdAt.localeCompare(b.createdAt));
}

function trendOf(history: readonly Measurement[], targetValue: number | null, baselineValue: number | null): Trend | null {
  const latest = history.at(-1);
  const previous = history.at(-2);
  if (latest === undefined || previous === undefined || targetValue === null) return null;
  if (latest.value === previous.value) return "flat";
  const movedUp = latest.value > previous.value;
  // Which way counts as better comes from baseline to target, or failing that from the earlier value.
  const targetIsUp = baselineValue !== null && baselineValue !== targetValue ? targetValue > baselineValue : targetValue > previous.value;
  return movedUp === targetIsUp ? "towards" : "away";
}

export function criterionProgress(criterion: CriterionFacts): CriterionProgress {
  const history = chronological(criterion.measurements);
  const current = history.at(-1) ?? null;
  const { baselineValue, targetValue } = criterion;
  const distinctTargets = new Set(criterion.targetHistory);

  let fraction: number | null = null;
  if (current !== null && baselineValue !== null && targetValue !== null && baselineValue !== targetValue) {
    fraction = (current.value - baselineValue) / (targetValue - baselineValue);
  }

  return {
    id: criterion.id,
    metric: criterion.metric,
    unit: criterion.unit,
    baselineValue,
    targetValue,
    currentValue: current?.value ?? null,
    measuredOn: current?.measuredOn ?? null,
    fraction,
    trend: trendOf(history, targetValue, baselineValue),
    targetMoved: distinctTargets.size > 1,
    history,
  };
}

export interface ObjectiveProgress {
  criteria: CriterionProgress[];
  /** The criterion furthest from target. There's deliberately no overall figure: unlike criteria don't average. */
  furthestFromTarget: CriterionProgress | null;
  unmeasuredCount: number;
  anyTargetMoved: boolean;
}

export function objectiveProgress(criteria: readonly CriterionFacts[]): ObjectiveProgress {
  const progress = criteria.map(criterionProgress);
  const measurable = progress.filter((criterion) => criterion.fraction !== null);
  const furthest = measurable.reduce<CriterionProgress | null>(
    (lowest, criterion) => (lowest === null || (criterion.fraction as number) < (lowest.fraction as number) ? criterion : lowest),
    null,
  );
  return {
    criteria: progress,
    furthestFromTarget: furthest,
    unmeasuredCount: progress.filter((criterion) => criterion.targetValue !== null && criterion.currentValue === null).length,
    anyTargetMoved: progress.some((criterion) => criterion.targetMoved),
  };
}
