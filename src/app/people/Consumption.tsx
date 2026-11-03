import Link from "next/link";
import { RecordActualPanel } from "@/app/_panels/allocation-panels";
import { capacityUnitLabel, mfteInDisplayUnit } from "@/app/_panels/person-panels";
import { formatMonth } from "@/domain/calendar-date";
import type { ResourceConsumption } from "@/domain/resource-consumption";
import type { AppSettings } from "@/domain/settings";
import { Badge } from "@/ui/Badge";
import { workItemHref } from "@/ui/detail/parts";
import { WorkTypeMark } from "@/ui/Marks";
import styles from "./people.module.css";

export function Consumption({ report, people, settings }: { report: ResourceConsumption; people: readonly { value: string; label: string }[]; settings: AppSettings }) {
  // A month a period only partly covers averages to long decimals, which would read as false precision.
  const inUnit = (mfte: number) => Number(mfteInDisplayUnit(mfte, settings).toFixed(1));
  const monthOptions = [...report.months].reverse().map((month) => ({ value: month.month, label: formatMonth(month.month) }));
  // The last month that has finished is the usual one to correct.
  const defaultMonth = monthOptions[1]?.value ?? monthOptions[0]?.value ?? "";

  return (
    <div className={styles.afterTabs}>
      <p className={styles.note}>
        Averages per weekday, in {capacityUnitLabel(settings.capacityDisplay)}. Nothing is measured here: a month reads &quot;as planned&quot; until someone says otherwise, so correct only the ones that went differently. Time on work since stopped stays as planned until corrected, because the app doesn&apos;t know the day it really stopped.
      </p>
      {report.work.length === 0 ? (
        <p className={styles.nothing}>Nothing was planned or recorded in the last {settings.planningHorizonMonths} months.</p>
      ) : (
        <div className={styles.wrap} tabIndex={0} role="region" aria-label="Planned against actual">
          <table className={styles.table}>
            <caption className={styles.visuallyHidden}>Time planned and really spent per month, by work item and person</caption>
            <thead>
              <tr>
                <th scope="col">Work and people</th>
                {report.months.map((month) => (
                  <th key={month.month} scope="col" className={styles.figure}>
                    {formatMonth(month.month)}
                  </th>
                ))}
                <th scope="col">
                  <span className={styles.visuallyHidden}>Actions</span>
                </th>
              </tr>
            </thead>
            {report.work.map((item) => (
              <tbody key={item.id}>
                <tr className={styles.groupRow}>
                  <th scope="row">
                    <WorkTypeMark kind={item.kind} /> <Link href={workItemHref(item)}>{item.name}</Link> {item.isArchived ? <Badge tone="neutral">Archived</Badge> : !item.isCurrent ? <Badge tone="neutral">Stopped</Badge> : null}
                  </th>
                  {item.months.map((month, index) => (
                    <td key={report.months[index]?.month} className={styles.figure}>
                      {inUnit(month.actualMfte)} of {month.requiredMfte === null ? "not set" : inUnit(month.requiredMfte)}
                      <div className={styles.note}>{month.isCorrected ? `corrected, planned ${inUnit(month.plannedMfte)}` : "as planned"}</div>
                    </td>
                  ))}
                  <td>
                    <RecordActualPanel people={people} workItemId={item.id} workItemName={item.name} months={monthOptions} defaultMonth={defaultMonth} settings={settings} />
                  </td>
                </tr>
                {item.people.map((person) => (
                  <tr key={person.personId}>
                    <th scope="row" className={styles.indented}>
                      <Link href={`/people/${person.personId}`}>{person.personName}</Link> {person.isPersonArchived ? <span className={styles.note}>(archived)</span> : null}
                    </th>
                    {person.months.map((month, index) => (
                      <td key={report.months[index]?.month} className={styles.figure}>
                        {month.plannedMfte === 0 && !month.isCorrected ? "" : inUnit(month.actualMfte)}
                        {month.isCorrected ? <div className={styles.note}>{`planned ${inUnit(month.plannedMfte)}${month.note ? `: ${month.note}` : ""}`}</div> : null}
                      </td>
                    ))}
                    <td>
                      <RecordActualPanel person={{ id: person.personId, name: person.personName }} people={people} workItemId={item.id} workItemName={item.name} months={monthOptions} defaultMonth={defaultMonth} settings={settings} />
                    </td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </div>
  );
}
