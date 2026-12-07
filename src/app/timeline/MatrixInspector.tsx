"use client";

import { useState } from "react";
import { waitingReasons } from "@/domain/attention";
import { knockOnFor, linkRefusal, type DependencyEnd, type DependencyFacts, type KnockOn, type LinkFacts, type LinkRefusal, type LinkState } from "@/domain/dependencies";
import { cellKey, type DsmElement, type DsmModel, type Trace } from "@/domain/dsm";
import type { RippleEffect } from "@/domain/ripple";
import { DEPENDENCY_TYPES, type DependencyType } from "@/domain/vocabulary";
import { Badge, type Tone } from "@/ui/Badge";
import { formatDate, pluralise } from "@/ui/format";
import { DEPENDENCY_TYPE_VERBS, LINK_STATE_LABELS } from "@/ui/labels";
import { EventMark, WorkTypeMark } from "@/ui/Marks";
import type { MatrixSelection } from "./MatrixGrid";
import styles from "./matrix.module.css";

export const SLIP_CHOICES: readonly { days: number; label: string }[] = [
  { days: 7, label: "1 week" },
  { days: 14, label: "2 weeks" },
  { days: 28, label: "4 weeks" },
  { days: 56, label: "8 weeks" },
];

const STATE_TONES: Readonly<Record<LinkState, Tone>> = { met: "ok", pending: "info", knock_on: "warn", stopped: "danger" };

const REFUSALS: Readonly<Record<LinkRefusal, string>> = {
  same_item: "Something can't wait on itself.",
  duplicate: "This already waits on that directly.",
  loop: "That would make a loop: the column already waits on the row, directly or through something else.",
};

export interface EndNames {
  /** A name for any end, with its work item when it's a milestone. */
  describe: (end: DependencyEnd) => string;
}

export function hrefOf(end: DependencyEnd, kind: DsmElement["kind"]): string {
  if (end.kind === "milestone") return `/milestones/${end.id}`;
  return kind === "objective" ? `/objectives/${end.id}` : `/projects/${end.id}`;
}

function datesOf(element: DsmElement): string {
  if (element.kind === "milestone") return `Due ${formatDate(element.start)}`;
  if (element.isOpenEnded) return `From ${formatDate(element.start)}, with no target date`;
  return `${formatDate(element.start)} to ${formatDate(element.finish)}`;
}

const KIND_LABELS: Readonly<Record<DsmElement["kind"], string>> = { objective: "Objective", project: "Project", milestone: "Milestone" };

function Mark({ element }: { element: DsmElement }) {
  return element.kind === "milestone" ? <EventMark kind="milestone" /> : <WorkTypeMark kind={element.kind} />;
}

function LinkLine({ link, names, canEdit, isSaving, onRemove }: { link: LinkFacts; names: EndNames; canEdit: boolean; isSaving: boolean; onRemove: (link: LinkFacts) => void }) {
  return (
    <li className={styles.linkLine}>
      <span>
        <strong>{names.describe(link.blocked)}</strong> waits for <strong>{names.describe(link.blocker)}</strong> to {DEPENDENCY_TYPE_VERBS[link.type]}.
      </span>
      <span className={styles.linkMeta}>
        <Badge tone={STATE_TONES[link.state]}>{LINK_STATE_LABELS[link.state]}</Badge>
        {canEdit ? (
          <button type="button" className={styles.quiet} disabled={isSaving} onClick={() => onRemove(link)}>
            Remove
          </button>
        ) : null}
      </span>
    </li>
  );
}

