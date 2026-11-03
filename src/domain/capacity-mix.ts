import { allocationsOnCurrentWork, type PortfolioSnapshot } from "./portfolio";
import { averageMfte, type ClosedWindow } from "./utilisation";
import { PRIORITIES, STRATEGIC_IMPORTANCE, type Priority, type StrategicImportance } from "./vocabulary";

export interface CapacityMix {
  totalMfte: number;
  byPriority: Readonly<Record<Priority, number>>;
  byImportance: Readonly<Record<StrategicImportance, number>>;
}

function zeroes<K extends string>(keys: readonly K[]): Record<K, number> {
  return Object.fromEntries(keys.map((key) => [key, 0])) as Record<K, number>;
}

/** Where allocated capacity is going, as an average per weekday. Time on stopped work isn't being spent, so it isn't counted. */
export function capacityMix(snapshot: Pick<PortfolioSnapshot, "allocations" | "workItems">, window: ClosedWindow): CapacityMix {
  const counted = allocationsOnCurrentWork(snapshot);
  const byPriority = zeroes(PRIORITIES);
  const byImportance = zeroes(STRATEGIC_IMPORTANCE);
  let totalMfte = 0;
  for (const item of snapshot.workItems) {
    const mfte = averageMfte(
      counted.filter((row) => row.workItemId === item.id),
      window,
    );
    byPriority[item.priority] += mfte;
    byImportance[item.strategicImportance] += mfte;
    totalMfte += mfte;
  }
  return { totalMfte, byPriority, byImportance };
}
