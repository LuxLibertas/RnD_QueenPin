import Link from "next/link";
import { loadScaleMaxPercent, type TeamLoadRow } from "@/domain/dashboard-summary";
import { ToneIcon } from "../Badge";
import { formatPercent } from "../format";
import styles from "./TeamLoad.module.css";

function percentOf(value: number, scaleMax: number): string {
  return `${((Math.min(value, scaleMax) / scaleMax) * 100).toFixed(2)}%`;
}

function valueText(row: TeamLoadRow): string {
  // No capacity in the window: leave throughout, or no capacity set. Work booked anyway is over capacity.
  if (row.utilisationPercent === null) return row.isOverCapacity ? "Booked, no capacity" : formatPercent(null);
  return formatPercent(row.utilisationPercent);
}

/** One bar per person against a 100% line, the most loaded first. Each row opens that person. */
export function TeamLoad({ rows, windowDays }: { rows: readonly TeamLoadRow[]; windowDays: number }) {
  const scaleMax = loadScaleMaxPercent(rows);
  const full = percentOf(100, scaleMax);
  return (
    <div className={styles.panel}>
      <p className={styles.caption}>
        Booked share of available time, next {windowDays} days. The line is 100%,{" "}
        <span className={styles.overText}>
          <ToneIcon tone="danger" size={10} /> over capacity
        </span>
        .
      </p>
      <ul className={styles.rows}>
        {rows.map((row) => (
          <li key={row.personId}>
            <Link href={`/people/${row.personId}`} className={styles.row}>
              <span className={styles.name}>{row.name}</span>
              <span className={styles.track} aria-hidden="true">
                {row.utilisationPercent === null ? null : (
                  <span className={`${styles.bar} ${row.isOverCapacity ? styles.over : ""}`} style={{ width: percentOf(row.utilisationPercent, scaleMax) }} />
                )}
                <span className={styles.fullLine} style={{ left: full }} />
              </span>
              <span className={`${styles.value} ${row.isOverCapacity ? styles.overText : ""}`}>
                {row.isOverCapacity ? <ToneIcon tone="danger" size={10} /> : null}
                {valueText(row)}
                {row.isOverCapacity ? <span className={styles.visuallyHidden}> over capacity</span> : null}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
