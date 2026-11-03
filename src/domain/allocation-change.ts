import { addDays, type CalendarDate } from "./calendar-date";

export interface PlannedRow {
  id: string;
  startDate: CalendarDate;
  endDate: CalendarDate | null;
  mfte: number;
}

export type RowChange =
  /** `fromId` is the record this is the remainder of, whose note it keeps. */
  | { type: "create"; startDate: CalendarDate; endDate: CalendarDate | null; mfte: number; fromId?: string }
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

export interface Period {
  startDate: CalendarDate;
  endDate: CalendarDate | null;
  mfte: number;
}

/**
 * Sets one value across a period, whatever was there before: records are cut back, and what's left of them after the
 * period carries on. Zero means no time, so it leaves a gap, unless `keepZero` is set: a scenario needs its zero as a
 * record, because that's how it says "removed" (ADR 0003). Whoever calls this decides how far back a change may reach.
 * Changes are in the order to apply them, so no two records ever overlap.
 */
export function paintPeriod(rows: readonly PlannedRow[], period: Period, options: { keepZero?: boolean } = {}): RowChange[] {
  const { startDate, endDate, mfte } = period;
  if (!Number.isInteger(mfte) || mfte < 0) throw new Error(`mFTE must be a whole number of zero or more, got ${mfte}`);
  if (endDate !== null && endDate < startDate) throw new Error(`Period ends on ${endDate}, before it starts on ${startDate}`);

  const overlapping = rows.filter((row) => (endDate === null || row.startDate <= endDate) && (row.endDate === null || row.endDate >= startDate));
  const isAlreadySet = overlapping.some((row) => row.mfte === mfte && row.startDate <= startDate && (row.endDate === null || (endDate !== null && row.endDate >= endDate)));
  if (isAlreadySet || (overlapping.length === 0 && mfte === 0 && !options.keepZero)) return [];

  const removals: RowChange[] = [];
  const creations: RowChange[] = [];
  for (const row of overlapping) {
    removals.push(row.startDate < startDate ? { type: "end", id: row.id, endDate: addDays(startDate, -1) } : { type: "delete", id: row.id });
    if (endDate !== null && (row.endDate === null || row.endDate > endDate)) {
      creations.push({ type: "create", startDate: addDays(endDate, 1), endDate: row.endDate, mfte: row.mfte, fromId: row.id });
    }
  }
  if (mfte > 0 || options.keepZero) creations.unshift({ type: "create", startDate, endDate, mfte });
  return [...removals, ...creations];
}

/** The records after a set of changes, for working out a result without saving it. */
export function applyRowChanges(rows: readonly PlannedRow[], changes: readonly RowChange[], newId: () => string): PlannedRow[] {
  const next = new Map(rows.map((row) => [row.id, row]));
  const added: PlannedRow[] = [];
  for (const change of changes) {
    const existing = "id" in change ? next.get(change.id) : undefined;
    switch (change.type) {
      case "end":
        if (existing) next.set(change.id, { ...existing, endDate: change.endDate });
        break;
      case "update":
        if (existing) next.set(change.id, { ...existing, mfte: change.mfte });
        break;
      case "delete":
        next.delete(change.id);
        break;
      case "create":
        added.push({ id: newId(), startDate: change.startDate, endDate: change.endDate, mfte: change.mfte });
        break;
    }
  }
  return [...next.values(), ...added];
}

/** The value in force today, for showing in a grid. */
export function valueOnDay(rows: readonly PlannedRow[], day: CalendarDate): number {
  return rows.find((row) => row.startDate <= day && (row.endDate === null || row.endDate >= day))?.mfte ?? 0;
}
