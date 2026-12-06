"use client";

import Link from "next/link";
import { startTransition, useActionState } from "react";
import { setRequirementAction } from "@/app/projects/actions";
import { IDLE_RESULT } from "@/ui/action-result";
import { Badge } from "@/ui/Badge";
import { formatPercent } from "@/ui/format";
import { heatBackground } from "@/ui/heat";
import { WorkTypeMark } from "@/ui/Marks";
import { setAllocationAction } from "../actions";
import styles from "./grid.module.css";

export interface GridColumn {
  id: string;
  name: string;
  kind: "objective" | "project";
  total: number;
  required: number | null;
}

export interface GridRow {
  id: string;
  name: string;
  utilisation: number | null;
  isOver: boolean;
  cells: Readonly<Record<string, number>>;
}

function workItemHref(column: GridColumn): string {
  return `/${column.kind === "objective" ? "objectives" : "projects"}/${column.id}`;
}

/**
 * Saves when focus leaves the box, and only if the value actually changed. With `isHeat`, a saved share of a person
 * deepens the box, so the pattern of who works on what shows without reading the numbers.
 */
function NumberCell({ label, value, onCommit, isEmptyZero = true, isHeat = false }: { label: string; value: number | null; onCommit: (value: string) => void; isEmptyZero?: boolean; isHeat?: boolean }) {
  const shown = value === null || (isEmptyZero && value === 0) ? "" : String(value);
  // Values are % FTE, so a whole person is full heat.
  const heat = isHeat && value !== null && value > 0 ? { backgroundColor: heatBackground(value / 100) } : undefined;
  return (
    <input
      // A new saved value rebuilds the box, so it always shows what's in the database.
      key={shown}
      type="number"
      min={0}
      step="any"
      defaultValue={shown}
      aria-label={label}
      placeholder="–"
      className={styles.cell}
      style={heat}
      onBlur={(event) => {
        if (event.target.value !== shown) onCommit(event.target.value === "" ? "0" : event.target.value);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
    />
  );
}

export function AllocationGrid({ rows, columns }: { rows: readonly GridRow[]; columns: readonly GridColumn[] }) {
  const [allocationResult, saveAllocation] = useActionState(setAllocationAction, IDLE_RESULT);
  const [requirementResult, saveRequirement] = useActionState(setRequirementAction, IDLE_RESULT);
  const failure = [allocationResult, requirementResult].find((result) => result.status === "error");

  function commitAllocation(personId: string, workItemId: string, value: string) {
    const formData = new FormData();
    formData.set("personId", personId);
    formData.set("workItemId", workItemId);
    formData.set("value", value);
    startTransition(() => saveAllocation(formData));
  }

  function commitRequirement(id: string, value: string) {
    const formData = new FormData();
    formData.set("id", id);
    formData.set("value", value);
    startTransition(() => saveRequirement(formData));
  }

  return (
    <>
      {failure?.status === "error" ? (
        <p role="alert" className={styles.error}>
          <strong>Not saved:</strong> {failure.message}
        </p>
      ) : null}
      {/* Scrollable, so it must be reachable by keyboard too. */}
      <div className={styles.wrap} tabIndex={0} role="region" aria-label="Allocation grid">
        <table className={styles.table}>
          <caption className={styles.visuallyHidden}>Allocations by person and work item</caption>
          <thead>
            <tr>
              <th scope="col" className={styles.corner}>
                Person
              </th>
              {columns.map((column) => (
                <th key={column.id} scope="col" className={styles.column}>
                  <span className={styles.columnName}>
                    <WorkTypeMark kind={column.kind} />
                    <Link href={workItemHref(column)}>{column.name}</Link>
                  </span>
                </th>
              ))}
              <th scope="col" className={styles.utilisation}>
                Utilisation today
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th scope="row" className={styles.person}>
                  <Link href={`/people/${row.id}`}>{row.name}</Link>
                </th>
                {columns.map((column) => (
                  <td key={column.id}>
                    <NumberCell label={`${row.name} on ${column.name}`} value={row.cells[column.id] ?? 0} onCommit={(value) => commitAllocation(row.id, column.id, value)} isHeat />
                  </td>
                ))}
                <td className={`${styles.utilisation} ${row.isOver ? styles.over : ""}`}>
                  {formatPercent(row.utilisation)} {row.isOver ? <Badge tone="warn">Over</Badge> : null}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" className={styles.person}>
                Allocated
              </th>
              {columns.map((column) => (
                <td key={column.id} className={styles.total}>
                  {column.total}
                </td>
              ))}
              <td />
            </tr>
            <tr>
              <th scope="row" className={styles.person}>
                Required
              </th>
              {columns.map((column) => (
                <td key={column.id}>
                  <NumberCell label={`Required on ${column.name}`} value={column.required} onCommit={(value) => commitRequirement(column.id, value)} />
                  {column.required !== null && column.total < column.required ? <Badge tone="warn">Short</Badge> : null}
                </td>
              ))}
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </>
  );
}
