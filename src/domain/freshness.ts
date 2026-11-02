import { daysBetween, localCalendarDate, type CalendarDate } from "./calendar-date";

/** Whole days since an instant, by the user's calendar. Null if it never happened. */
export function ageInDays(isoTimestamp: string | null, today: CalendarDate): number | null {
  if (isoTimestamp === null) return null;
  return Math.max(0, daysBetween(localCalendarDate(new Date(isoTimestamp)), today));
}

/** An item with no recorded update is stale: nothing shows it's being looked after. */
export function isStale(lastUpdatedAt: string | null, today: CalendarDate, staleAfterDays: number): boolean {
  const age = ageInDays(lastUpdatedAt, today);
  return age === null || age > staleAfterDays;
}
