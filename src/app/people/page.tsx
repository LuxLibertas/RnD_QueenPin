import Link from "next/link";
import { NewPersonPanel } from "@/app/_panels/person-panels";
import { buildAttention, skillGapReason, solePersonReason } from "@/domain/attention";
import { personResourceRows, sharedScaleMfte, workResourceRows } from "@/domain/resource-views";
import { resourceConsumption } from "@/domain/resource-consumption";
import { findSinglePointsOfFailure } from "@/domain/single-point-of-failure";
import { nextDaysWindow, teamUtilisationPercent } from "@/domain/utilisation";
import { getConnection } from "@/server/db/client";
import { getConsumptionFacts } from "@/server/queries/consumption";
import { listArchivedPeople } from "@/server/queries/details";
import { getPageData } from "@/server/queries/page-data";
import { AllocationBar, AllocationBarKey } from "@/ui/AllocationBar";
import { Badge } from "@/ui/Badge";
import { workItemHref } from "@/ui/detail/parts";
import { FilterTabs } from "@/ui/FilterTabs";
import { formatCapacity, formatPercent } from "@/ui/format";
import { WorkTypeMark } from "@/ui/Marks";
import { PageHeader } from "@/ui/PageHeader";
import { EmptyPortfolio } from "@/ui/SectionPlaceholder";
import { Consumption } from "./Consumption";
import styles from "./people.module.css";

