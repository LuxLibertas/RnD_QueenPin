"use client";

import { memo, useEffect, useMemo, useRef } from "react";
import type { CalendarDate } from "@/domain/calendar-date";
import type { LinkState } from "@/domain/dependencies";
import { cellKey, isOnTrace, positionIn, type DsmCell, type DsmElement, type DsmModel, type Trace } from "@/domain/dsm";
import { pluralise } from "@/ui/format";
import { LINK_STATE_LABELS } from "@/ui/labels";
import { EventMark, WorkTypeMark } from "@/ui/Marks";
import styles from "./matrix.module.css";

export type MatrixSelection = { kind: "element"; key: string } | { kind: "cell"; rowKey: string; colKey: string } | null;

/** A place in the grid by index. Column -1 is the row's header, its name. */
export interface GridPosition {
  r: number;
  c: number;
}

/** A shape per state, so the matrix never depends on colour alone. */
export function StateGlyph({ state, size = 14 }: { state: LinkState; size?: number }) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true" focusable="false" className={styles[`glyph_${state}`]}>
      {state === "met" ? (
        <path d="M3.5 8.5 6.5 11.5 12.5 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      ) : state === "pending" ? (
        <circle cx="8" cy="8" r="4" fill="currentColor" />
      ) : state === "knock_on" ? (
        <path d="M8 2 14.5 13.5h-13z" fill="currentColor" />
      ) : (
        <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      )}
    </svg>
  );
}

/** The element's dates on the window every row shares, so the row headers read as a small Gantt. */
function Strip({ element, window, today }: { element: DsmElement; window: { start: CalendarDate; end: CalendarDate }; today: CalendarDate }) {
  const at = (date: CalendarDate) => positionIn(window, date) * 100;
  const finish = element.finish ?? (element.isOpenEnded ? window.end : null);
  return (
    <svg className={styles.strip} viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <line x1={at(today)} x2={at(today)} y1={0} y2={12} className={styles.stripToday} vectorEffect="non-scaling-stroke" />
      {element.kind !== "milestone" && element.start !== null && finish !== null ? (
        <rect x={at(element.start)} y={3.5} width={Math.max(0.8, at(finish) - at(element.start))} height={5} rx={element.kind === "objective" ? 2.5 : 0.8} className={element.kind === "objective" ? styles.stripObjective : styles.stripProject} vectorEffect="non-scaling-stroke" />
      ) : null}
      {element.markers.map((marker) => (
        <line key={marker.id} x1={at(marker.date)} x2={at(marker.date)} y1={marker.kind === "gate" ? 0.5 : 2} y2={marker.kind === "gate" ? 11.5 : 10} className={marker.kind === "gate" ? styles.stripGate : styles.stripMilestone} vectorEffect="non-scaling-stroke" />
      ))}
    </svg>
  );
}

function cellLabel(row: DsmElement, col: DsmElement, cell: DsmCell | undefined, isDiagonal: boolean): string {
  if (isDiagonal) return `${row.name} (itself)`;
  if (!cell) return `${row.name} and ${col.name}: no link`;
  const count = cell.links.length > 1 ? ` (${pluralise(cell.links.length, "link")})` : "";
  return `${row.name} waits on ${col.name}${count}: ${LINK_STATE_LABELS[cell.state]}`;
}

interface GridProps {
  model: DsmModel;
  today: CalendarDate;
  selection: MatrixSelection;
  trace: Trace | null;
  /** Days later, per element, if the selected element slipped. */
  ripple: ReadonlyMap<string, number>;
  focus: GridPosition;
  onCell: (position: GridPosition) => void;
  onElement: (key: string) => void;
  onToggle: (workItemId: string) => void;
  onFocus: (position: GridPosition) => void;
  onClear: () => void;
  onHover: (position: GridPosition | null) => void;
}

const MOVES: Readonly<Record<string, [number, number]>> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

const NAVIGABLE = new Set(["gridcell", "rowheader"]);

/**
 * The matrix itself, as a treegrid, because its rows expand. Hover only moves two bands by CSS variables, so the grid
 * doesn't re-render under the pointer. Names and cells share one tab stop, and the keys follow the ARIA treegrid
 * pattern: on a name, Right expands and Left collapses or goes to the parent; elsewhere, arrows move.
 */
