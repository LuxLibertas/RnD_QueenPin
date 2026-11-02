import { addDays, isWeekday, type CalendarDate } from "./calendar-date";
import type { ClosedWindow, MfteRange } from "./utilisation";
import { averageMfte } from "./utilisation";

export interface RequirementRange extends MfteRange {
  /** Set when the need is for a particular skill. */
  skillId: string | null;
}

function covers(range: MfteRange, day: CalendarDate): boolean {
  return range.start <= day && (range.end === null || range.end >= day);
}

/**
 * Capacity an item needs, as an average per weekday. A skill requirement says who the work needs, not extra
 * work on top, so it counts within the general requirement: each day takes the larger of the two totals.
 * Null when the item has no requirement at all, which is different from needing nothing.
 */
export function requiredMfte(requirements: readonly RequirementRange[], window: ClosedWindow): number | null {
  if (requirements.length === 0) return null;
  const days: CalendarDate[] = [];
  for (let day = window.start; day <= window.end; day = addDays(day, 1)) {
    if (isWeekday(day)) days.push(day);
  }
  if (days.length === 0) return 0;
  const total = days.reduce((sum, day) => {
    const active = requirements.filter((requirement) => covers(requirement, day));
    const general = active.filter((requirement) => requirement.skillId === null).reduce((subtotal, requirement) => subtotal + requirement.mfte, 0);
    const skills = active.filter((requirement) => requirement.skillId !== null).reduce((subtotal, requirement) => subtotal + requirement.mfte, 0);
    return sum + Math.max(general, skills);
  }, 0);
  return total / days.length;
}

export interface WorkItemResources {
  allocatedMfte: number;
  requiredMfte: number | null;
  peopleCount: number;
  isUnderResourced: boolean;
}

export function workItemResources(
  allocations: readonly (MfteRange & { personId: string })[],
  requirements: readonly RequirementRange[],
  window: ClosedWindow,
): WorkItemResources {
  const allocatedMfte = averageMfte(allocations, window);
  const required = requiredMfte(requirements, window);
  const people = new Set(allocations.filter((allocation) => averageMfte([allocation], window) > 0).map((allocation) => allocation.personId));
  return {
    allocatedMfte,
    requiredMfte: required,
    peopleCount: people.size,
    isUnderResourced: required !== null && allocatedMfte < required,
  };
}
