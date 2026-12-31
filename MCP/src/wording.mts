// Wording the app keeps inside React files, which can't be bundled here. These are copies, the last resort the brief
// allows: tests/screens.test.mts runs the app's own versions on the same data and fails if they ever differ.
import { formatCalendarDate, formatMonth } from "@/domain/calendar-date";
import { formatMoney, type Period } from "@/domain/finance";
import type { Currency } from "@/domain/vocabulary";
import type { FinanceModel, ItemMoney } from "@/server/queries/finance";
import { UNPLACED_REASON_LABELS } from "@/ui/labels";

/** From src/ui/finance/MonthPlanTable.tsx. */
export function periodLabel(period: Period): string {
  if (period.size === "month") return formatMonth(period.start);
  return `Q${Math.floor((Number(period.start.slice(5, 7)) - 1) / 3) + 1} ${period.start.slice(0, 4)}`;
}

/** From src/app/_finance/CostsTab.tsx: what the forecast can't see. */
export function forecastCaveats(money: ItemMoney, model: FinanceModel): string[] {
  const nameOf = (id: string) => model.facts.people.find((person) => person.id === id)?.name ?? "Someone";
  const { finance } = money;
  return [
    ...finance.unplaced.map((line) => `"${line.name}": ${UNPLACED_REASON_LABELS[line.reason]}`),
    ...finance.people
      .filter((row) => row.uncostedMonths.length > 0)
      .map((row) => `${nameOf(row.personId)} has no monthly cost for ${row.uncostedMonths.length === 1 ? formatMonth(row.uncostedMonths[0] as string) : `${row.uncostedMonths.length} months from ${formatMonth(row.uncostedMonths[0] as string)}`}, so that time counts as nothing. Set it on their page.`),
    ...(finance.peopleBookedShort
      ? [`Everyone's booking ends on ${formatCalendarDate(finance.peopleBookedShort.until)}, but the work runs to ${formatCalendarDate(finance.peopleBookedShort.workEnd)}. People cost after that isn't in the forecast.`]
      : []),
  ];
}

/** From src/app/_finance/CostsTab.tsx. */
export function varianceText(money: ItemMoney, currency: Currency): string {
  const { comparison } = money;
  if (comparison.variance === null) return "";
  const amount = formatMoney(Math.abs(comparison.variance), currency);
  const percent = comparison.variancePercent === null ? "" : ` (${Math.abs(comparison.variancePercent).toFixed(1)}%)`;
  if (comparison.variance === 0) return "On budget";
  return comparison.variance > 0 ? `${amount}${percent} over` : `${amount}${percent} under`;
}

/** From src/app/_finance/CostsTab.tsx. */
export function scheduleText(money: ItemMoney): string | null {
  const { comparison } = money;
  if (comparison.forecastLastMonth === null) return null;
  const ends = `Spending ends in ${formatMonth(comparison.forecastLastMonth)}`;
  if (comparison.monthsLater === null || comparison.monthsLater === 0) return ends;
  const months = Math.abs(comparison.monthsLater) === 1 ? "1 month" : `${Math.abs(comparison.monthsLater)} months`;
  return `${ends}, ${months} ${comparison.monthsLater > 0 ? "later" : "earlier"} than budgeted`;
}
