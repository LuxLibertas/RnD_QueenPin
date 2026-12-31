import Link from "next/link";
import { capacityUnitLabel, mfteInDisplayUnit } from "@/app/_panels/person-panels";
import { daysBetween, formatCalendarDate } from "@/domain/calendar-date";
import type { AppSettings } from "@/domain/settings";
import { niceMax, thresholdChanges, trendSeries, workTrends, type TrendMetrics, type TrendRecord, type TrendWorkRow } from "@/domain/trend-metrics";
import { PRIORITIES, STRATEGIC_IMPORTANCE, type ConfidenceRating, type HealthRating } from "@/domain/vocabulary";
import { getConnection } from "@/server/db/client";
import { getPageData } from "@/server/queries/page-data";
import { listTrendRecords } from "@/server/queries/trends";
import { AiBadge } from "@/ui/AiBadge";
import { workItemHref } from "@/ui/detail/parts";
import { ActionButton } from "@/ui/forms/ActionButton";
import { formatPercent, pluralise } from "@/ui/format";
import { CONFIDENCE_LABELS, HEALTH_LABELS, IMPORTANCE_LABELS, PRIORITY_LABELS } from "@/ui/labels";
import { WorkTypeMark } from "@/ui/Marks";
import { PageHeader } from "@/ui/PageHeader";
import { EmptyPortfolio } from "@/ui/SectionPlaceholder";
import { TrendChart, type ChartPoint } from "@/ui/TrendChart";
import { takeSnapshotAction } from "./actions";
import styles from "./trends.module.css";

function points(records: readonly TrendRecord[], read: (metrics: TrendMetrics) => number | null, display: (value: number) => string): ChartPoint[] {
  return trendSeries(records, read).map((point) => ({ ...point, display: point.value === null ? "No capacity" : display(point.value) }));
}

function ratingLabel(row: TrendWorkRow | null): string {
  if (row === null) return "Not then";
  if (row.rating === null) return "Not rated";
  return row.kind === "project" ? HEALTH_LABELS[row.rating as HealthRating] : CONFIDENCE_LABELS[row.rating as ConfidenceRating];
}

function shortfall(row: TrendWorkRow | null, settings: AppSettings): string {
  if (row === null) return "Not then";
  if (row.requiredMfte === null) return "Not set";
  const short = Math.max(0, row.requiredMfte - row.allocatedMfte);
  return short === 0 ? "None" : String(Number(mfteInDisplayUnit(short, settings).toFixed(1)));
}

function slip(row: TrendWorkRow | null): string {
  if (row === null) return "Not then";
  return row.slipDays === null ? "Not set" : pluralise(row.slipDays, "day");
}

