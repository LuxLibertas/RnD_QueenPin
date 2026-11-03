// The plan ahead, month by month. It reads the same allocation records and averages as the rest of the app.
import { addMonths, endOfMonth, startOfMonth, weekdaysInOverlap, type CalendarDate } from "./calendar-date";
import { allocationsOnCurrentWork, isCurrentWork, type PortfolioSnapshot, type WorkItemFacts } from "./portfolio";
import { workItemResources, type WorkItemResources } from "./resource-summary";
import type { AppSettings } from "./settings";
import { averageMfte, isOverCapacity, personLoad, type ClosedWindow, type PersonLoad } from "./utilisation";

export interface PlanningMonth extends ClosedWindow {
  /** The first of the month, which identifies it. */
  month: CalendarDate;
}

/**
 * The months ahead. The current one starts today, because what has passed isn't plan any more. A current month with
 * no weekdays left has nothing to average, so the months start from the next one.
 */
export function planningMonths(today: CalendarDate, count: number): PlanningMonth[] {
  const remainder = { start: today, end: endOfMonth(today) };
  const first = weekdaysInOverlap(remainder, remainder) === 0 ? 1 : 0;
  return Array.from({ length: count }, (_, index) => {
    const month = addMonths(startOfMonth(today), first + index);
    return { month, start: month < today ? today : month, end: endOfMonth(month) };
  });
}

export interface PlannedPeriod {
  start: CalendarDate;
  end: CalendarDate | null;
  mfte: number;
}

function isStillAhead(period: PlannedPeriod, today: CalendarDate): boolean {
  return period.end === null || period.end >= today;
}

function periodsOf<T extends PlannedPeriod>(rows: readonly T[], today: CalendarDate): PlannedPeriod[] {
  return rows
    .filter((row) => isStillAhead(row, today))
    .map(({ start, end, mfte }) => ({ start, end, mfte }))
    .sort((a, b) => a.start.localeCompare(b.start));
}

export interface PersonMonth {
  load: PersonLoad;
  isOverCapacity: boolean;
}

export interface PersonWorkRow {
  workItemId: string;
  name: string;
  kind: WorkItemFacts["kind"];
  /** Average per weekday, one for each month. */
  months: number[];
  periods: PlannedPeriod[];
}

export interface PersonTimelineRow {
  id: string;
  name: string;
  months: PersonMonth[];
  work: PersonWorkRow[];
}

export interface WorkTimelineRow {
  id: string;
  name: string;
  kind: WorkItemFacts["kind"];
  months: WorkItemResources[];
  /** General requirements only: skill-specific ones say who the work needs, and are set elsewhere. */
  requirementPeriods: PlannedPeriod[];
}

export interface AllocationTimeline {
  months: PlanningMonth[];
  people: PersonTimelineRow[];
  work: WorkTimelineRow[];
}

export function allocationTimeline(snapshot: PortfolioSnapshot, today: CalendarDate, settings: AppSettings): AllocationTimeline {
  const months = planningMonths(today, settings.planningHorizonMonths);
  const counted = allocationsOnCurrentWork(snapshot);
  const current = snapshot.workItems.filter(isCurrentWork).sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));

  const people = snapshot.people.map((person): PersonTimelineRow => {
    const own = counted.filter((row) => row.personId === person.id);
    const unavailability = snapshot.unavailability.filter((row) => row.personId === person.id);
    return {
      id: person.id,
      name: person.name,
      months: months.map((window) => {
        const load = personLoad(person.capacityMfte, own, unavailability, window);
        return { load, isOverCapacity: isOverCapacity(load, settings.overAllocationTolerancePercent) };
      }),
      work: current
        .map((item): PersonWorkRow => {
          const rows = own.filter((row) => row.workItemId === item.id);
          return { workItemId: item.id, name: item.name, kind: item.kind, months: months.map((window) => averageMfte(rows, window)), periods: periodsOf(rows, today) };
        })
        .filter((row) => row.periods.length > 0),
    };
  });

  const work = current.map((item): WorkTimelineRow => {
    const allocations = snapshot.allocations.filter((row) => row.workItemId === item.id);
    const requirements = snapshot.requirements.filter((row) => row.workItemId === item.id);
    return {
      id: item.id,
      name: item.name,
      kind: item.kind,
      months: months.map((window) => workItemResources(allocations, requirements, window)),
      requirementPeriods: periodsOf(
        requirements.filter((row) => row.skillId === null),
        today,
      ),
    };
  });

  return { months, people, work };
}
