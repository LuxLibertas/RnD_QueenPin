import { AddCostLinePanel, ArchiveCostLinePanel, EditCostLinePanel, SetBudgetPanel, UnarchiveCostLineButton } from "@/app/_panels/cost-panels";
import { formatCalendarDate, formatMonth, type CalendarDate } from "@/domain/calendar-date";
import { formatMoney, periodIndexOf, type PeriodSize } from "@/domain/finance";
import { buildMonthPlan, type PlanActivityInput } from "@/domain/plan-layers";
import type { Currency } from "@/domain/vocabulary";
import type { FinanceModel, ItemMoney } from "@/server/queries/finance";
import { Badge } from "@/ui/Badge";
import { FilterTabs } from "@/ui/FilterTabs";
import { COST_CATEGORY_LABELS, COST_PROFILE_SHORT_LABELS, UNPLACED_REASON_LABELS } from "@/ui/labels";
import { MonthPlanTable, periodLabel } from "@/ui/finance/MonthPlanTable";
import { SpendChart } from "@/ui/finance/SpendChart";
import styles from "@/ui/finance/finance.module.css";

/** Plain-English caveats about what the forecast can't see: lines it couldn't place, people it couldn't cost. */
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

export function varianceText(money: ItemMoney, currency: Currency): string {
  const { comparison } = money;
  if (comparison.variance === null) return "";
  const amount = formatMoney(Math.abs(comparison.variance), currency);
  const percent = comparison.variancePercent === null ? "" : ` (${Math.abs(comparison.variancePercent).toFixed(1)}%)`;
  if (comparison.variance === 0) return "On budget";
  return comparison.variance > 0 ? `${amount}${percent} over` : `${amount}${percent} under`;
}

function scheduleText(money: ItemMoney): string | null {
  const { comparison } = money;
  if (comparison.forecastLastMonth === null) return null;
  const ends = `Spending ends in ${formatMonth(comparison.forecastLastMonth)}`;
  if (comparison.monthsLater === null || comparison.monthsLater === 0) return ends;
  const months = Math.abs(comparison.monthsLater) === 1 ? "1 month" : `${Math.abs(comparison.monthsLater)} months`;
  return `${ends}, ${months} ${comparison.monthsLater > 0 ? "later" : "earlier"} than budgeted`;
}

/**
 * A work item's money: forecast against budget, month by month alongside its activity and people, and the cost lines
 * behind it. The same layers the timeline shows for the whole portfolio.
 */
