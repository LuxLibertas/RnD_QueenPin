import Link from "next/link";
import type { RiskCell, RiskMatrixCell } from "@/domain/risks";
import { pluralise } from "@/ui/format";
import styles from "./register.module.css";

/** Shade rises with score, stopping where the ink on top still reads well. One hue, so it reads as "more", not as a status. */
function shadePercent(score: number): number {
  return Math.round((score / 25) * 65);
}

function Cell({ cell, selected }: { cell: RiskMatrixCell; selected: RiskCell | null }) {
  const isSelected = selected?.probability === cell.probability && selected.impact === cell.impact;
  const label = `Probability ${cell.probability}, impact ${cell.impact}: ${pluralise(cell.count, "risk")}, score ${cell.score}${cell.isCritical ? ", critical" : ""}`;
  const className = `${styles.cell} ${cell.isCritical ? styles.critical : ""}`;
  const style = { backgroundColor: `color-mix(in srgb, var(--accent) ${shadePercent(cell.score)}%, var(--surface))` };
  return (
    <td className={styles.matrixCell}>
      {cell.count > 0 ? (
        <Link href={isSelected ? "/risks-decisions" : `/risks-decisions?p=${cell.probability}&i=${cell.impact}`} className={className} style={style} aria-label={label} aria-current={isSelected ? "true" : undefined} title={label}>
          {cell.count}
        </Link>
      ) : (
        <span className={className} style={style} title={label} />
      )}
    </td>
  );
}

export function RiskMatrix({ matrix, selected, criticalScore }: { matrix: readonly (readonly RiskMatrixCell[])[]; selected: RiskCell | null; criticalScore: number }) {
  const impacts = matrix[0]?.map((cell) => cell.impact) ?? [];
  return (
    <figure className={styles.matrix}>
      <div className={styles.matrixFrame}>
        <span className={styles.yAxis}>Probability</span>
        <table className={styles.matrixTable}>
          <caption className={styles.visuallyHidden}>Risks by probability and impact. Choose a number to list those risks.</caption>
          <thead>
            <tr>
              <td />
              {impacts.map((impact) => (
                <th key={impact} scope="col">
                  {impact}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matrix.map((row) => (
              <tr key={row[0]?.probability}>
                <th scope="row">{row[0]?.probability}</th>
                {row.map((cell) => (
                  <Cell key={cell.impact} cell={cell} selected={selected} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <figcaption className={styles.matrixKey}>
        <span>Impact, left to right from lowest to highest.</span>
        <span className={styles.keyItem}>
          <span className={`${styles.keySwatch} ${styles.critical}`} aria-hidden="true" /> Outlined: critical, a score of {criticalScore} or more
        </span>
      </figcaption>
    </figure>
  );
}
