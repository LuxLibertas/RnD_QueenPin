import type { CalendarDate } from "@/domain/calendar-date";
import { formatCapacity, mfteToFtePercent, mfteToHoursPerWeek, type CapacityDisplayUnit } from "@/domain/capacity";

const dateTimeFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatDateTime(isoTimestamp: string): string {
  return dateTimeFormat.format(new Date(isoTimestamp));
}

/** "14 Nov 2026", straight from the stored text, so no timezone can shift the day. */
export function formatDate(date: CalendarDate | null): string {
  if (date === null) return "Not set";
  const [year, month, day] = date.split("-");
  return `${Number(day)} ${MONTHS[Number(month) - 1]} ${year}`;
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
