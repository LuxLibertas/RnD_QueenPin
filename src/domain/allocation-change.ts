import { addDays, type CalendarDate } from "./calendar-date";

export interface PlannedRow {
  id: string;
  startDate: CalendarDate;
  endDate: CalendarDate | null;
  mfte: number;
}

export type RowChange =
  | { type: "create"; startDate: CalendarDate; endDate: CalendarDate | null; mfte: number }
  | { type: "update"; id: string; mfte: number }
  | { type: "end"; id: string; endDate: CalendarDate }
  | { type: "delete"; id: string };

/**
 * What a "from today" edit does to time-bounded records, keeping history: the old value stays on record up to
 * yesterday. Only a record that started today is changed in place, because it has no history to keep.
 * Later records are left alone. Changes are in the order to apply them, so no two records ever overlap.
 */
export function planChangeFromToday(rows: readonly PlannedRow[], mfte: number, today: CalendarDate): RowChange[] {
  if (!Number.isInteger(mfte) || mfte < 0) throw new Error(`mFTE must be a whole number of zero or more, got ${mfte}`);

  const current = rows.find((row) => row.startDate <= today && (row.endDate === null || row.endDate >= today));
  const nextStart = rows
    .map((row) => row.startDate)
    .filter((start) => start > today)
    .sort()[0];
  const yesterday = addDays(today, -1);

  if (current === undefined) {
    if (mfte === 0) return [];
    return [{ type: "create", startDate: today, endDate: nextStart === undefined ? null : addDays(nextStart, -1), mfte }];
  }
  if (current.mfte === mfte) return [];

  const startedToday = current.startDate === today;
  if (mfte === 0) {
    return [startedToday ? { type: "delete", id: current.id } : { type: "end", id: current.id, endDate: yesterday }];
  }
  if (startedToday) return [{ type: "update", id: current.id, mfte }];
  return [
    { type: "end", id: current.id, endDate: yesterday },
    { type: "create", startDate: today, endDate: current.endDate, mfte },
  ];
}

/** The value in force today, for showing in a grid. */
export function valueOnDay(rows: readonly PlannedRow[], day: CalendarDate): number {
  return rows.find((row) => row.startDate <= day && (row.endDate === null || row.endDate >= day))?.mfte ?? 0;
}
