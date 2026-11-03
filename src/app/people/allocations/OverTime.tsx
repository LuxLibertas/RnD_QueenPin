import Link from "next/link";
import { AddAllocationPeriodPanel, AllocationPeriodPanel, RequirementPeriodPanel } from "@/app/_panels/allocation-panels";
import { mfteInDisplayUnit } from "@/app/_panels/person-panels";
import type { AllocationTimeline } from "@/domain/allocation-timeline";
import { formatMonth } from "@/domain/calendar-date";
import type { AppSettings } from "@/domain/settings";
import { Badge } from "@/ui/Badge";
import { workItemHref } from "@/ui/detail/parts";
import { formatPercent } from "@/ui/format";
import { WorkTypeMark } from "@/ui/Marks";
import styles from "./grid.module.css";

export function OverTime({ timeline, settings, today }: { timeline: AllocationTimeline; settings: AppSettings; today: string }) {
  // A month a period only partly covers averages to long decimals, which would read as false precision.
  const inUnit = (mfte: number) => Number(mfteInDisplayUnit(mfte, settings).toFixed(1));
  const blank = (mfte: number) => (mfte === 0 ? "" : inUnit(mfte));
  const workOptions = timeline.work.map((item) => ({ value: item.id, label: item.name }));
  const monthHeadings = timeline.months.map((month) => (
    <th key={month.month} scope="col" className={styles.month}>
      {formatMonth(month.month)}
    </th>
  ));

  return (
    <>
      <h2 className={styles.sectionTitle}>By person</h2>
      {/* Scrollable, so it must be reachable by keyboard too. */}
      <div className={styles.wrap} tabIndex={0} role="region" aria-label="Allocations by person over time">
        <table className={styles.table}>
          <caption className={styles.visuallyHidden}>Each person&apos;s planned time per month, with their utilisation</caption>
          <thead>
            <tr>
              <th scope="col" className={styles.corner}>
                Person and work
              </th>
              {monthHeadings}
              <th scope="col">
                <span className={styles.visuallyHidden}>Actions</span>
              </th>
            </tr>
          </thead>
          {timeline.people.map((person) => (
            <tbody key={person.id}>
              <tr className={styles.personRow}>
                <th scope="row" className={styles.person}>
                  <Link href={`/people/${person.id}`}>{person.name}</Link>
                </th>
                {person.months.map((month, index) => (
                  <td key={timeline.months[index]?.month} className={styles.figure}>
                    {formatPercent(month.load.utilisationPercent)} {month.isOverCapacity ? <Badge tone="warn">Over</Badge> : null}
                  </td>
                ))}
                <td>
                  <AddAllocationPeriodPanel personId={person.id} personName={person.name} workOptions={workOptions} settings={settings} today={today} />
                </td>
              </tr>
              {person.work.map((work) => (
                <tr key={work.workItemId}>
                  <th scope="row" className={`${styles.person} ${styles.workName}`}>
                    <WorkTypeMark kind={work.kind} /> <Link href={workItemHref({ id: work.workItemId, kind: work.kind })}>{work.name}</Link>
                  </th>
                  {work.months.map((mfte, index) => (
                    <td key={timeline.months[index]?.month} className={styles.figure}>
                      {blank(mfte)}
                    </td>
                  ))}
                  <td>
                    <AllocationPeriodPanel personId={person.id} personName={person.name} workItemId={work.workItemId} workItemName={work.name} periods={work.periods} settings={settings} today={today} />
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>

      <h2 className={styles.sectionTitle}>By work</h2>
      <div className={styles.wrap} tabIndex={0} role="region" aria-label="Allocated and required over time">
        <table className={styles.table}>
          <caption className={styles.visuallyHidden}>Each work item&apos;s allocated and required capacity per month</caption>
          <thead>
            <tr>
              <th scope="col" className={styles.corner}>
                Work
              </th>
              {monthHeadings}
              <th scope="col">
                <span className={styles.visuallyHidden}>Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {timeline.work.map((work) => (
              <tr key={work.id}>
                <th scope="row" className={`${styles.person} ${styles.wrappingName}`}>
                  <WorkTypeMark kind={work.kind} /> <Link href={workItemHref(work)}>{work.name}</Link>
                </th>
                {work.months.map((month, index) => (
                  <td key={timeline.months[index]?.month} className={styles.figure}>
                    {inUnit(month.allocatedMfte)} of {month.requiredMfte === null ? "not set" : inUnit(month.requiredMfte)} {month.isUnderResourced ? <Badge tone="warn">Short</Badge> : null}
                  </td>
                ))}
                <td>
                  <RequirementPeriodPanel workItemId={work.id} workItemName={work.name} periods={work.requirementPeriods} settings={settings} today={today} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
