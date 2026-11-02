import Link from "next/link";
import { personLoads } from "@/domain/portfolio";
import { teamUtilisationPercent } from "@/domain/utilisation";
import { getPageData } from "@/server/queries/page-data";
import { Badge } from "@/ui/Badge";
import { formatCapacity, formatPercent } from "@/ui/format";
import { PageHeader } from "@/ui/PageHeader";
import { EmptyPortfolio } from "@/ui/SectionPlaceholder";
import styles from "./people.module.css";

export default function PeoplePage() {
  const { snapshot, settings, today } = getPageData();
  const loads = personLoads(snapshot, today, settings);
  const display = (mfte: number) => formatCapacity(mfte, settings.capacityDisplay, settings.standardHoursPerWeek);
  const limit = 100 + settings.overAllocationTolerancePercent;
  const team = teamUtilisationPercent([...loads.values()]);

  return (
    <>
      <PageHeader title="People & Resources" intro={`Averages over the next ${settings.utilisationWindowDays} days, weekdays only. Leave reduces the capacity available.`} />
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
    </>
  );
}
