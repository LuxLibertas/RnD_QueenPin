import Link from "next/link";
import { formatMonth } from "@/domain/calendar-date";
import type { Period } from "@/domain/finance";
import type { MonthPlan } from "@/domain/plan-layers";
import { COST_CATEGORY_LABELS } from "@/ui/labels";
import { heatBackground } from "@/ui/heat";
import { WorkTypeMark } from "@/ui/Marks";
import styles from "./finance.module.css";

const NUMBER = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

export function periodLabel(period: Period): string {
  if (period.size === "month") return formatMonth(period.start);
  return `Q${Math.floor((Number(period.start.slice(5, 7)) - 1) / 3) + 1} ${period.start.slice(0, 4)}`;
}

/** "0.4": FTE to two places at most, for a narrow cell. */
function fte(mfte: number): string {
  return String(Number((mfte / 1000).toFixed(2)));
}

/** A figure in a cell. Nothing shows as a dash, read out as "none". */
function Amount({ value }: { value: number }) {
  if (value === 0)
    return (
      <span className={styles.none}>
        <span aria-hidden="true">–</span>
        <span className={styles.visuallyHidden}>none</span>
      </span>
    );
  return <>{NUMBER.format(value)}</>;
}

function Band({ title, span, note }: { title: string; span: number; note?: string }) {
  return (
    <tr className={styles.band}>
      <th scope="colgroup" colSpan={span}>
        {title}
        {note ? <span className={styles.bandNote}> {note}</span> : null}
      </th>
    </tr>
  );
}

export interface PlanLayers {
  activities: boolean;
  people: boolean;
  costs: boolean;
}

/**
 * Activities, people and money on one axis of months or quarters, as one table: the timeline's layers, and one work
 * item's plan on its Costs tab. Every cell holds its value as text; shading only repeats it, so nothing depends on
 * colour. Money is in whole units of `currencyLabel`.
 */