function AddLink({ row, col, dependencies, isSaving, onAdd }: { row: DsmElement; col: DsmElement; dependencies: readonly DependencyFacts[]; isSaving: boolean; onAdd: (type: DependencyType, note: string) => Promise<boolean> }) {
  const [type, setType] = useState<DependencyType>("requires_completion");
  const [note, setNote] = useState("");
  const refusal = linkRefusal(dependencies, col.end, row.end);
  if (refusal !== null) return <p className={styles.refusal}>{REFUSALS[refusal]}</p>;
  return (
    <form
      className={styles.addForm}
      onSubmit={(event) => {
        event.preventDefault();
        // Cleared only once it's saved, so a refusal doesn't lose what was typed.
        void onAdd(type, note).then((isSaved) => {
          if (isSaved) setNote("");
        });
      }}
    >
      <label>
        {row.name} waits for {col.name} to
        <select value={type} onChange={(event) => setType(event.target.value as DependencyType)}>
          {DEPENDENCY_TYPES.map((value) => (
            <option key={value} value={value}>
              {DEPENDENCY_TYPE_VERBS[value]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Why (optional)
        <input value={note} onChange={(event) => setNote(event.target.value)} placeholder="What it needs from it" />
      </label>
      <button type="submit" className={styles.primary} disabled={isSaving}>
        Add dependency
      </button>
    </form>
  );
}

function Guide({ model }: { model: DsmModel }) {
  return (
    <div className={styles.guide}>
      <h2 className={styles.inspectorTitle}>Reading the matrix</h2>
      <ul>
        <li>Each row waits on the columns marked in it. Read across a row for what it needs, and down a column for what it holds up.</li>
        <li>Below the diagonal, something waits on what comes before it. A mark above the diagonal waits on something that comes later, which is worth a look.</li>
        <li>Click a name to trace its chains and preview a slip. Click a cell to see its links, or to add one.</li>
        <li>The matrix is one stop for Tab. Arrow keys move around it, Enter opens a name or a cell, and Escape clears the selection. On a name, Right shows its milestones and Left hides them.</li>
      </ul>
      {model.summary.links === 0 ? <p className={styles.hint}>Nothing on show is linked yet. Click any empty cell to make its row wait on its column.</p> : null}
    </div>
  );
}

interface InspectorProps {
  model: DsmModel;
  selection: MatrixSelection;
  dependencies: readonly DependencyFacts[];
  analysis: ReadonlyMap<string, KnockOn>;
  trace: Trace | null;
  ripple: readonly RippleEffect[];
  slipDays: number;
  onSlipDays: (days: number) => void;
  names: EndNames;
  canEdit: boolean;
  isSaving: boolean;
  notice: { message: string; isError: boolean } | null;
  onSelectElement: (key: string) => void;
  onToggle: (workItemId: string) => void;
  onAdd: (row: DsmElement, col: DsmElement, type: DependencyType, note: string) => Promise<boolean>;
  onRemove: (link: LinkFacts) => void;
}

export function MatrixInspector(props: InspectorProps) {
  const { model, selection, notice } = props;
  const byKey = new Map(model.elements.map((element, index) => [element.key, { element, index }]));
  const element = selection?.kind === "element" ? byKey.get(selection.key) : undefined;
  const row = selection?.kind === "cell" ? byKey.get(selection.rowKey) : undefined;
  const col = selection?.kind === "cell" ? byKey.get(selection.colKey) : undefined;

  return (
    <aside className={styles.inspector} aria-label="Matrix details">
      {/* Always there, so a screen reader announces what changes in it. */}
      <p className={notice ? `${styles.notice} ${notice.isError ? styles.noticeError : ""}` : styles.noticeEmpty} role="status">
        {notice?.message}
      </p>
      {element ? <ElementDetails {...props} element={element.element} index={element.index} /> : row && col ? <CellDetails {...props} row={row.element} rowIndex={row.index} col={col.element} colIndex={col.index} /> : <Guide model={model} />}
    </aside>
  );
}

function ElementDetails({ model, element, index, analysis, trace, ripple, slipDays, onSlipDays, names, canEdit, isSaving, onToggle, onSelectElement, onRemove }: InspectorProps & { element: DsmElement; index: number }) {
  const rowCells = model.cells.filter((cell) => cell.row === index);
  const colCells = model.cells.filter((cell) => cell.col === index);
  const waitsOn = rowCells.flatMap((cell) => cell.links);
  const holdsUp = colCells.flatMap((cell) => cell.links);
  // Elements against elements: a rolled-up cell can hold several links to one neighbour.
  const reachesFurther = trace !== null && (trace.upstream.size > rowCells.length || trace.downstream.size > colCells.length);
  const reasons = waitingReasons(knockOnFor(analysis, element.end));
  const onShow = new Set(model.elements.map((candidate) => candidate.key));

  return (
    <div>
      <p className={styles.kicker}>
        #{index + 1} · {KIND_LABELS[element.kind]}
      </p>
      <h2 className={styles.inspectorTitle}>
        <Mark element={element} /> {element.name}
      </h2>
      <p className={styles.muted}>{datesOf(element)}</p>
      <p className={styles.actions}>
        <a href={hrefOf(element.end, element.kind)}>Open {KIND_LABELS[element.kind].toLowerCase()}</a>
        {element.childCount > 0 ? (
          <button type="button" className={styles.quiet} onClick={() => onToggle(element.groupId)}>
            {element.isExpanded ? "Hide its milestones" : `Show its ${pluralise(element.childCount, "milestone")}`}
          </button>
        ) : null}
      </p>

      {reasons.length > 0 ? (
        <ul className={styles.reasons}>
          {reasons.map((reason) => (
            <li key={reason}>
              <Badge tone="warn">Knock-on</Badge> {reason}
            </li>
          ))}
        </ul>
      ) : null}

      {element.coupledGroup !== null ? (
        <p className={styles.callout}>
          <Badge tone="warn">Loop {element.coupledGroup}</Badge> This and the other rows marked Loop {element.coupledGroup} wait on each other.
          {model.elements.some((candidate) => candidate.coupledGroup === element.coupledGroup && candidate.childCount > 0 && !candidate.isExpanded) ? " Show their milestones to see which links make the loop: it may be a hand-off rather than a true circle." : ""}
        </p>
      ) : null}
      {element.internalLinks > 0 ? (
        <p className={styles.muted}>
          {pluralise(element.internalLinks, "link")} inside it, between it and its own milestones.{" "}
          {element.isExpanded ? "They involve milestones without a date, which have no row to draw them in." : "Expand it to see them."}
        </p>
      ) : null}

      <h3 className={styles.subTitle}>Waits on ({waitsOn.length})</h3>
      {waitsOn.length > 0 ? (
        <ul className={styles.links}>
          {waitsOn.map((link) => (
            <LinkLine key={link.id} link={link} names={names} canEdit={canEdit} isSaving={isSaving} onRemove={onRemove} />
          ))}
        </ul>
      ) : (
        <p className={styles.muted}>Nothing on show.</p>
      )}

      <h3 className={styles.subTitle}>Holds up ({holdsUp.length})</h3>
      {holdsUp.length > 0 ? (
        <ul className={styles.links}>
          {holdsUp.map((link) => (
            <LinkLine key={link.id} link={link} names={names} canEdit={canEdit} isSaving={isSaving} onRemove={onRemove} />
          ))}
        </ul>
      ) : (
        <p className={styles.muted}>Nothing on show.</p>
      )}
      {trace && reachesFurther ? (
        <p className={styles.muted}>
          Through chains: waits on {pluralise(trace.upstream.size, "item")} and holds up {pluralise(trace.downstream.size, "item")}, marked Upstream and Downstream.
        </p>
      ) : null}

      <section className={styles.ripple} aria-labelledby="ripple-title">
        <h3 id="ripple-title" className={styles.subTitle}>
          If it slipped
        </h3>
        <div role="group" aria-label="Slip by" className={styles.segmented}>
          {SLIP_CHOICES.map((choice) => (
            <button key={choice.days} type="button" aria-pressed={slipDays === choice.days} onClick={() => onSlipDays(choice.days)}>
              {choice.label}
            </button>
          ))}
        </div>
        {ripple.length > 0 ? (
          <ul className={styles.rippleList}>
            {ripple.map((effect) => {
              const key = `${effect.end.kind}:${effect.end.id}`;
              return (
                <li key={key}>
                  {onShow.has(key) ? (
                    <button type="button" className={styles.linkButton} onClick={() => onSelectElement(key)}>
                      {names.describe(effect.end)}
                    </button>
                  ) : (
                    <span>{names.describe(effect.end)}</span>
                  )}
                  <span className={styles.rippleDates}>
                    {formatDate(effect.from)} to {formatDate(effect.to)}, <strong>{pluralise(effect.days, "day")} later</strong>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className={styles.muted}>Nothing else would move: whatever waits on it has room, or it&rsquo;s already finished.</p>
        )}
        <p className={styles.hint}>A preview only. Nothing is saved, and forecasts stay yours to change.</p>
      </section>
    </div>
  );
}

function CellDetails({ model, row, rowIndex, col, colIndex, dependencies, names, canEdit, isSaving, onAdd, onRemove, onSelectElement }: InspectorProps & { row: DsmElement; rowIndex: number; col: DsmElement; colIndex: number }) {
  const cell = model.cells.find((candidate) => cellKey(candidate.row, candidate.col) === cellKey(rowIndex, colIndex));
  const reverse = model.cells.find((candidate) => cellKey(candidate.row, candidate.col) === cellKey(colIndex, rowIndex));
  return (
    <div>
      <p className={styles.kicker}>
        Row {rowIndex + 1} · column {colIndex + 1}
      </p>
      <h2 className={styles.inspectorTitle}>
        <button type="button" className={styles.linkButton} onClick={() => onSelectElement(row.key)}>
          {row.name}
        </button>{" "}
        and{" "}
        <button type="button" className={styles.linkButton} onClick={() => onSelectElement(col.key)}>
          {col.name}
        </button>
      </h2>
      {cell ? (
        <ul className={styles.links}>
          {cell.links.map((link) => (
            <LinkLine key={link.id} link={link} names={names} canEdit={canEdit} isSaving={isSaving} onRemove={onRemove} />
          ))}
        </ul>
      ) : (
        <p className={styles.muted}>
          {row.name} doesn&rsquo;t wait on {col.name}.{reverse ? ` It's the other way round: see row ${colIndex + 1}.` : ""}
        </p>
      )}
      {canEdit ? (
        <>
          <h3 className={styles.subTitle}>Add a dependency</h3>
          <AddLink key={`${row.key}|${col.key}`} row={row} col={col} dependencies={dependencies} isSaving={isSaving} onAdd={(type, note) => onAdd(row, col, type, note)} />
        </>
      ) : null}
    </div>
  );
}
