import { formatCalendarDate, localCalendarDate, type CalendarDate } from "@/domain/calendar-date";
import type { ApproachCounts } from "@/domain/approach-evidence";
import { formatCapacity, mfteToFtePercent, mfteToHoursPerWeek, type CapacityDisplayUnit } from "@/domain/capacity";

export function formatDateTime(isoTimestamp: string): string {
  const instant = new Date(isoTimestamp);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${formatCalendarDate(localCalendarDate(instant))}, ${pad(instant.getHours())}:${pad(instant.getMinutes())}`;
}

export function formatDate(date: CalendarDate | null): string {
  return date === null ? "Not set" : formatCalendarDate(date);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function pluralise(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** "Today", "1 day ago", "12 days ago". */
export function formatAge(ageDays: number | null): string {
  if (ageDays === null) return "Never";
  if (ageDays <= 0) return "Today";
  return `${pluralise(ageDays, "day")} ago`;
}

/** "2 current approaches, 1 with no evidence". */
export function formatApproachCounts({ current, withoutEvidence }: ApproachCounts): string {
  if (current === 0) return "No current approaches";
  const approaches = pluralise(current, "current approach", "current approaches");
  if (withoutEvidence === 0) return `${approaches}, all with evidence`;
  if (withoutEvidence === current) return current === 1 ? `${approaches}, with no evidence` : `${approaches}, none with evidence`;
  return `${approaches}, ${withoutEvidence} with no evidence`;
}

function trimNumber(value: number, decimals = 1): string {
  return String(Number(value.toFixed(decimals)));
}

export function formatPercent(value: number | null): string {
  return value === null ? "No capacity" : `${Math.round(value)}%`;
}

/** A numeric reading with its unit: "41.5%", "EUR 8" reads as "8 EUR". */
export function formatMeasure(value: number | null, unit: string): string {
  if (value === null) return "No value";
  const text = trimNumber(value, 2);
  if (unit === "") return text;
  return unit === "%" ? `${text}%` : `${text} ${unit}`;
}

export { formatCapacity };

/** "50 of 150% FTE" or "20 of 60 h/week", in the unit chosen in Settings. */
export function formatCapacityAgainst(allocatedMfte: number, requiredMfte: number, unit: CapacityDisplayUnit, standardHoursPerWeek: number): string {
  if (unit === "fte_percent") {
    return `${trimNumber(mfteToFtePercent(allocatedMfte))} of ${trimNumber(mfteToFtePercent(requiredMfte))}% FTE`;
  }
  return `${trimNumber(mfteToHoursPerWeek(allocatedMfte, standardHoursPerWeek))} of ${trimNumber(mfteToHoursPerWeek(requiredMfte, standardHoursPerWeek))} h/week`;
}
