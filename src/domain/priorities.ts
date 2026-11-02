import { averageMfte, type ClosedWindow, type MfteRange } from "./utilisation";

/** The work items someone has time on during a window. Consecutive records on one item count once. */
export function simultaneousWorkItems(allocations: readonly (MfteRange & { personId: string; workItemId: string })[], personId: string, window: ClosedWindow): string[] {
  const items = new Set(allocations.filter((allocation) => allocation.personId === personId && averageMfte([allocation], window) > 0).map((allocation) => allocation.workItemId));
  return [...items];
}
