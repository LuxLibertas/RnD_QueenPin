import type { PersonResourceRow } from "@/domain/resource-views";
import styles from "./AllocationBar.module.css";

function percentOf(mfte: number, scaleMfte: number): number {
  return scaleMfte === 0 ? 0 : (mfte / scaleMfte) * 100;
}

/**
 * One block per work item against a line for what's available, all on the team's shared scale. Anything past the line
 * is hatched, so going over doesn't rely on colour. The names and figures sit beside it as text.
 */
export function AllocationBar({ row, scaleMfte, display }: { row: PersonResourceRow; scaleMfte: number; display: (mfte: number) => string }) {
  const { allocatedMfte, effectiveCapacityMfte } = row.load;
  const overrun = Math.max(0, allocatedMfte - effectiveCapacityMfte);
  const label = `${display(allocatedMfte)} allocated, against ${display(effectiveCapacityMfte)} available`;
  return (
    <div role="img" aria-label={label} className={styles.bar}>
      {row.segments.map((segment) => (
        <span key={segment.workItemId} className={styles.segment} title={`${segment.name}: ${display(segment.mfte)}`} style={{ width: `calc(${percentOf(segment.mfte, scaleMfte)}% - 2px)` }} />
      ))}
      {overrun > 0 ? <span className={styles.overrun} style={{ left: `${percentOf(effectiveCapacityMfte, scaleMfte)}%`, width: `${percentOf(overrun, scaleMfte)}%` }} /> : null}
      <span className={styles.capacity} style={{ left: `${percentOf(effectiveCapacityMfte, scaleMfte)}%` }} />
    </div>
  );
}

export function AllocationBarKey() {
  return (
    <div className={styles.key}>
      <span className={styles.keyItem}>
        <span className={styles.keySegment} aria-hidden="true" /> A block for each work item
      </span>
      <span className={styles.keyItem}>
        <span className={styles.keyLine} aria-hidden="true" /> Capacity available
      </span>
      <span className={styles.keyItem}>
        <span className={styles.keyOverrun} aria-hidden="true" /> Allocated beyond capacity
      </span>
    </div>
  );
}
