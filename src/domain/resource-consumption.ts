// Planned against actual, month by month (ADR 0008). Actual is only ever known where someone corrected it, so every
// figure says which it is: a month with no correction went as planned as far as anyone has said, not as measured.
import { addMonths, endOfMonth, startOfMonth, weekdaysInOverlap, type CalendarDate } from "./calendar-date";
import { requiredMfte, type RequirementRange } from "./resource-summary";
import { averageMfte, type ClosedWindow, type MfteRange } from "./utilisation";
import type { WorkItemKind } from "./vocabulary";

export interface ActualCorrection {
  id: string;
  personId: string;
  workItemId: string;
  month: CalendarDate;
  mfte: number;
  note: string;
  supersedesId: string | null;
}

export interface ConsumptionFacts {
  people: readonly { id: string; name: string; isArchived: boolean }[];
  /** Everything, archived and stopped work included: time spent on it was still spent. */
  workItems: readonly { id: string; name: string; kind: WorkItemKind; isArchived: boolean; isCurrent: boolean }[];
  /** Real plan only. */
  allocations: readonly (MfteRange & { personId: string; workItemId: string })[];
  requirements: readonly (RequirementRange & { workItemId: string })[];
  corrections: readonly ActualCorrection[];
}

export interface ConsumptionMonth extends ClosedWindow {
  /** The first of the month, which identifies it. */
  month: CalendarDate;
}

/**
 * The months looked back over, oldest first, ending with this one. This month stops at today, because the rest of it
 * hasn't happened. If it has no weekdays yet, there's nothing to average, so it's left out.
 */
export function consumptionMonths(today: CalendarDate, count: number): ConsumptionMonth[] {
  const months: ConsumptionMonth[] = [];
  for (let back = count - 1; back >= 0; back -= 1) {
    const month = addMonths(startOfMonth(today), -back);
    const end = back === 0 ? today : endOfMonth(month);
    if (weekdaysInOverlap({ start: month, end }, { start: month, end }) > 0) months.push({ month, start: month, end });
  }
  return months;
}

/** The record standing for each person, work item and month: the one nothing has superseded. */
export function standingCorrections(corrections: readonly ActualCorrection[]): ActualCorrection[] {
  const superseded = new Set(corrections.map((row) => row.supersedesId));
  return corrections.filter((row) => !superseded.has(row.id));
}

export interface PersonMonthConsumption {
  plannedMfte: number;
  actualMfte: number;
  isCorrected: boolean;
  note: string;
}

export interface PersonConsumption {
  personId: string;
  personName: string;
  isPersonArchived: boolean;
  months: PersonMonthConsumption[];
}

export interface WorkMonthConsumption {
  requiredMfte: number | null;
  plannedMfte: number;
  actualMfte: number;
  isCorrected: boolean;
}

export interface WorkConsumption {
  id: string;
  name: string;
  kind: WorkItemKind;
  isArchived: boolean;
  isCurrent: boolean;
  months: WorkMonthConsumption[];
  people: PersonConsumption[];
}

export interface ResourceConsumption {
  months: ConsumptionMonth[];
  work: WorkConsumption[];
}

function hasAny(person: PersonConsumption): boolean {
  return person.months.some((month) => month.plannedMfte > 0 || month.isCorrected);
}

export function resourceConsumption(facts: ConsumptionFacts, today: CalendarDate, monthCount: number): ResourceConsumption {
  const months = consumptionMonths(today, monthCount);
  const standing = standingCorrections(facts.corrections);

  const work = facts.workItems
    .map((item): WorkConsumption => {
      const allocations = facts.allocations.filter((row) => row.workItemId === item.id);
      const requirements = facts.requirements.filter((row) => row.workItemId === item.id);
      const people = facts.people
        .map((person): PersonConsumption => ({
          personId: person.id,
          personName: person.name,
          isPersonArchived: person.isArchived,
          months: months.map((window): PersonMonthConsumption => {
            const plannedMfte = averageMfte(
              allocations.filter((row) => row.personId === person.id),
              window,
            );
            const correction = standing.find((row) => row.personId === person.id && row.workItemId === item.id && row.month === window.month);
            return { plannedMfte, actualMfte: correction?.mfte ?? plannedMfte, isCorrected: correction !== undefined, note: correction?.note ?? "" };
          }),
        }))
        .filter(hasAny)
        .sort((a, b) => a.personName.localeCompare(b.personName));
      return {
        id: item.id,
        name: item.name,
        kind: item.kind,
        isArchived: item.isArchived,
        isCurrent: item.isCurrent,
        people,
        months: months.map((window, index): WorkMonthConsumption => ({
          requiredMfte: requiredMfte(requirements, window),
          plannedMfte: people.reduce((total, person) => total + (person.months[index]?.plannedMfte ?? 0), 0),
          actualMfte: people.reduce((total, person) => total + (person.months[index]?.actualMfte ?? 0), 0),
          isCorrected: people.some((person) => person.months[index]?.isCorrected),
        })),
      };
    })
    .filter((item) => item.people.length > 0)
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));

  return { months, work };
}
