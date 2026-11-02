import { daysBetween, type CalendarDate } from "./calendar-date";
import type { MilestoneStatus } from "./vocabulary";

export interface MilestoneDates {
  status: MilestoneStatus;
  baselineDate: CalendarDate | null;
  forecastDate: CalendarDate | null;
  actualDate: CalendarDate | null;
}

/** The date a milestone is expected on now: what actually happened, else the forecast, else the baseline. */
export function effectiveDate(milestone: MilestoneDates): CalendarDate | null {
  return milestone.actualDate ?? milestone.forecastDate ?? milestone.baselineDate;
}

export function isOverdue(milestone: MilestoneDates, today: CalendarDate): boolean {
  if (milestone.status === "completed") return false;
  const date = effectiveDate(milestone);
  return date !== null && date < today;
}

export function isDueWithin(milestone: MilestoneDates, today: CalendarDate, days: number): boolean {
  if (milestone.status === "completed") return false;
  const date = effectiveDate(milestone);
  if (date === null || date < today) return false;
  return daysBetween(today, date) <= days;
}

/** Actual or forecast against baseline, in days. Positive is later. Null for an uncommitted milestone. */
export function varianceDays(milestone: MilestoneDates): number | null {
  const compared = milestone.actualDate ?? milestone.forecastDate;
  if (milestone.baselineDate === null || compared === null) return null;
  return daysBetween(milestone.baselineDate, compared);
}

/**
 * How late an unfinished milestone is. A forecast already in the past can't be what will happen,
 * so lateness runs to today in that case. An uncommitted milestone is measured from its forecast.
 */
export function daysLate(milestone: MilestoneDates, today: CalendarDate): number {
  if (milestone.status === "completed") return 0;
  const reference = milestone.baselineDate ?? milestone.forecastDate;
  const expected = milestone.forecastDate ?? milestone.baselineDate;
  if (reference === null || expected === null) return 0;
  const realistic = expected < today ? today : expected;
  return Math.max(0, daysBetween(reference, realistic));
}

/** Derived, never stored: a milestone can be In progress and Delayed at once (ADR 0004). */
export function isDelayed(milestone: MilestoneDates, today: CalendarDate): boolean {
  return daysLate(milestone, today) > 0;
}
