import { daysBetween, type CalendarDate } from "./calendar-date";
import { daysLate, type MilestoneDates } from "./milestone-status";

export interface ProjectDates {
  baselineEndDate: CalendarDate | null;
  forecastEndDate: CalendarDate | null;
  actualEndDate: CalendarDate | null;
}

export type SchedulePosition =
  | { basis: "critical_milestones"; slipDays: number; milestoneCount: number }
  | { basis: "end_date"; slipDays: number }
  | { basis: "not_set" };

/**
 * Where a project stands against plan, never a count of milestones done (brief 6.8): the worst slip among
 * unfinished critical milestones. With none of those, the forecast end date against the baseline end date.
 */
export function schedulePosition(
  project: ProjectDates,
  milestones: readonly (MilestoneDates & { isCritical: boolean })[],
  today: CalendarDate,
): SchedulePosition {
  const unfinishedCritical = milestones.filter((milestone) => milestone.isCritical && milestone.status !== "completed" && milestone.baselineDate !== null);
  if (unfinishedCritical.length > 0) {
    const slipDays = Math.max(...unfinishedCritical.map((milestone) => daysLate(milestone, today)));
    return { basis: "critical_milestones", slipDays, milestoneCount: unfinishedCritical.length };
  }
  const compared = project.actualEndDate ?? project.forecastEndDate;
  if (project.baselineEndDate !== null && compared !== null) {
    return { basis: "end_date", slipDays: daysBetween(project.baselineEndDate, compared) };
  }
  return { basis: "not_set" };
}