export function CostsTab({
  money,
  model,
  activity,
  people,
  currency,
  tolerancePercent,
  periodSize,
  periodHref,
  today,
  canEdit,
}: {
  money: ItemMoney;
  model: FinanceModel;
  activity: PlanActivityInput | null;
  people: readonly { id: string; name: string; capacityMfte: number }[];
  currency: Currency;
  tolerancePercent: number;
  periodSize: PeriodSize;
  /** Links to this tab in months and in quarters. */
  periodHref: Readonly<Record<PeriodSize, string>>;
  today: CalendarDate;
  canEdit: boolean;
}) {
  const { finance, comparison, budget, budgetHistory, item } = money;
  const caveats = forecastCaveats(money, model);
  const plan = buildMonthPlan({
    activities: activity ? [activity] : [],
    finances: [finance],
    people,
    allocations: model.facts.allocations,
    rowsBy: "line",
    budgets: [budget?.amounts ?? null],
    periodSize,
  });
  const todayIndex = periodIndexOf(plan.periods, today);
  const lines = model.facts.lines.filter((line) => line.workItemId === item.id);
  const live = lines.filter((line) => !line.isArchived);
  const archived = lines.filter((line) => line.isArchived);
  const totalOf = new Map(finance.lines.map((row) => [row.lineId, row.total]));
  const nameOf = (id: string) => model.facts.people.find((person) => person.id === id)?.name ?? "Someone";
  const variance = varianceText(money, currency);
  const schedule = scheduleText(money);

  return (
    <div>
      <ul className={styles.figures}>
        <li className={styles.figure}>
          <span className={styles.figureLabel}>Forecast cost</span>
          <span className={styles.figureValue}>{formatMoney(comparison.forecastTotal, currency)}</span>
          <span className={styles.figureNote}>{finance.months.length > 0 ? `${formatMonth(finance.months[0] as string)} to ${formatMonth(finance.months.at(-1) as string)}` : "Nothing planned yet"}</span>
        </li>
        <li className={styles.figure}>
          <span className={styles.figureLabel}>Budget</span>
          <span className={styles.figureValue}>{comparison.budgetTotal === null ? "Not set" : formatMoney(comparison.budgetTotal, currency)}</span>
          <span className={styles.figureNote}>{budget ? `Set on ${formatCalendarDate(budget.setOn)}${budgetHistory.length > 1 ? `, re-baselined ${budgetHistory.length - 1 === 1 ? "once" : `${budgetHistory.length - 1} times`}` : ""}` : "Freeze the forecast to compare against it"}</span>
        </li>
        <li className={styles.figure}>
          <span className={styles.figureLabel}>Against budget</span>
          <span className={styles.figureValue}>
            {comparison.variance === null ? (
              "–"
            ) : comparison.isOverrun ? (
              <Badge tone="danger">Over budget</Badge>
            ) : comparison.variance > 0 ? (
              <Badge tone="warn">Within tolerance</Badge>
            ) : (
              <Badge tone="ok">Within budget</Badge>
            )}
          </span>
          <span className={styles.figureNote}>{comparison.variance === null ? "No budget to compare with" : `${variance}. Flagged above ${tolerancePercent}% over.`}</span>
        </li>
        <li className={styles.figure}>
          <span className={styles.figureLabel}>Schedule</span>
          <span className={styles.figureValue}>{comparison.forecastLastMonth ? formatMonth(comparison.forecastLastMonth) : "–"}</span>
          <span className={styles.figureNote}>{schedule ?? "No spending planned"}</span>
        </li>
      </ul>

      {caveats.length > 0 ? (
        <ul className={styles.warnings} aria-label="What the forecast can't see">
          {caveats.map((caveat) => (
            <li key={caveat}>
              <Badge tone="warn">Incomplete</Badge> {caveat}
            </li>
          ))}
        </ul>
      ) : null}

      {canEdit ? (
        <div className={styles.sectionHeader}>
          <AddCostLinePanel workItemId={item.id} span={item.span} currency={currency} />
          {finance.total > 0 ? <SetBudgetPanel workItemId={item.id} hasBudget={budget !== null} forecastTotal={finance.total} currency={currency} caveats={caveats} /> : null}
        </div>
      ) : null}

      {plan.periods.length > 0 ? (
        <section className={styles.section} aria-labelledby="plan-title">
          <div className={styles.sectionHeader}>
            <h2 id="plan-title" className={styles.sectionTitle}>
              Plan by {periodSize}
            </h2>
            <FilterTabs
              label="Show by"
              tabs={[
                { label: "Months", href: periodHref.month, isCurrent: periodSize === "month" },
                { label: "Quarters", href: periodHref.quarter, isCurrent: periodSize === "quarter" },
              ]}
            />
          </div>
          <SpendChart title="Spent by the end of each period" labels={plan.periods.map(periodLabel)} forecast={plan.cumulative} budget={plan.budgetCumulative} todayIndex={todayIndex} currency={currency} />
          <MonthPlanTable plan={plan} layers={{ activities: true, people: true, costs: true }} caption={`${item.name}: activity, people and costs by ${periodSize}`} currencyLabel={formatMoney(0, currency).replace("0", "")} />
          {finance.people.length > 0 ? (
            <details className={styles.section}>
              <summary>People cost by person</summary>
              <ul className={styles.list}>
                {finance.people.map((row) => (
                  <li key={row.personId}>
                    <span>{nameOf(row.personId)}</span>
                    <span className={styles.money}>{formatMoney(row.total, currency)}</span>
                    {row.correctedMonths.length > 0 ? <span className={styles.muted}>Includes recorded actuals for {row.correctedMonths.length === 1 ? "1 month" : `${row.correctedMonths.length} months`}</span> : null}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>
      ) : null}

      {comparison.budgetTotal !== null ? (
        <section className={styles.section} aria-labelledby="by-category-title">
          <h2 id="by-category-title" className={styles.sectionTitle}>
            Budget against forecast, by category
          </h2>
          <div className={styles.scroller}>
            <table className={styles.plan}>
              <caption className={styles.visuallyHidden}>Budget, forecast and the difference for each category</caption>
              <thead>
                <tr>
                  <th scope="col" className={styles.rowHead}>
                    Category
                  </th>
                  <th scope="col">Budget</th>
                  <th scope="col">Forecast</th>
                  <th scope="col">Difference</th>
                </tr>
              </thead>
              <tbody>
                {comparison.categories
                  .filter((row) => (row.budget ?? 0) !== 0 || row.forecast !== 0)
                  .map((row) => {
                    const difference = row.forecast - (row.budget ?? 0);
                    return (
                      <tr key={row.category}>
                        <th scope="row" className={styles.rowHead}>
                          {COST_CATEGORY_LABELS[row.category]}
                        </th>
                        <td className={styles.number}>{formatMoney(row.budget ?? 0, currency)}</td>
                        <td className={styles.number}>{formatMoney(row.forecast, currency)}</td>
                        <td className={styles.number}>{difference === 0 ? "None" : `${formatMoney(Math.abs(difference), currency)} ${difference > 0 ? "over" : "under"}`}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section className={styles.section} aria-labelledby="lines-title">
        <h2 id="lines-title" className={styles.sectionTitle}>
          Cost lines
        </h2>
        {live.length === 0 ? (
          <p className={styles.muted}>No cost lines yet. People cost comes from bookings, and needs each person&apos;s monthly cost.</p>
        ) : (
          <ul className={styles.list}>
            {live.map((line) => (
              <li key={line.id}>
                <span>
                  <strong>{line.name}</strong>{" "}
                  <span className={styles.muted}>
                    {COST_CATEGORY_LABELS[line.category]} · {COST_PROFILE_SHORT_LABELS[line.profile]}
                    {line.profile === "custom" ? "" : ` ${formatMoney(line.amount ?? 0, currency)}${line.profile === "monthly" ? " a month" : " in all"}`} ·{" "}
                    {line.timing === "follows_work" ? "follows the work's dates" : `${formatMonth(line.fromMonth as string)} to ${formatMonth(line.toMonth as string)}`}
                  </span>
                  {line.note ? <span className={styles.muted}> · {line.note}</span> : null}
                </span>
                <span className={styles.money}>{totalOf.has(line.id) ? formatMoney(totalOf.get(line.id) ?? 0, currency) : <Badge tone="warn">Not placed</Badge>}</span>
                {canEdit ? (
                  <>
                    <EditCostLinePanel lineId={line.id} revision={line.revision} draft={line} span={item.span} currency={currency} />
                    <ArchiveCostLinePanel lineId={line.id} />
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {archived.length > 0 ? (
          <details className={styles.section}>
            <summary>Archived cost lines ({archived.length})</summary>
            <ul className={styles.list}>
              {archived.map((line) => (
                <li key={line.id}>
                  <span>
                    {line.name} <span className={styles.muted}>{COST_CATEGORY_LABELS[line.category]}</span>
                  </span>
                  {canEdit ? <UnarchiveCostLineButton lineId={line.id} name={line.name} /> : null}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      {budgetHistory.length > 0 ? (
        <section className={styles.section} aria-labelledby="budget-history-title">
          <h2 id="budget-history-title" className={styles.sectionTitle}>
            Budget history
          </h2>
          <ol className={styles.list}>
            {[...budgetHistory].reverse().map((row) => (
              <li key={row.id}>
                <span>
                  <strong>{formatMoney(row.amounts.reduce((total, amount) => total + amount.amount, 0), currency)}</strong> <span className={styles.muted}>set on {formatCalendarDate(row.setOn)}</span>
                  {row.reason ? <span className={styles.muted}> · {row.reason}</span> : null}
                </span>
                {row.id === budget?.id ? <Badge tone="info">In force</Badge> : <Badge tone="neutral">Replaced</Badge>}
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </div>
  );
}
