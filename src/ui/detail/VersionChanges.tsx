import type { TextChange, VersionDiff } from "@/domain/version-diff";
import { Badge } from "@/ui/Badge";
import { formatMeasure } from "@/ui/format";
import styles from "./detail.module.css";

const FIELD_LABELS: Readonly<Record<TextChange["field"], string>> = {
  description: "Description",
  rationale: "Rationale",
  targetOutcome: "Target outcome",
};

function measure(value: number | null, unit: string): string {
  return value === null ? "none" : formatMeasure(value, unit);
}

/** What this version changed from the one before: text before and after, and criteria added, removed and changed. */
export function VersionChanges({ diff }: { diff: VersionDiff }) {
  if (diff.isEmpty) return <p className={`${styles.muted} ${styles.small}`}>No change to the wording or the criteria.</p>;
  return (
    <div className={styles.versionChanges}>
      <div className={styles.small}>
        Changes from version {diff.fromVersion} {diff.targetMoved ? <Badge tone="warn">Target moved</Badge> : null}
      </div>
      <ul className={styles.changeList}>
        {diff.changedCriteria.map((change) => (
          <li key={change.criterionId}>
            <strong className={styles.changeName}>{change.metric}</strong>
            {change.previousMetric !== null ? ` (was "${change.previousMetric}")` : ""}
            {change.target !== null ? `: target ${measure(change.target.before, change.previousUnit)} to ${measure(change.target.after, change.unit)}` : ""}
            {change.baseline !== null ? `${change.target !== null ? "," : ":"} baseline ${measure(change.baseline.before, change.previousUnit)} to ${measure(change.baseline.after, change.unit)}` : ""}
            {change.target === null && change.baseline === null && change.previousUnit !== change.unit ? `: unit "${change.previousUnit}" to "${change.unit}"` : ""}
          </li>
        ))}
        {diff.addedCriteria.map((criterion) => (
          <li key={criterion.criterionId}>
            <strong className={styles.changeName}>Added:</strong> {criterion.metric}
            {criterion.targetValue !== null ? `, target ${formatMeasure(criterion.targetValue, criterion.unit)}` : ""}
          </li>
        ))}
        {diff.removedCriteria.map((criterion) => (
          <li key={criterion.criterionId}>
            <strong className={styles.changeName}>Removed:</strong> {criterion.metric}
            {criterion.targetValue !== null ? `, target ${formatMeasure(criterion.targetValue, criterion.unit)}` : ""}
          </li>
        ))}
        {diff.textChanges.map((change) => (
          <li key={change.field}>
            <strong className={styles.changeName}>{FIELD_LABELS[change.field]}</strong>
            <div className={styles.beforeAfter}>
              <div>
                <span className={styles.beforeAfterLabel}>Before</span> {change.before || "Nothing"}
              </div>
              <div>
                <span className={styles.beforeAfterLabel}>After</span> {change.after || "Nothing"}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
