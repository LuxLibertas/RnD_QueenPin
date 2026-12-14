import Link from "next/link";
import { formatMonth, type CalendarDate } from "@/domain/calendar-date";
import { formatMoney, periodIndexOf, type PeriodSize } from "@/domain/finance";
import { buildMonthPlan } from "@/domain/plan-layers";
import type { AppSettings } from "@/domain/settings";
import type { TimelineFilters, TimelineRow } from "@/domain/timeline";
import type { Db } from "@/server/db/client";
import { listPeopleCapacity } from "@/server/queries/details";
import { getFinanceModel, itemMoney, type ItemMoney } from "@/server/queries/finance";
import { Badge } from "@/ui/Badge";
import { FilterTabs } from "@/ui/FilterTabs";
import { forecastCaveats, varianceText } from "@/app/_finance/CostsTab";
import { MonthPlanTable, periodLabel } from "@/ui/finance/MonthPlanTable";
import { SpendChart } from "@/ui/finance/SpendChart";
import { WorkTypeMark } from "@/ui/Marks";
import styles from "@/ui/finance/finance.module.css";
import { timelineHref } from "./href";

const hrefOf = (id: string, kind: "objective" | "project") => `/${kind === "objective" ? "objectives" : "projects"}/${id}`;

function BudgetStatus({ money }: { money: ItemMoney }) {
  if (money.comparison.variance === null) return <Badge tone="neutral">No budget</Badge>;
  if (money.comparison.isOverrun) return <Badge tone="danger">Over budget</Badge>;
  if (money.comparison.variance > 0) return <Badge tone="warn">Within tolerance</Badge>;
  return <Badge tone="ok">Within budget</Badge>;
}

/**
 * The timeline's month-by-month layers for the work on show (ADR 0011): People, Costs, or both with the activities
 * they belong to. The same model and table as a work item's Costs tab, with a row per item.
 */
