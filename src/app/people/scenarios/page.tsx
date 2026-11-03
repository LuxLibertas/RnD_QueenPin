import Link from "next/link";
import { NewScenarioPanel } from "@/app/_panels/scenario-panels";
import { getConnection } from "@/server/db/client";
import { getPageData } from "@/server/queries/page-data";
import { listScenarios } from "@/server/queries/scenarios";
import { formatDateTime, pluralise } from "@/ui/format";
import { SCENARIO_STATUS_LABELS } from "@/ui/labels";
import { PageHeader } from "@/ui/PageHeader";
import { EmptyPortfolio } from "@/ui/SectionPlaceholder";
import styles from "./scenarios.module.css";

export default function ScenariosPage() {
  const { snapshot } = getPageData();
  const scenarios = listScenarios(getConnection().db);

  return (
    <>
      <PageHeader
        title="What-if scenarios"
        intro="Try a change to who works on what, and see what it does to capacity and other work before committing."
        actions={
          <>
            <Link href="/people">Back to people</Link>
            {snapshot.people.length > 0 ? <NewScenarioPanel /> : null}
          </>
        }
      />
      {snapshot.people.length === 0 ? (
        <EmptyPortfolio />
      ) : scenarios.length === 0 ? (
        <p className={styles.nothing}>No scenarios yet. Create one to try a move without touching the plan.</p>
      ) : (
        <ul className={styles.list}>
          {scenarios.map((scenario) => (
            <li key={scenario.id} className={styles.listItem}>
              <div>
                <Link href={`/people/scenarios/${scenario.id}`}>{scenario.name}</Link>
                {scenario.description ? <div className={styles.note}>{scenario.description}</div> : null}
              </div>
              <div className={styles.note}>
                {SCENARIO_STATUS_LABELS[scenario.status]}
                {`, ${pluralise(scenario.lineCount, "line")}, `}
                {scenario.resolvedAt ? `settled ${formatDateTime(scenario.resolvedAt)}` : `created ${formatDateTime(scenario.createdAt)}`}
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
