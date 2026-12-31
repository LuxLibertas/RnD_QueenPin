// Calendar dates are plain "YYYY-MM-DD" strings, stored and compared as text.
// JS Dates appear only inside these functions and always in UTC, so no timezone can shift a day.

export type CalendarDate = string;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;
const FIRST_YEAR = 1900;
const LAST_YEAR = 2999;

/** `Date.UTC` reads years 0 to 99 as 1900 to 1999, so the year is set on its own. */
function utcMs(year: number, monthIndex: number, day: number): number {
  return new Date(0).setUTCFullYear(year, monthIndex, day);
}

function toUtcMs(date: CalendarDate): number {
  const match = DATE_PATTERN.exec(date);
  if (!match) throw new Error(`Invalid calendar date: "${date}"`);
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const ms = utcMs(year, month - 1, day);
  const check = new Date(ms);
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    throw new Error(`Invalid calendar date: "${date}"`);
  }
  return ms;
}

function fromUtcMs(ms: number): CalendarDate {
  return new Date(ms).toISOString().slice(0, 10);
}

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "14 Nov 2026", straight from the stored text, so no timezone can shift the day. */
export function formatCalendarDate(date: CalendarDate): string {
  const [year, month, day] = date.split("-");
  return `${Number(day)} ${MONTH_NAMES[Number(month) - 1]} ${year}`;
}

/** What may be entered: a real date in a plausible year. The calculations below take any year, so an older mistake can't break a page. */
export function isCalendarDate(value: string): boolean {
  try {
    const year = new Date(toUtcMs(value)).getUTCFullYear();
    return year >= FIRST_YEAR && year <= LAST_YEAR;
  } catch {
    return false;
  }
}

export function addDays(date: CalendarDate, days: number): CalendarDate {
  return fromUtcMs(toUtcMs(date) + days * MS_PER_DAY);
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: CalendarDate, to: CalendarDate): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / MS_PER_DAY);
}

export function isWeekday(date: CalendarDate): boolean {
  const day = new Date(toUtcMs(date)).getUTCDay();
  return day !== 0 && day !== 6;
}

/** Local calendar date of an instant, so "today" matches the user's wall clock. */
export function localCalendarDate(instant: Date): CalendarDate {
  const year = String(instant.getFullYear()).padStart(4, "0");
  const month = String(instant.getMonth() + 1).padStart(2, "0");
  const day = String(instant.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function startOfMonth(date: CalendarDate): CalendarDate {
  toUtcMs(date);
  return `${date.slice(0, 7)}-01`;
}

/** The first day of the month `months` after the one `date` is in. */
export function addMonths(date: CalendarDate, months: number): CalendarDate {
  const utc = new Date(toUtcMs(date));
  return fromUtcMs(utcMs(utc.getUTCFullYear(), utc.getUTCMonth() + months, 1));
}

export function endOfMonth(date: CalendarDate): CalendarDate {
  return addDays(addMonths(date, 1), -1);
}

/** "Nov 2026". */
export function formatMonth(date: CalendarDate): string {
  const [year, month] = date.split("-");
  return `${MONTH_NAMES[Number(month) - 1]} ${year}`;
}

/** A date range; a null end means open-ended. Both ends are inclusive. */
export interface DateRange {
  start: CalendarDate;
  end: CalendarDate | null;
}

export function rangesOverlap(a: DateRange, b: DateRange): boolean {
  const aStartsAfterB = b.end !== null && a.start > b.end;
  const bStartsAfterA = a.end !== null && b.start > a.end;
  return !aStartsAfterB && !bStartsAfterA;
}

/** Weekdays in the overlap of two ranges. `window` must be closed so the count is finite. */
export function weekdaysInOverlap(range: DateRange, window: { start: CalendarDate; end: CalendarDate }): number {
  const start = range.start > window.start ? range.start : window.start;
  const end = range.end !== null && range.end < window.end ? range.end : window.end;
  if (start > end) return 0;
  let count = 0;
  for (let day = start; day <= end; day = addDays(day, 1)) {
    if (isWeekday(day)) count += 1;
  }
  return count;
}