export function PortfolioLayers({
  db,
  rows,
  view,
  filters,
  periodSize,
  today,
  settings,
}: {
  db: Db;
  rows: readonly TimelineRow[];
  view: "people" | "costs" | "combined";
  filters: TimelineFilters;
  periodSize: PeriodSize;
  today: CalendarDate;
  settings: AppSettings;
}) {
  const model = getFinanceModel(db);
  const monies = rows.flatMap((row) => {
    const item = model.items.find((candidate) => candidate.id === row.id);
    return item ? [itemMoney(model, item, today, settings)] : [];
  });
  const plan = buildMonthPlan({
    activities: rows,
    finances: monies.map((money) => money.finance),
    people: listPeopleCapacity(db),
    allocations: model.facts.allocations,
    rowsBy: "item",
    budgets: monies.map((money) => money.budget?.amounts ?? null),
    periodSize,
  });
  const currency = settings.currency;
  const symbol = formatMoney(0, currency).replace("0", "");
  const withBudget = monies.filter((money) => money.budget !== null);
  const over = monies.filter((money) => money.comparison.isOverrun);
  const incomplete = monies.filter((money) => forecastCaveats(money, model).length > 0);
  const costed = monies.filter((money) => money.finance.total > 0 || money.budget !== null);
  const firstPeriod = plan.periods[0];
  const lastPeriod = plan.periods.at(-1);
  const layers = { activities: view === "combined", people: view !== "costs", costs: view !== "people" };

  return (
    <section aria-label="Plan by month">
      <div className={styles.layerTools}>
        <p className={styles.muted}>{view === "people" ? "Who is booked on the work shown, month by month." : "Forecast spend on the work shown. It moves with dates, bookings and cost lines."}</p>
        <FilterTabs
          label="Show by"
          tabs={[
            { label: "Months", href: timelineHref(filters, view, "plan", "month"), isCurrent: periodSize === "month" },
            { label: "Quarters", href: timelineHref(filters, view, "plan", "quarter"), isCurrent: periodSize === "quarter" },
          ]}
        />
      </div>

      {view !== "people" ? (
        <>
          <ul className={styles.figures}>
            <li className={styles.figure}>
              <span className={styles.figureLabel}>Forecast for the work shown</span>
              <span className={styles.figureValue}>{formatMoney(plan.grandTotal, currency)}</span>
              <span className={styles.figureNote}>{firstPeriod && lastPeriod ? `${periodLabel(firstPeriod)} to ${periodLabel(lastPeriod)}` : "Nothing planned yet"}</span>
            </li>
            <li className={styles.figure}>
              <span className={styles.figureLabel}>Of which people</span>
              <span className={styles.figureValue}>{formatMoney(plan.byCategory.find((row) => row.category === "people")?.total ?? 0, currency)}</span>
              <span className={styles.figureNote}>From bookings at each person&apos;s monthly cost</span>
            </li>
            <li className={styles.figure}>
              <span className={styles.figureLabel}>Over budget</span>
              <span className={styles.figureValue}>{over.length === 0 ? "None" : over.length}</span>
              <span className={styles.figureNote}>
                {withBudget.length} of {monies.length} items have a budget. Flagged above {settings.budgetTolerancePercent}% over.
              </span>
            </li>
          </ul>
          {incomplete.length > 0 ? (
            <ul className={styles.warnings} aria-label="What the forecast can't see">
              <li>
                <Badge tone="warn">Incomplete</Badge> The forecast can&apos;t see everything for{" "}
                {incomplete.map((money, index) => (
                  <span key={money.item.id}>
                    {index > 0 ? ", " : ""}
                    <Link href={`${hrefOf(money.item.id, money.item.kind)}?tab=costs`}>{money.item.name}</Link>
                  </span>
                ))}
                . Each one&apos;s Costs tab says what&apos;s missing.
              </li>
            </ul>
          ) : null}
          <SpendChart
            title="Spent by the end of each period, all work shown"
            labels={plan.periods.map(periodLabel)}
            forecast={plan.cumulative}
            budget={plan.budgetCumulative}
            todayIndex={periodIndexOf(plan.periods, today)}
            currency={currency}
          />
        </>
      ) : null}

      <MonthPlanTable plan={plan} layers={layers} caption={`The work shown, by ${periodSize}`} currencyLabel={symbol} hrefOf={hrefOf} showCategories />

      {view !== "people" ? (
        <section className={styles.section} aria-labelledby="budget-table-title">
          <h2 id="budget-table-title" className={styles.sectionTitle}>
            Budget against forecast
          </h2>
          {costed.length === 0 ? (
            <p className={styles.muted}>No costs planned on the work shown. Add cost lines on a project or objective&apos;s Costs tab, and monthly costs on people&apos;s pages.</p>
          ) : (
            <div className={styles.scroller}>
              <table className={styles.plan}>
                <caption className={styles.visuallyHidden}>Each item&apos;s budget, forecast and difference</caption>
                <thead>
                  <tr>
                    <th scope="col" className={styles.rowHead}>
                      Work
                    </th>
                    <th scope="col">Budget</th>
                    <th scope="col">Forecast</th>
                    <th scope="col">Difference</th>
                    <th scope="col">Spending ends</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {costed.map((money) => (
                    <tr key={money.item.id}>
                      <th scope="row" className={styles.rowHead}>
                        <span className={styles.rowName}>
                          <WorkTypeMark kind={money.item.kind} />
                          <Link href={`${hrefOf(money.item.id, money.item.kind)}?tab=costs`}>{money.item.name}</Link>
                        </span>
                      </th>
                      <td className={styles.number}>{money.comparison.budgetTotal === null ? "–" : formatMoney(money.comparison.budgetTotal, currency)}</td>
                      <td className={styles.number}>{formatMoney(money.comparison.forecastTotal, currency)}</td>
                      <td className={styles.number}>{money.comparison.variance === null ? "–" : varianceText(money, currency)}</td>
                      <td className={styles.number}>
                        {money.comparison.forecastLastMonth ? formatMonth(money.comparison.forecastLastMonth) : "–"}
                        {money.comparison.monthsLater !== null && money.comparison.monthsLater !== 0 ? (
                          <span className={styles.muted}>
                            {" "}
                            ({money.comparison.monthsLater > 0 ? "+" : "−"}
                            {Math.abs(money.comparison.monthsLater)} mo)
                          </span>
                        ) : null}
                      </td>
                      <td>
                        <BudgetStatus money={money} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </section>
  );
}
