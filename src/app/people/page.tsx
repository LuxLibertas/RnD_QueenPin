import Link from "next/link";
import { NewPersonPanel } from "@/app/_panels/person-panels";
import { personLoads } from "@/domain/portfolio";
import { teamUtilisationPercent } from "@/domain/utilisation";
import { getConnection } from "@/server/db/client";
import { listArchivedPeople } from "@/server/queries/details";
import { getPageData } from "@/server/queries/page-data";
import { Badge } from "@/ui/Badge";
import { formatCapacity, formatPercent } from "@/ui/format";
import { PageHeader } from "@/ui/PageHeader";
import { EmptyPortfolio } from "@/ui/SectionPlaceholder";
import styles from "./people.module.css";

export default async function PeoplePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const { snapshot, settings, today } = getPageData();
  const loads = personLoads(snapshot, today, settings);
  const display = (mfte: number) => formatCapacity(mfte, settings.capacityDisplay, settings.standardHoursPerWeek);
  const limit = 100 + settings.overAllocationTolerancePercent;
  const team = teamUtilisationPercent([...loads.values()]);
  const archived = listArchivedPeople(getConnection().db);

  return (
    <>
      <PageHeader
        title="People & Resources"
        intro={`Averages over the next ${settings.utilisationWindowDays} days, weekdays only. Leave reduces the capacity available.`}
        actions={
          <>
            <Link href="/people/allocations">Edit allocations</Link>
            <NewPersonPanel settings={settings} defaultOpen={params.new === "1"} />
          </>
        }
      />
      {snapshot.people.length === 0 ? (
        <EmptyPortfolio />
      ) : (
        <div className={styles.wrap}>
          <table className={styles.table}>
            <caption className={styles.visuallyHidden}>People and their utilisation</caption>
            <thead>
              <tr>
                <th scope="col">Person</th>
                <th scope="col">Role</th>
                <th scope="col">Capacity</th>
                <th scope="col">Available</th>
                <th scope="col">Allocated</th>
                <th scope="col">Utilisation</th>
              </tr>
            </thead>
            <tbody>
              {snapshot.people.map((person) => {
                const load = loads.get(person.id);
                const utilisation = load?.utilisationPercent ?? null;
                return (
                  <tr key={person.id}>
                    <th scope="row">
                      <Link href={`/people/${person.id}`}>{person.name}</Link>
                    </th>
                    <td>{person.role}</td>
                    <td>{display(person.capacityMfte)}</td>
                    <td>{display(load?.effectiveCapacityMfte ?? 0)}</td>
                    <td>{display(load?.allocatedMfte ?? 0)}</td>
                    <td>
                      <div className={styles.utilisation}>
                        <span>{formatPercent(utilisation)}</span>
                        {utilisation !== null && utilisation > limit ? <Badge tone="warn">Over capacity</Badge> : null}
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