export const MatrixGrid = memo(function MatrixGrid({ model, today, selection, trace, ripple, focus, onCell, onElement, onToggle, onFocus, onClear, onHover }: GridProps) {
  const frameRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const { elements } = model;
  const count = elements.length;
  const cells = useMemo(() => new Map(model.cells.map((cell) => [cellKey(cell.row, cell.col), cell])), [model.cells]);
  const groupSizes = useMemo(() => {
    const sizes = new Map<string, number>();
    for (const element of elements) sizes.set(element.groupId, (sizes.get(element.groupId) ?? 0) + 1);
    return sizes;
  }, [elements]);

  const indexOf = (key: string) => elements.findIndex((element) => element.key === key);
  const selectedIndex = selection?.kind === "element" ? indexOf(selection.key) : -1;
  const selectedKey = selection?.kind === "element" ? selection.key : null;
  const selectedRow = selection?.kind === "cell" ? indexOf(selection.rowKey) : selectedIndex;
  const selectedCol = selection?.kind === "cell" ? indexOf(selection.colKey) : selectedIndex;

  // Keyboard moves take the browser's focus along, but only if it was already in the grid.
  useEffect(() => {
    const grid = gridRef.current;
    const active = document.activeElement;
    if (!grid || !(active instanceof HTMLElement) || !grid.contains(active) || !NAVIGABLE.has(active.getAttribute("role") ?? "")) return;
    const target = grid.querySelector<HTMLElement>(`[data-r="${focus.r}"][data-c="${focus.c}"]`);
    if (target && target !== active) target.focus();
  }, [focus]);

  function positionOf(target: EventTarget | null, selector = "[data-r]"): GridPosition | null {
    const cell = target instanceof Element ? target.closest<HTMLElement>(selector) : null;
    if (!cell) return null;
    return { r: Number(cell.dataset.r), c: Number(cell.dataset.c) };
  }

  function hover(position: GridPosition | null) {
    const frame = frameRef.current;
    if (!frame) return;
    if (position === null) {
      frame.removeAttribute("data-hover");
    } else {
      // On a name, only the row lights up: there's no column to follow.
      frame.setAttribute("data-hover", position.c < 0 ? "row" : "on");
      frame.style.setProperty("--hover-row", String(position.r));
      frame.style.setProperty("--hover-col", String(position.c));
    }
    onHover(position);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (!NAVIGABLE.has((event.target as HTMLElement).getAttribute("role") ?? "") || count === 0) return;
    const row = elements[focus.r];
    const clampRow = (value: number) => Math.min(count - 1, Math.max(0, value));
    const clampCol = (value: number) => Math.min(count - 1, Math.max(-1, value));
    const canExpand = row !== undefined && !row.isChild && row.childCount > 0;
    const move = MOVES[event.key];
    let next: GridPosition | null = null;
    if (focus.c < 0 && row && event.key === "ArrowRight" && canExpand && !row.isExpanded) {
      event.preventDefault();
      onToggle(row.groupId);
      return;
    } else if (focus.c < 0 && row && event.key === "ArrowLeft") {
      event.preventDefault();
      if (canExpand && row.isExpanded) onToggle(row.groupId);
      else if (row.isChild) next = { r: Math.max(0, indexOf(`workItem:${row.groupId}`)), c: -1 };
      if (next === null) return;
    } else if (move) next = { r: clampRow(focus.r + move[0]), c: clampCol(focus.c + move[1]) };
    else if (event.key === "Home") next = event.ctrlKey ? { r: 0, c: -1 } : { r: focus.r, c: -1 };
    else if (event.key === "End") next = event.ctrlKey ? { r: count - 1, c: count - 1 } : { r: focus.r, c: count - 1 };
    else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onCell(focus);
      return;
    } else if (event.key === "Escape") {
      onClear();
      return;
    }
    if (next === null) return;
    event.preventDefault();
    onFocus(next);
    hover(next);
  }

  return (
    <div ref={frameRef} className={styles.frame} style={{ "--count": count } as React.CSSProperties} onPointerLeave={() => hover(null)}>
      <div
        ref={gridRef}
        role="treegrid"
        aria-label="Dependency matrix: each row waits on the columns marked in it"
        aria-rowcount={count + 1}
        aria-colcount={count + 1}
        className={styles.grid}
        onPointerOver={(event) => {
          const position = positionOf(event.target, '[role="gridcell"]');
          if (position) hover(position);
        }}
        onClick={(event) => {
          // The buttons in a name handle their own clicks.
          if (event.target instanceof Element && event.target.closest("button")) return;
          const position = positionOf(event.target);
          if (position) onCell(position);
        }}
        // A click or a script can put the focus anywhere, so the roving tab stop follows it.
        onFocus={(event) => {
          const position = positionOf(event.target);
          if (position && (position.r !== focus.r || position.c !== focus.c)) onFocus(position);
        }}
        onKeyDown={onKeyDown}
      >
        <div role="row" className={styles.headRow} aria-rowindex={1}>
          <div role="columnheader" className={styles.corner} aria-colindex={1}>
            <span>Row waits on column</span>
          </div>
          {elements.map((element, c) => (
            <div key={element.key} role="columnheader" aria-colindex={c + 2} aria-label={`${c + 1}: ${element.name}`} title={element.name} className={`${styles.colHead} ${c === selectedCol ? styles.colHeadSelected : ""}`}>
              {c + 1}
            </div>
          ))}
        </div>

        {elements.map((element, r) => {
          const traceRole = selectedKey === null || trace === null ? null : trace.upstream.has(element.key) ? "Upstream" : trace.downstream.has(element.key) ? "Downstream" : null;
          const later = ripple.get(element.key);
          return (
            <div key={element.key} role="row" aria-rowindex={r + 2} aria-level={element.isChild ? 2 : 1} aria-expanded={!element.isChild && element.childCount > 0 ? element.isExpanded : undefined} className={styles.row}>
              <div
                role="rowheader"
                aria-colindex={1}
                data-r={r}
                data-c={-1}
                tabIndex={focus.r === r && focus.c === -1 ? 0 : -1}
                className={`${styles.rowHead} ${element.isChild ? styles.rowHeadChild : ""} ${r === selectedRow ? styles.rowHeadSelected : ""}`}
              >
                <span className={styles.number}>{r + 1}</span>
                {element.isChild ? (
                  <span className={styles.disclosureSpace} />
                ) : (
                  // Out of the tab order, like the name: the row header is the stop, and its row carries aria-expanded.
                  <button
                    type="button"
                    tabIndex={-1}
                    className={styles.disclosure}
                    aria-label={`${element.isExpanded ? "Collapse" : "Expand"} ${element.name}`}
                    disabled={element.childCount === 0}
                    onClick={() => onToggle(element.groupId)}
                  >
                    <svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true" className={element.isExpanded ? styles.chevronOpen : undefined}>
                      <path d="M3 1.5 7 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                )}
                {element.kind === "milestone" ? <EventMark kind="milestone" /> : <WorkTypeMark kind={element.kind} />}
                <button type="button" tabIndex={-1} className={styles.name} aria-pressed={element.key === selectedKey} title={element.name} onClick={() => onElement(element.key)}>
                  {element.name}
                </button>
                {element.coupledGroup !== null ? <span className={`${styles.chip} ${styles.chipCoupled}`}>Loop {element.coupledGroup}</span> : null}
                {traceRole ? <span className={`${styles.chip} ${traceRole === "Upstream" ? styles.chipUp : styles.chipDown}`}>{traceRole}</span> : null}
                {later !== undefined ? (
                  <span className={`${styles.chip} ${styles.chipRipple}`} aria-label={`Would land ${pluralise(later, "day")} later`}>
                    +{later}d
                  </span>
                ) : null}
                <Strip element={element} window={model.window} today={today} />
              </div>

              {elements.map((col, c) => {
                const cell = cells.get(cellKey(r, c));
                const isDiagonal = r === c;
                const isSameGroup = !isDiagonal && element.groupId === col.groupId && (groupSizes.get(element.groupId) ?? 0) > 1;
                const isCoupled = !isDiagonal && element.coupledGroup !== null && element.coupledGroup === col.coupledGroup;
                const isLine = r === selectedRow || c === selectedCol;
                const isDim = cell !== undefined && selectedKey !== null && trace !== null && !isOnTrace(element.key, col.key, selectedKey, trace) && r !== selectedIndex && c !== selectedIndex;
                const isSelected = selection?.kind === "cell" && r === selectedRow && c === selectedCol;
                const className = [
                  styles.cell,
                  isDiagonal ? styles.diagonal : "",
                  isSameGroup ? styles.sameGroup : "",
                  isCoupled ? styles.coupled : "",
                  cell ? styles[`cell_${cell.state}`] : "",
                  isLine ? styles.line : "",
                  isDim ? styles.dim : "",
                  isSelected ? styles.selected : "",
                  c > r && cell ? styles.above : "",
                ].join(" ");
                return (
                  <div key={col.key} role="gridcell" aria-colindex={c + 2} aria-selected={isSelected} aria-label={cellLabel(element, col, cell, isDiagonal)} data-r={r} data-c={c} tabIndex={focus.r === r && focus.c === c ? 0 : -1} className={className}>
                    {cell ? (
                      <>
                        <StateGlyph state={cell.state} />
                        {cell.links.length > 1 ? <span className={styles.count}>{cell.links.length}</span> : null}
                      </>
                    ) : isDiagonal ? (
                      <span className={styles.diagonalMark} aria-hidden="true" />
                    ) : null}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      <div className={styles.hoverRow} aria-hidden="true" />
      <div className={styles.hoverCol} aria-hidden="true" />
    </div>
  );
});