export function MonthPlanTable({
  plan,
  layers,
  caption,
  currencyLabel,
  hrefOf,
  showCategories = false,
}: {
  plan: MonthPlan;
  layers: PlanLayers;
  caption: string;
  currencyLabel: string;
  hrefOf?: (id: string, kind: "objective" | "project") => string;
  /** Adds "of which people" and the like beneath rows that mix categories. */
  showCategories?: boolean;
}) {
  const span = plan.periods.length + 2;
  const largest = Math.max(1, ...plan.costRows.flatMap((row) => row.amounts));
  const hasActivities = layers.activities && plan.activities.length > 0;
  const hasPeople = layers.people && plan.people.length > 0;

  return (
    <div className={styles.scroller} role="region" aria-label={caption} tabIndex={0}>
      <table className={styles.plan}>
        <caption className={styles.visuallyHidden}>{caption}</caption>
        <thead>
          <tr>
            <th scope="col" className={styles.rowHead}>
              <span className={styles.visuallyHidden}>Row</span>
            </th>
            {plan.periods.map((period) => (
              <th key={period.start} scope="col">
                {periodLabel(period)}
              </th>
            ))}
            <th scope="col">Total</th>
          </tr>
        </thead>

        {layers.activities ? (
          <tbody>
            <Band title="Activities" span={span} note="What's running, and its milestones and gates" />
            {hasActivities ? (
              plan.activities.map((row) => (
                <tr key={row.id}>
                  <th scope="row" className={styles.rowHead}>
                    <span className={styles.rowName}>
                      <WorkTypeMark kind={row.kind} />
                      {hrefOf ? <Link href={hrefOf(row.id, row.kind)}>{row.name}</Link> : row.name}
                    </span>
                  </th>
                  {row.active.map((active, index) => (
                    <td key={plan.periods[index]?.start} className={styles.activityCell}>
                      {active ? <span className={styles.bar} data-kind={row.kind} /> : null}
                      <span className={styles.visuallyHidden}>{active ? "Running" : "Not running"}</span>
                      {(row.events[index] ?? 0) > 0 ? (
                        <span className={styles.events} title={`${row.events[index]} milestones or gates`}>
                          <span aria-hidden="true">◆{row.events[index]}</span>
                          <span className={styles.visuallyHidden}>, {row.events[index] === 1 ? "1 milestone or gate" : `${row.events[index]} milestones or gates`}</span>
                        </span>
                      ) : null}
                    </td>
                  ))}
                  <td />
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={span} className={styles.empty}>
                  Nothing with dates to show.
                </td>
              </tr>
            )}
          </tbody>
        ) : null}

        {layers.people ? (
          <tbody>
            <Band title="People (FTE)" span={span} note="Average booked on this work, weekdays only" />
            {hasPeople ? (
              plan.people.map((person) => (
                <tr key={person.id}>
                  <th scope="row" className={styles.rowHead}>
                    <Link href={`/people/${person.id}`}>{person.name}</Link>
                  </th>
                  {person.mfte.map((mfte, index) => (
                    <td key={plan.periods[index]?.start} className={styles.number} style={{ background: heatBackground(person.capacityMfte > 0 ? mfte / person.capacityMfte : 0) }}>
                      {mfte === 0 ? <Amount value={0} /> : fte(mfte)}
                    </td>
                  ))}
                  <td />
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={span} className={styles.empty}>
                  Nobody is booked on this work.
                </td>
              </tr>
            )}
          </tbody>
        ) : null}

        {layers.costs ? (
          <tbody>
            <Band title={`Costs (${currencyLabel})`} span={span} note="Forecast, whole units" />
            {plan.costRows.length === 0 ? (
              <tr>
                <td colSpan={span} className={styles.empty}>
                  No costs planned yet.
                </td>
              </tr>
            ) : (
              plan.costRows.map((row) => (
                <tr key={row.key}>
                  <th scope="row" className={styles.rowHead}>
                    {row.label}
                  </th>
                  {row.amounts.map((amount, index) => (
                    <td key={plan.periods[index]?.start} className={styles.number} style={{ background: heatBackground(amount / largest) }}>
                      <Amount value={amount} />
                    </td>
                  ))}
                  <td className={styles.number}>
                    <Amount value={row.total} />
                  </td>
                </tr>
              ))
            )}
            {showCategories && plan.byCategory.length > 1
              ? plan.byCategory.map((row) => (
                  <tr key={row.category} className={styles.subtotal}>
                    <th scope="row" className={styles.rowHead}>
                      Of which {COST_CATEGORY_LABELS[row.category].toLowerCase()}
                    </th>
                    {row.amounts.map((amount, index) => (
                      <td key={plan.periods[index]?.start} className={styles.number}>
                        <Amount value={amount} />
                      </td>
                    ))}
                    <td className={styles.number}>
                      <Amount value={row.total} />
                    </td>
                  </tr>
                ))
              : null}
            <tr className={styles.total}>
              <th scope="row" className={styles.rowHead}>
                Spend in the {plan.periods[0]?.size === "quarter" ? "quarter" : "month"}
              </th>
              {plan.total.map((amount, index) => (
                <td key={plan.periods[index]?.start} className={styles.number}>
                  <Amount value={amount} />
                </td>
              ))}
              <td className={styles.number}>
                <Amount value={plan.grandTotal} />
              </td>
            </tr>
            <tr className={styles.subtotal}>
              <th scope="row" className={styles.rowHead}>
                Spent by then
              </th>
              {plan.cumulative.map((amount, index) => (
                <td key={plan.periods[index]?.start} className={styles.number}>
                  <Amount value={amount} />
                </td>
              ))}
              <td />
            </tr>
            {plan.budget !== null && plan.budgetCumulative !== null ? (
              <>
                <tr className={styles.subtotal}>
                  <th scope="row" className={styles.rowHead}>
                    Budget
                  </th>
                  {plan.budget.map((amount, index) => (
                    <td key={plan.periods[index]?.start} className={styles.number}>
                      <Amount value={amount} />
                    </td>
                  ))}
                  <td className={styles.number}>
                    <Amount value={plan.budget.reduce((a, b) => a + b, 0)} />
                  </td>
                </tr>
                <tr className={styles.subtotal}>
                  <th scope="row" className={styles.rowHead}>
                    Budgeted by then
                  </th>
                  {plan.budgetCumulative.map((amount, index) => (
                    <td key={plan.periods[index]?.start} className={styles.number}>
                      <Amount value={amount} />
                    </td>
                  ))}
                  <td />
                </tr>
              </>
            ) : null}
          </tbody>
        ) : null}
      </table>
    </div>
  );
}
