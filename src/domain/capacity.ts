// Capacity is stored as absolute integer milli-FTE (1000 = 1.0 FTE). See ADR 0003.
// Everything else here is a display conversion.

export const MFTE_PER_FTE = 1000;

export type CapacityDisplayUnit = "fte_percent" | "hours_per_week";

export function mfteToFtePercent(mfte: number): number {
  return mfte / (MFTE_PER_FTE / 100);
}

export function ftePercentToMfte(percent: number): number {
  return Math.round(percent * (MFTE_PER_FTE / 100));
}

export function mfteToHoursPerWeek(mfte: number, standardHoursPerWeek: number): number {
  return (mfte / MFTE_PER_FTE) * standardHoursPerWeek;
}

export function hoursPerWeekToMfte(hours: number, standardHoursPerWeek: number): number {
  if (standardHoursPerWeek <= 0) {
    throw new Error(`Standard hours per week must be positive, got ${standardHoursPerWeek}`);
  }
  return Math.round((hours / standardHoursPerWeek) * MFTE_PER_FTE);
}

/** "0.8 FTE", for history entries. They're permanent, so they can't follow the display unit in Settings. */
export function formatFte(mfte: number): string {
  return `${Number((mfte / MFTE_PER_FTE).toFixed(3))} FTE`;
}

/**
 * Allocated mFTE as a percentage of capacity.
 * Returns null at zero capacity: "100% of nothing" has no meaningful value, and callers must not treat it as 0%.
 */
export function utilisationPercent(allocatedMfte: number, capacityMfte: number): number | null {
  if (capacityMfte <= 0) return null;
  return (allocatedMfte / capacityMfte) * 100;
}

function trimNumber(value: number, decimals: number): string {
  return String(Number(value.toFixed(decimals)));
}

export function formatCapacity(
  mfte: number,
  unit: CapacityDisplayUnit,
  standardHoursPerWeek: number,
): string {
  switch (unit) {
    case "fte_percent":
      return `${trimNumber(mfteToFtePercent(mfte), 1)}% FTE`;
    case "hours_per_week":
      return `${trimNumber(mfteToHoursPerWeek(mfte, standardHoursPerWeek), 1)} h/week`;
  }
}
