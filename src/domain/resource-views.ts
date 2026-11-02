// The two resource views. Both read the same allocation records and averages as the rest of the app, so they can't disagree.
import type { CalendarDate } from "./calendar-date";
import { isCurrentWork, personLoads, portfolioRow, type PortfolioSnapshot, type WorkItemFacts } from "./portfolio";
import type { WorkItemResources } from "./resource-summary";
import type { AppSettings } from "./settings";
import { findSinglePointsOfFailure, type SolePerson } from "./single-point-of-failure";
import { averageMfte, nextDaysWindow, type PersonLoad } from "./utilisation";

export interface BarSegment {
  workItemId: string;
  name: string;
  kind: WorkItemFacts["kind"];
  mfte: number;
}

export interface PersonResourceRow {
  id: string;
  name: string;
  role: string;
  load: PersonLoad;
  /** Largest first. They add up to the load's allocated figure. */
  segments: BarSegment[];
  isOverCapacity: boolean;
}

/** Most stretched first. Someone with work but no capacity at all has the strongest claim to the top. */
function byUtilisation(a: PersonResourceRow, b: PersonResourceRow): number {
  const rank = (row: PersonResourceRow) => row.load.utilisationPercent ?? (row.load.allocatedMfte > 0 ? Number.POSITIVE_INFINITY : -1);
  return rank(b) - rank(a) || a.name.localeCompare(b.name);
}

export function personResourceRows(snapshot: PortfolioSnapshot, today: CalendarDate, settings: AppSettings): PersonResourceRow[] {
  const window = nextDaysWindow(today, settings.utilisationWindowDays);
  const loads = personLoads(snapshot, today, settings);
  const limit = 100 + settings.overAllocationTolerancePercent;
  return snapshot.people
    .map((person): PersonResourceRow => {
      const own = snapshot.allocations.filter((allocation) => allocation.personId === person.id);
      const segments = snapshot.workItems
        .map((item) => ({ workItemId: item.id, name: item.name, kind: item.kind, mfte: averageMfte(own.filter((allocation) => allocation.workItemId === item.id), window) }))
        .filter((segment) => segment.mfte > 0)
        .sort((a, b) => b.mfte - a.mfte || a.name.localeCompare(b.name));
      const load = loads.get(person.id) as PersonLoad;
      const isOverCapacity = load.utilisationPercent === null ? load.allocatedMfte > 0 : load.utilisationPercent > limit;
      return { id: person.id, name: person.name, role: person.role, load, segments, isOverCapacity };
    })
    .sort(byUtilisation);
}

/** One scale for every row, so bars compare across people: the longest allocation or capacity on the team. */
export function sharedScaleMfte(rows: readonly PersonResourceRow[]): number {
  return rows.reduce((largest, row) => Math.max(largest, row.load.allocatedMfte, row.load.effectiveCapacityMfte), 0);
}

export interface WorkResourceRow {
  id: string;
  name: string;
  kind: WorkItemFacts["kind"];
  isCritical: boolean;
  resources: WorkItemResources;
  people: { id: string; name: string; mfte: number }[];
  /** Zero when the need is met or there isn't one. */
  shortfallMfte: number;
  solePerson: SolePerson | null;
}

/** Current work, with the biggest shortfall first: what most needs another person. */
export function workResourceRows(snapshot: PortfolioSnapshot, today: CalendarDate, settings: AppSettings): WorkResourceRow[] {
  const window = nextDaysWindow(today, settings.utilisationWindowDays);
  const { people: solePeople } = findSinglePointsOfFailure(snapshot, window);
  return snapshot.workItems
    .filter(isCurrentWork)
    .map((item): WorkResourceRow => {
      const { resources } = portfolioRow(item, snapshot, today, settings, []);
      const own = snapshot.allocations.filter((allocation) => allocation.workItemId === item.id);
      return {
        id: item.id,
        name: item.name,
        kind: item.kind,
        isCritical: item.isCritical,
        resources,
        people: snapshot.people
          .map((person) => ({ id: person.id, name: person.name, mfte: averageMfte(own.filter((allocation) => allocation.personId === person.id), window) }))
          .filter((person) => person.mfte > 0)
          .sort((a, b) => b.mfte - a.mfte || a.name.localeCompare(b.name)),
        shortfallMfte: resources.requiredMfte === null ? 0 : Math.max(0, resources.requiredMfte - resources.allocatedMfte),
        solePerson: solePeople.find((sole) => sole.workItem.id === item.id) ?? null,
      };
    })
    .sort((a, b) => b.shortfallMfte - a.shortfallMfte || a.name.localeCompare(b.name));
}