export default async function PeoplePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const view = params.view === "work" || params.view === "consumption" ? params.view : "person";
  const { snapshot, settings, today } = getPageData();
  const display = (mfte: number) => formatCapacity(mfte, settings.capacityDisplay, settings.standardHoursPerWeek);
  const people = personResourceRows(snapshot, today, settings);
  const work = workResourceRows(snapshot, today, settings);
  const scaleMfte = sharedScaleMfte(people);
  const team = teamUtilisationPercent(people.map((row) => row.load));
  const warnings = buildAttention(snapshot, today, settings).resources;
  const singlePoints = findSinglePointsOfFailure(snapshot, nextDaysWindow(today, settings.utilisationWindowDays));
  const archived = listArchivedPeople(getConnection().db);

  return (
    <>
      <PageHeader
        title="People & Resources"
        intro={view === "consumption" ? `What was planned and really spent over the last ${settings.planningHorizonMonths} months.` : `Averages over the next ${settings.utilisationWindowDays} days, weekdays only. Leave reduces the capacity available.`}
        actions={
          <>
            <Link href="/people/scenarios">What-if scenarios</Link>
            <Link href="/people/allocations">Edit allocations</Link>
            <NewPersonPanel settings={settings} defaultOpen={params.new === "1"} />
          </>
        }
      />
      {snapshot.people.length === 0 ? (
        <EmptyPortfolio />
      ) : (
        <>
          <FilterTabs
            label="Resource view"
            tabs={[
              { label: "By person", href: "/people", isCurrent: view === "person" },
              { label: "By work", href: "/people?view=work", isCurrent: view === "work" },
              { label: "Planned vs actual", href: "/people?view=consumption", isCurrent: view === "consumption" },
            ]}
          />
          {view === "consumption" ? (
            <Consumption report={resourceConsumption(getConsumptionFacts(getConnection().db), today, settings.planningHorizonMonths)} people={snapshot.people.map((person) => ({ value: person.id, label: person.name }))} settings={settings} />
          ) : view === "person" ? (
            <>
              <AllocationBarKey />
              <div className={styles.wrap}>
                <table className={styles.table}>
                  <caption className={styles.visuallyHidden}>People and their utilisation, most stretched first</caption>
                  <thead>
                    <tr>
                      <th scope="col">Person</th>
                      <th scope="col" className={styles.barColumn}>
                        Allocation
                      </th>
                      <th scope="col">Capacity</th>
                      <th scope="col">Available</th>
                      <th scope="col">Allocated</th>
                      <th scope="col">Utilisation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {people.map((row) => {
                      const reasons = warnings.find((item) => item.key === `person:${row.id}`)?.reasons ?? [];
                      return (
                        <tr key={row.id}>
                          <th scope="row">
                            <Link href={`/people/${row.id}`}>{row.name}</Link>
                            <div className={styles.note}>{row.role}</div>
                          </th>
                          <td>
                            <AllocationBar row={row} scaleMfte={scaleMfte} display={display} />
                            {row.segments.length === 0 ? (
                              <p className={styles.note}>Nothing allocated.</p>
                            ) : (
                              <ul className={styles.segments}>
                                {row.segments.map((segment) => (
                                  <li key={segment.workItemId}>
                                    <WorkTypeMark kind={segment.kind} /> <Link href={workItemHref({ id: segment.workItemId, kind: segment.kind })}>{segment.name}</Link> {display(segment.mfte)}
                                  </li>
                                ))}
                              </ul>
                            )}
                            {reasons.length > 0 ? (
                              <ul className={styles.warnings}>
                                {reasons.map((reason) => (
                                  <li key={reason}>{reason}</li>
                                ))}
                              </ul>
                            ) : null}
                          </td>
                          <td className={styles.figure}>{display(row.load.capacityMfte)}</td>
                          <td className={styles.figure}>{display(row.load.effectiveCapacityMfte)}</td>
                          <td className={styles.figure}>{display(row.load.allocatedMfte)}</td>
                          <td>
                            <div className={styles.utilisation}>
                              <span>{formatPercent(row.load.utilisationPercent)}</span>
                              {row.isOverCapacity ? <Badge tone="warn">Over capacity</Badge> : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th scope="row" colSpan={5}>
                        Team
                      </th>
                      <td>{formatPercent(team)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </>
          ) : work.length === 0 ? (
            <p className={styles.nothing}>No current work.</p>
          ) : (
            <div className={`${styles.wrap} ${styles.afterTabs}`}>
              <table className={styles.table}>
                <caption className={styles.visuallyHidden}>Current work and who is on it, biggest shortfall first</caption>
                <thead>
                  <tr>
                    <th scope="col">Work</th>
                    <th scope="col">People and shares</th>
                    <th scope="col">Allocated</th>
                    <th scope="col">Required</th>
                    <th scope="col">Shortfall</th>
                  </tr>
                </thead>
                <tbody>
                  {work.map((row) => (
                    <tr key={row.id}>
                      <th scope="row">
                        <WorkTypeMark kind={row.kind} /> <Link href={workItemHref(row)}>{row.name}</Link>
                        {row.isCritical ? <div className={styles.note}>Critical</div> : null}
                        {row.solePerson ? <div className={styles.warning}>{solePersonReason(row.solePerson)}</div> : null}
                      </th>
                      <td>
                        {row.people.length === 0 ? (
                          <span className={styles.note}>Nobody allocated</span>
                        ) : (
                          <ul className={styles.segments}>
                            {row.people.map((person) => (
                              <li key={person.id}>
                                <Link href={`/people/${person.id}`}>{person.name}</Link> {display(person.mfte)}
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className={styles.figure}>{display(row.resources.allocatedMfte)}</td>
                      <td className={styles.figure}>{row.resources.requiredMfte === null ? "Not set" : display(row.resources.requiredMfte)}</td>
                      <td className={styles.figure}>{row.shortfallMfte > 0 ? <Badge tone="warn">Short by {display(row.shortfallMfte)}</Badge> : <span className={styles.note}>None</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {view === "consumption" ? null : (
            <section id="single-points" aria-labelledby="single-points-title" className={styles.singlePoints}>
              <h2 id="single-points-title" className={styles.sectionTitle}>
                Single points of failure
              </h2>
              {singlePoints.skills.length === 0 && singlePoints.people.length === 0 ? (
                <p className={styles.nothing}>No critical work depends on one person.</p>
              ) : (
                <ul className={styles.singlePointList}>
                  {singlePoints.skills.map((gap) => (
                    <li key={gap.skillId}>
                      <strong>{gap.skillName}:</strong> {skillGapReason(gap)}
                    </li>
                  ))}
                  {singlePoints.people.map((sole) => (
                    <li key={sole.workItem.id}>
                      <strong>{sole.workItem.name}:</strong> {solePersonReason(sole)}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
      {archived.length > 0 ? (
        <details className={styles.archived}>
          <summary>Archived people ({archived.length})</summary>
          <ul>
            {archived.map((person) => (
              <li key={person.id}>
                <Link href={`/people/${person.id}`}>{person.name}</Link>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}
