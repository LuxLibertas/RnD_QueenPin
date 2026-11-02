"use client";

import { useState } from "react";
import styles from "./forms.module.css";

export interface CriterionDraft {
  criterionId: string;
  metric: string;
  unit: string;
  baselineValue: number | null;
  targetValue: number | null;
}

const BLANK: CriterionDraft = { criterionId: "", metric: "", unit: "", baselineValue: null, targetValue: null };

/** Rows of success criteria. Removing a row leaves the criterion out of the new version; older versions keep it. */
export function CriteriaEditor({ initial = [] }: { initial?: readonly CriterionDraft[] }) {
  const [rows, setRows] = useState<readonly { key: number; draft: CriterionDraft }[]>(() =>
    (initial.length > 0 ? initial : [BLANK]).map((draft, key) => ({ key, draft })),
  );

  return (
    <fieldset className={styles.group}>
      <legend className={styles.label}>
        Success criteria <span className={styles.optional}>(optional)</span>
      </legend>
      <p className={styles.hint}>Quantitative where possible. With no numbers, only the metric is needed, and confidence carries the progress signal.</p>
      <div className={`${styles.criterionRow} ${styles.criterionHeader}`} aria-hidden="true">
        <span>Metric</span>
        <span>Unit</span>
        <span>Baseline</span>
        <span>Target</span>
      </div>
      {rows.map(({ key, draft }, index) => (
        <div key={key} className={styles.criterionRow}>
          <input type="hidden" name="criterionId" value={draft.criterionId} />
          <input name="metric" defaultValue={draft.metric} aria-label={`Criterion ${index + 1} metric`} className={styles.input} autoComplete="off" />
          <input name="unit" defaultValue={draft.unit} aria-label={`Criterion ${index + 1} unit`} className={styles.input} autoComplete="off" />
          <input name="baseline" type="number" step="any" defaultValue={draft.baselineValue ?? ""} aria-label={`Criterion ${index + 1} baseline`} className={styles.input} />
          <input name="target" type="number" step="any" defaultValue={draft.targetValue ?? ""} aria-label={`Criterion ${index + 1} target`} className={styles.input} />
        </div>
      ))}
      <div>
        <button type="button" className={styles.secondary} onClick={() => setRows((current) => [...current, { key: (current.at(-1)?.key ?? 0) + 1, draft: BLANK }])}>
          Add a criterion
        </button>
      </div>
    </fieldset>
  );
}
