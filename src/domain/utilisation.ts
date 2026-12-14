import { addDays, isWeekday, type CalendarDate, type DateRange } from "./calendar-date";
import { utilisationPercent } from "./capacity";

export interface ClosedWindow {
  start: CalendarDate;
  end: CalendarDate;
}

export function nextDaysWindow(today: CalendarDate, days: number): ClosedWindow {
  return { start: today, end: addDays(today, days - 1) };
}

export interface MfteRange extends DateRange {
  mfte: number;
}

export interface UnavailabilityRange extends DateRange {
  capacityLostPermille: number;
}

function covers(range: DateRange, day: CalendarDate): boolean {
  return range.start <= day && (range.end === null || range.end >= day);
}

function weekdaysIn(window: ClosedWindow): CalendarDate[] {
  const days: CalendarDate[] = [];
  for (let day = window.start; day <= window.end; day = addDays(day, 1)) {
    if (isWeekday(day)) days.push(day);
  }
  return days;
}

/** Capacity left on a day. Overlapping periods add up, but can't take away more than everything. */
export function effectiveCapacityOnDay(capacityMfte: number, unavailability: readonly UnavailabilityRange[], day: CalendarDate): number {
  const lost = unavailability.filter((range) => covers(range, day)).reduce((total, range) => total + range.capacityLostPermille, 0);
  return (capacityMfte * (1000 - Math.min(lost, 1000))) / 1000;
}

function sumOnDay(ranges: readonly MfteRange[], day: CalendarDate): number {
  return ranges.filter((range) => covers(range, day)).reduce((total, range) => total + range.mfte, 0);
}

/** mFTE summed over every weekday in a window, and how many weekdays it has. Integers, so exact sums stay exact. */
export function weekdayMfteTotal(ranges: readonly MfteRange[], window: ClosedWindow): { mfteDays: number; weekdays: number } {
  const days = weekdaysIn(window);
  return { mfteDays: days.reduce((total, day) => total + sumOnDay(ranges, day), 0), weekdays: days.length };
}

/** Average mFTE per weekday across a window. Zero for a window with no weekdays. */
export function averageMfte(ranges: readonly MfteRange[], window: ClosedWindow): number {
  const { mfteDays, weekdays } = weekdayMfteTotal(ranges, window);
  return weekdays === 0 ? 0 : mfteDays / weekdays;
}

export interface PersonLoad {
  capacityMfte: number;
  /** Average per weekday in the window. */
  allocatedMfte: number;
  /** Average per weekday in the window, after leave and other unavailability. */
  effectiveCapacityMfte: number;
  /** Null when there's no capacity to measure against, such as someone on leave all window. */
  utilisationPercent: number | null;
}

/** `allocations` must be real-plan rows: a what-if scenario isn't the plan. */
export function personLoad(
  capacityMfte: number,
  allocations: readonly MfteRange[],
  unavailability: readonly UnavailabilityRange[],
  window: ClosedWindow,
): PersonLoad {
  const days = weekdaysIn(window);
  if (days.length === 0) {
    return { capacityMfte, allocatedMfte: 0, effectiveCapacityMfte: 0, utilisationPercent: null };
  }
  const allocated = days.reduce((total, day) => total + sumOnDay(allocations, day), 0) / days.length;
  const effective = days.reduce((total, day) => total + effectiveCapacityOnDay(capacityMfte, unavailability, day), 0) / days.length;
  return {
    capacityMfte,
    allocatedMfte: allocated,
    effectiveCapacityMfte: effective,
    utilisationPercent: utilisationPercent(allocated, effective),
  };
}

/** Work with no capacity at all to do it in counts as over, however much work it is. */
export function isOverCapacity(load: Pick<PersonLoad, "allocatedMfte" | "utilisationPercent">, tolerancePercent: number): boolean {
  return load.utilisationPercent === null ? load.allocatedMfte > 0 : load.utilisationPercent > 100 + tolerancePercent;
}

export function teamUtilisationPercent(loads: readonly PersonLoad[]): number | null {
  const allocated = loads.reduce((total, load) => total + load.allocatedMfte, 0);
  const effective = loads.reduce((total, load) => total + load.effectiveCapacityMfte, 0);
  return utilisationPercent(allocated, effective);
}
