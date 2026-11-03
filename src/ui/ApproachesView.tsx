import Link from "next/link";
import { approachesFor, countApproaches, isCurrentApproach } from "@/domain/approach-evidence";
import { isCurrentWork, type PortfolioSnapshot } from "@/domain/portfolio";
import { Badge } from "./Badge";
import { workItemHref } from "./detail/parts";
import { formatApproachCounts, formatDate } from "./format";
import { HYPOTHESIS_LABELS, OUTCOME_LABELS } from "./labels";
import { WorkTypeMark } from "./Marks";
import { EmptyPortfolio } from "./SectionPlaceholder";
import styles from "./ApproachesView.module.css";

/** What supports continuing each current approach: its evidence, how recent that is, and what the last gate said. */
export function ApproachesView({ snapshot }: { snapshot: PortfolioSnapshot }) {
  const objectives = snapshot.workItems.filter((item) => item.kind === "objective" && isCurrentWork(item));
  if (objectives.length === 0) return <EmptyPortfolio />;
  return (
    <div className={styles.groups}>
      {objectives.map((objective) => {
        const approaches = approachesFor(snapshot.approaches, snapshot.gates, objective.id);
        return (
          <section key={objective.id} id={`objective-${objective.id}`} aria-label={objective.name} className={styles.group}>
            <h2 className={styles.title}>
              <WorkTypeMark kind="objective" /> <Link href={workItemHref(objective)}>{objective.name}</Link>
            </h2>
            <p className={styles.summary}>{formatApproachCounts(countApproaches(snapshot.approaches, objective.id))}</p>
            {approaches.length === 0 ? null : (
              <div className={styles.wrap}>
                <table className={styles.table}>
                  <caption className={styles.visuallyHidden}>Approaches to {objective.name}, current ones first</caption>
                  <thead>
                    <tr>
                      <th scope="col">Approach</th>
                      <th scope="col">Status</th>
                      <th scope="col">Evidence</th>
                      <th scope="col">Latest evidence</th>
                      <th scope="col">Latest decision at a linked gate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {approaches.map((approach) => (
                      <tr key={approach.id} className={isCurrentApproach(approach.status) ? undefined : styles.notCurrent}>
                        <th scope="row">{approach.statement}</th>
                        <td>{HYPOTHESIS_LABELS[approach.status]}</td>
                        <td>{isCurrentApproach(approach.status) && approach.evidenceCount === 0 ? <Badge tone="warn">No evidence</Badge> : approach.evidenceCount}</td>
                        <td>{approach.latestEvidenceOn === null ? "None" : formatDate(approach.latestEvidenceOn)}</td>
                        <td>{approach.latestOutcome === null ? "None yet" : `${OUTCOME_LABELS[approach.latestOutcome]}, ${formatDate(approach.latestOutcomeOn)}`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