export default function TrendsPage() {
  const { snapshot, settings, today } = getPageData();
  const records = listTrendRecords(getConnection().db);
  const latest = records.at(-1);
  const hasToday = latest?.takenOn === today;
  const changes = thresholdChanges(records);
  const inUnit = (mfte: number) => Number(mfteInDisplayUnit(mfte, settings).toFixed(1));
  const unit = capacityUnitLabel(settings.capacityDisplay);
  const count = (value: number) => String(value);

  const capacitySeries = [
    ...PRIORITIES.map((priority) => ({ key: priority, title: `${PRIORITY_LABELS[priority]} priority`, read: (metrics: TrendMetrics) => metrics.capacity.byPriority[priority] })),
    ...STRATEGIC_IMPORTANCE.map((importance) => ({ key: `importance-${importance}`, title: `${IMPORTANCE_LABELS[importance]} importance`, read: (metrics: TrendMetrics) => metrics.capacity.byImportance[importance] })),
  ];
  // One scale across the group, so these compare with one another at a glance.
  const capacityMax = niceMax(capacitySeries.flatMap((series) => trendSeries(records, (metrics) => inUnit(series.read(metrics))).map((point) => point.value)));
  // A line along zero says nothing a sentence can't, and there can be several of them.
  const isAlwaysZero = (series: (typeof capacitySeries)[number]) => records.every((record) => series.read(record.metrics) === 0);
  const utilisation = points(records, (metrics) => metrics.kpis.teamUtilisationPercent, (value) => `${Math.round(value)}%`);
  const flagMax = niceMax([...trendSeries(records, (metrics) => metrics.flags.act), ...trendSeries(records, (metrics) => metrics.flags.watch)].map((point) => point.value));
  const works = workTrends(records);

  return (
    <>
      <PageHeader
        title="Trends"
        intro={`How the portfolio has moved, from a snapshot taken when you open the app, at least ${settings.snapshotIntervalDays} days apart. Weeks the app wasn't opened show as gaps.`}
        actions={
          <>
            <Link href="/">Back to the dashboard</Link>
            {snapshot.workItems.length > 0 && !hasToday ? <ActionButton label="Take snapshot now" action={takeSnapshotAction} values={{}} /> : null}
          </>
        }
      />
      {snapshot.workItems.length === 0 && records.length === 0 ? (
        <EmptyPortfolio />
      ) : latest === undefined ? (
        <p className={styles.nothing}>No snapshots yet. The first is taken the next time the app opens, or you can take one now.</p>
      ) : (
        <>
          <p className={styles.note}>
            {pluralise(records.length, "snapshot")}, the latest on {formatCalendarDate(latest.takenOn)} ({daysBetween(latest.takenOn, today) === 0 ? "today" : pluralise(daysBetween(latest.takenOn, today), "day") + " ago"}).
            {records.length === 1 ? " A trend needs two, so this shows where things stand so far." : null}
            {changes.length > 0 ? ` Thresholds changed on ${changes.map(formatCalendarDate).join(", ")}, so figures either side aren't strictly comparable.` : null}
          </p>

          <section aria-labelledby="portfolio-title" className={styles.section}>
            <h2 id="portfolio-title" className={styles.sectionTitle}>
              Are things getting better?
            </h2>
            <div className={styles.charts}>
              <TrendChart title="Team utilisation" points={utilisation} yMax={niceMax([100, ...utilisation.map((point) => point.value)])} unit="%" reference={{ value: 100, label: "Full capacity, 100%" }} />
              <TrendChart title="Flags to act on" points={points(records, (metrics) => metrics.flags.act, count)} yMax={flagMax} unit="" />
              <TrendChart title="Flags to watch" points={points(records, (metrics) => metrics.flags.watch, count)} yMax={flagMax} unit="" />
              <TrendChart title="Overdue milestones" points={points(records, (metrics) => metrics.kpis.overdueMilestones, count)} yMax={niceMax(trendSeries(records, (metrics) => metrics.kpis.overdueMilestones).map((point) => point.value))} unit="" />
              <TrendChart title="Gates awaiting decision" points={points(records, (metrics) => metrics.kpis.gatesAwaitingDecision, count)} yMax={niceMax(trendSeries(records, (metrics) => metrics.kpis.gatesAwaitingDecision).map((point) => point.value))} unit="" />
            </div>
          </section>

          <section aria-labelledby="capacity-title" className={styles.section}>
            <h2 id="capacity-title" className={styles.sectionTitle}>
              Where capacity goes
            </h2>
            <p className={styles.note}>
              Allocated capacity in {unit}, all on one scale.
              {capacitySeries.some(isAlwaysZero) ? ` Nothing allocated throughout: ${capacitySeries.filter(isAlwaysZero).map((series) => series.title).join(", ")}.` : null}
            </p>
            <div className={styles.charts}>
              {capacitySeries.filter((series) => !isAlwaysZero(series)).map((series) => (
                <TrendChart key={series.key} title={series.title} points={points(records, (metrics) => inUnit(series.read(metrics)), count)} yMax={capacityMax} unit="" />
              ))}
            </div>
          </section>

          <section aria-labelledby="work-title" className={styles.section}>
            <h2 id="work-title" className={styles.sectionTitle}>
              Work: first snapshot against latest
            </h2>
            <p className={styles.note}>Comparing {formatCalendarDate(records[0]?.takenOn ?? latest.takenOn)} with {formatCalendarDate(latest.takenOn)}. Shortfall in {unit}.</p>
            <div className={styles.wrap} tabIndex={0} role="region" aria-label="Work, first snapshot against latest">
              <table className={styles.table}>
                <caption className={styles.visuallyHidden}>Each work item&apos;s rating, shortfall and schedule slip in the first snapshot and the latest</caption>
                <thead>
                  <tr>
                    <th scope="col">Work</th>
                    <th scope="col">Rating then</th>
                    <th scope="col">Rating now</th>
                    <th scope="col">Short then</th>
                    <th scope="col">Short now</th>
                    <th scope="col">Slip then</th>
                    <th scope="col">Slip now</th>
                  </tr>
                </thead>
                <tbody>
                  {works.map((item) => (
                    <tr key={item.id}>
                      <th scope="row">
                        <WorkTypeMark kind={item.kind} /> <Link href={workItemHref(item)}>{item.name}</Link>
                        {item.latest === null ? <div className={styles.note}>Finished, stopped or archived since</div> : null}
                      </th>
                      <td>{ratingLabel(item.first)}</td>
                      <td>{item.latest === null ? "Gone" : ratingLabel(item.latest)}</td>
                      <td>{shortfall(item.first, settings)}</td>
                      <td>{item.latest === null ? "Gone" : shortfall(item.latest, settings)}</td>
                      <td>{slip(item.first)}</td>
                      <td>{item.latest === null ? "Gone" : slip(item.latest)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <details className={styles.details}>
            <summary>Every figure, snapshot by snapshot</summary>
            <div className={styles.wrap} tabIndex={0} role="region" aria-label="Every figure, snapshot by snapshot">
              <table className={styles.table}>
                <caption className={styles.visuallyHidden}>All the charted figures for each snapshot, newest first</caption>
                <thead>
                  <tr>
                    <th scope="col">Snapshot</th>
                    <th scope="col">Utilisation</th>
                    <th scope="col">To act on</th>
                    <th scope="col">To watch</th>
                    <th scope="col">Overdue</th>
                    <th scope="col">Gates</th>
                    {capacitySeries.map((series) => (
                      <th key={series.key} scope="col">
                        {series.title}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {[...records].reverse().map((record) => (
                    <tr key={record.takenOn}>
                      <th scope="row">
                        {formatCalendarDate(record.takenOn)} {record.isByAi ? <AiBadge /> : null}
                      </th>
                      <td>{formatPercent(record.metrics.kpis.teamUtilisationPercent)}</td>
                      <td>{record.metrics.flags.act}</td>
                      <td>{record.metrics.flags.watch}</td>
                      <td>{record.metrics.kpis.overdueMilestones}</td>
                      <td>{record.metrics.kpis.gatesAwaitingDecision}</td>
                      {capacitySeries.map((series) => (
                        <td key={series.key}>{inUnit(series.read(record.metrics))}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </>
  );
}
