"use client";

import { useCallback, useMemo, useState, useTransition } from "react";
import { addDependencyAction, removeDependencyAction } from "@/app/timeline/actions";
import type { CalendarDate } from "@/domain/calendar-date";
import { analyseDependencies, type DependencyEnd, type LinkFacts } from "@/domain/dependencies";
import { buildDsm, DSM_ORDERS, rippleOnShow, traceFrom, type DsmElement, type DsmOrder } from "@/domain/dsm";
import type { PortfolioSnapshot } from "@/domain/portfolio";
import { rippleOf } from "@/domain/ripple";
import type { TimelineRow } from "@/domain/timeline";
import type { DependencyType } from "@/domain/vocabulary";
import { IDLE_RESULT } from "@/ui/action-result";
import { Badge } from "@/ui/Badge";
import { pluralise } from "@/ui/format";
import { LINK_STATE_LABELS } from "@/ui/labels";
import { MatrixGrid, StateGlyph, type GridPosition, type MatrixSelection } from "./MatrixGrid";
import { MatrixInspector, SLIP_CHOICES, type EndNames } from "./MatrixInspector";
import styles from "./matrix.module.css";

const ORDER_LABELS: Readonly<Record<DsmOrder, string>> = { plan: "As planned", date: "By date", flow: "By flow" };

const ORDER_NOTES: Readonly<Record<DsmOrder, string>> = {
  plan: "In the Gantt's order. Shaded blocks on the diagonal are work items with their milestones, and marks outside them are hand-offs between pieces of work.",
  date: "By start date, so the diagonal runs through time. A mark above it waits on something that starts later.",
  flow: "By flow: each row waits only on rows above it, so work at the same depth can run side by side. Hatched blocks are loops: work that waits on each other.",
};

type PlanGraph = Pick<PortfolioSnapshot, "dependencies" | "milestones" | "workItems">;

function endFormData(end: DependencyEnd): string {
  return `${end.kind}:${end.id}`;
}

/**
 * The Portfolio Timeline as a design structure matrix (ADR 0009). It reads the Gantt's rows and links, and writes
 * through the same dependency actions, so the two views can't disagree.
 */
export function DependencyMatrix({
  arrange,
  rows,
  links,
  graph,
  today,
  canEdit = false,
}: {
  /** The arrangement in the URL when the page was rendered. */
  arrange: DsmOrder;
  rows: readonly TimelineRow[];
  links: readonly LinkFacts[];
  graph: PlanGraph;
  today: CalendarDate;
  canEdit?: boolean;
}) {
  const [order, setOrder] = useState<DsmOrder>(arrange);
  // A navigation that brings a different arrangement, such as a link, wins over the one chosen here.
  const [arrangeSeen, setArrangeSeen] = useState(arrange);
  if (arrange !== arrangeSeen) {
    setArrangeSeen(arrange);
    setOrder(arrange);
  }
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [onlyLinked, setOnlyLinked] = useState(false);
  const [selection, setSelection] = useState<MatrixSelection>(null);
  // By key, not index: expanding or collapsing reorders the rows by date or flow, and the focus must stay on its item.
  // A null row is the first; a null column is the row's name, where Tab first lands.
  const [focusAt, setFocusAt] = useState<{ rowKey: string | null; colKey: string | null }>({ rowKey: null, colKey: null });
  const [hovered, setHovered] = useState<GridPosition | null>(null);
  const [slipDays, setSlipDays] = useState<number>(SLIP_CHOICES[1]?.days ?? 14);
  const [notice, setNotice] = useState<{ message: string; isError: boolean } | null>(null);
  const [isSaving, startSaving] = useTransition();

  const milestoneParents = useMemo(() => new Map(graph.milestones.map((milestone) => [milestone.id, milestone.workItemId])), [graph.milestones]);
  const model = useMemo(() => buildDsm({ rows, links, milestoneParents, expanded, order, onlyLinked, today }), [rows, links, milestoneParents, expanded, order, onlyLinked, today]);
  const analysis = useMemo(() => analyseDependencies(graph, today), [graph, today]);
  const count = model.elements.length;
  // The grid can shrink under the focus, after a collapse or a filter, so the focus is held inside it.
  // Memoised, because a new object each render would re-render the whole grid under the pointer. Anything no longer on
  // show falls back to the first row, or the row's name.
  const focus = useMemo((): GridPosition => {
    const indexOf = (key: string | null) => (key === null ? -1 : model.elements.findIndex((element) => element.key === key));
    return { r: Math.max(0, indexOf(focusAt.rowKey)), c: indexOf(focusAt.colKey) };
  }, [focusAt, model.elements]);
  const onFocus = useCallback(
    (position: GridPosition) => setFocusAt({ rowKey: model.elements[position.r]?.key ?? null, colKey: position.c < 0 ? null : (model.elements[position.c]?.key ?? null) }),
    [model.elements],
  );

  const selectedElement = selection?.kind === "element" ? model.elements.find((element) => element.key === selection.key) : undefined;
  const trace = useMemo(() => (selectedElement ? traceFrom(model, selectedElement.key) : null), [model, selectedElement]);
  const ripple = useMemo(() => (selectedElement ? rippleOf(graph, selectedElement.end, slipDays, today) : []), [graph, selectedElement, slipDays, today]);
  const rippleByElement = useMemo(() => rippleOnShow(model.elements, milestoneParents, ripple, selectedElement?.key ?? ""), [ripple, model.elements, milestoneParents, selectedElement]);

  const names: EndNames = useMemo(() => {
    const items = new Map(graph.workItems.map((item) => [item.id, item.name]));
    const milestones = new Map(graph.milestones.map((milestone) => [milestone.id, milestone]));
    return {
      describe: (end) => {
        if (end.kind === "workItem") return items.get(end.id) ?? "Archived work";
        const milestone = milestones.get(end.id);
        if (!milestone) return "An archived milestone";
        const parent = items.get(milestone.workItemId);
        return parent ? `${milestone.name} (${parent})` : milestone.name;
      },
    };
  }, [graph.workItems, graph.milestones]);

  // A selection that's no longer on show, after a collapse or a filter, is dropped rather than left pointing at nothing.
  const liveSelection = useMemo((): MatrixSelection => {
    const present = new Set(model.elements.map((element) => element.key));
    if (selection === null) return null;
    if (selection.kind === "element") return present.has(selection.key) ? selection : null;
    return present.has(selection.rowKey) && present.has(selection.colKey) ? selection : null;
  }, [selection, model.elements]);

  const onCell = useCallback(
    (position: GridPosition) => {
      const row = model.elements[position.r];
      if (!row) return;
      onFocus(position);
      setNotice(null);
      // A name toggles, as clicking it does. A diagonal cell is the item itself.
      if (position.c < 0) {
        setSelection((current) => (current?.kind === "element" && current.key === row.key ? null : { kind: "element", key: row.key }));
        return;
      }
      const col = model.elements[position.c];
      if (!col) return;
      setSelection(position.r === position.c ? { kind: "element", key: row.key } : { kind: "cell", rowKey: row.key, colKey: col.key });
    },
    [model.elements, onFocus],
  );
  // A notice is about the selection it was made in, so it goes when the selection changes.
  const onElement = useCallback((key: string) => {
    setNotice(null);
    setSelection((current) => (current?.kind === "element" && current.key === key ? null : { kind: "element", key }));
  }, []);
  const onToggle = useCallback(
    (workItemId: string) =>
      setExpanded((current) => {
        const next = new Set(current);
        if (next.has(workItemId)) next.delete(workItemId);
        else next.add(workItemId);
        return next;
      }),
    [],
  );
  const onClear = useCallback(() => {
    setNotice(null);
    setSelection(null);
  }, []);

  /**
   * Switches at once, and records the choice in the URL so the view can be bookmarked. Next keeps its router in step
   * with replaceState, so this costs no trip to the server.
   */
  function arrangeBy(option: DsmOrder) {
    setOrder(option);
    const params = new URLSearchParams(window.location.search);
    if (option === "plan") params.delete("arrange");
    else params.set("arrange", option);
    window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}`);
  }

  /** Resolves to whether it worked, so a form can keep what was typed when it didn't. */
  function run(action: typeof addDependencyAction, formData: FormData, fallback: string): Promise<boolean> {
    return new Promise((resolve) => {
      startSaving(async () => {
        const result = await action(IDLE_RESULT, formData);
        setNotice(result.status === "error" ? { message: result.message || fallback, isError: true } : result.status === "success" ? { message: result.message, isError: false } : null);
        resolve(result.status === "success");
      });
    });
  }

  function addLink(row: DsmElement, col: DsmElement, type: DependencyType, note: string): Promise<boolean> {
    const formData = new FormData();
    formData.set("self", endFormData(row.end));
    formData.set("direction", "waits_on");
    formData.set("other", endFormData(col.end));
    formData.set("type", type);
    formData.set("note", note);
    return run(addDependencyAction, formData, "That dependency couldn't be added.");
  }

  function removeLink(link: LinkFacts) {
    const formData = new FormData();
    formData.set("id", link.id);
    void run(removeDependencyAction, formData, "That dependency couldn't be removed.");
  }

  const hoverText = (() => {
    if (hovered === null) return null;
    const row = model.elements[hovered.r];
    if (!row) return null;
    if (hovered.c < 0) return `${hovered.r + 1}. ${row.name}. Enter traces it${row.childCount > 0 && !row.isChild ? `, and Right and Left show and hide its milestones` : ""}.`;
    const col = model.elements[hovered.c];
    if (!col) return null;
    if (hovered.r === hovered.c) return `${hovered.r + 1}. ${row.name}`;
    const cell = model.cells.find((candidate) => candidate.row === hovered.r && candidate.col === hovered.c);
    if (!cell) return `${hovered.r + 1}. ${row.name} doesn't wait on ${hovered.c + 1}. ${col.name}${canEdit ? ". Click to add a dependency." : "."}`;
    return `${hovered.r + 1}. ${row.name} waits on ${hovered.c + 1}. ${col.name}: ${LINK_STATE_LABELS[cell.state]}${cell.links.length > 1 ? `, ${pluralise(cell.links.length, "link")}` : ""}`;
  })();

  const { summary } = model;
  // A filter can hide rows that are still open, so only those on show count towards "Collapse all".
  const isAnyExpanded = rows.some((row) => expanded.has(row.id));
  const hasMilestones = model.elements.some((element) => element.childCount > 0);

  return (
    <div className={styles.matrixView}>
      <div className={styles.toolbar}>
        <div role="group" aria-label="Arrange" className={styles.segmented}>
          {DSM_ORDERS.map((option) => (
            <button key={option} type="button" aria-pressed={order === option} onClick={() => arrangeBy(option)}>
              {ORDER_LABELS[option]}
            </button>
          ))}
        </div>
        <div className={styles.toolbarGroup}>
          <button type="button" className={styles.toggle} aria-pressed={onlyLinked} onClick={() => setOnlyLinked(!onlyLinked)}>
            Only linked work
          </button>
          <button type="button" className={styles.toggle} disabled={!hasMilestones} onClick={() => setExpanded(isAnyExpanded ? new Set() : new Set(rows.map((row) => row.id)))}>
            {isAnyExpanded ? "Collapse all" : "Expand all"}
          </button>
        </div>
      </div>
      <p className={styles.orderNote}>{ORDER_NOTES[order]}</p>

      <ul className={styles.stats} aria-label="Matrix summary">
        <li>
          <strong>{summary.links}</strong> {summary.links === 1 ? "link" : "links"}, {summary.crossWork} between work items
        </li>
        {summary.knockOns > 0 ? (
          <li>
            <Badge tone="warn">{pluralise(summary.knockOns, "knock-on")}</Badge>
          </li>
        ) : null}
        {summary.stopped > 0 ? (
          <li>
            <Badge tone="danger">{pluralise(summary.stopped, "wait")} on stopped work</Badge>
          </li>
        ) : null}
        {summary.coupledGroups > 0 ? (
          <li>
            <Badge tone="warn">{pluralise(summary.coupledGroups, "loop")}</Badge>
          </li>
        ) : null}
        {order !== "flow" && summary.againstOrder > 0 ? (
          <li>
            <strong>{summary.againstOrder}</strong> above the diagonal
          </li>
        ) : null}
        {summary.stages > 1 ? (
          <li>
            Longest chain: <strong>{summary.stages}</strong> stages
          </li>
        ) : null}
        {summary.mostWaitedOn ? (
          <li>
            Most waited on: <strong>{summary.mostWaitedOn.name}</strong> ({summary.mostWaitedOn.count})
          </li>
        ) : null}
      </ul>

      <div className={styles.layout}>
        <div className={styles.matrixColumn}>
          <p className={styles.readout} aria-hidden="true">
            {hoverText ?? "Point at a cell to read it. Click a name or a cell for details."}
          </p>
          {count === 0 ? (
            <p className={styles.muted}>Nothing on show is linked. Turn off &ldquo;Only linked work&rdquo; to see everything.</p>
          ) : (
            <div className={styles.scroll}>
              <MatrixGrid model={model} today={today} selection={liveSelection} trace={trace} ripple={rippleByElement} focus={focus} onCell={onCell} onElement={onElement} onToggle={onToggle} onFocus={onFocus} onClear={onClear} onHover={setHovered} />
            </div>
          )}
          <ul className={styles.legend} aria-label="Matrix legend">
            {(["pending", "knock_on", "stopped", "met"] as const).map((state) => (
              <li key={state}>
                <span className={`${styles.legendCell} ${styles[`cell_${state}`]}`}>
                  <StateGlyph state={state} size={12} />
                </span>
                {LINK_STATE_LABELS[state]}
              </li>
            ))}
            <li>
              <span className={`${styles.legendCell} ${styles.sameGroup}`} /> Inside one work item
            </li>
            <li>
              <span className={`${styles.legendCell} ${styles.coupled}`} /> Loop: waiting on each other
            </li>
            <li>A number: several links rolled up into a collapsed item</li>
            <li>Strip by each name: its dates, with today as a red line</li>
          </ul>
        </div>
        <MatrixInspector
          model={model}
          selection={liveSelection}
          dependencies={graph.dependencies}
          analysis={analysis}
          trace={trace}
          ripple={ripple}
          slipDays={slipDays}
          onSlipDays={setSlipDays}
          names={names}
          canEdit={canEdit}
          isSaving={isSaving}
          notice={notice}
          onSelectElement={(key) => {
            setNotice(null);
            setSelection({ kind: "element", key });
          }}
          onToggle={onToggle}
          onAdd={addLink}
          onRemove={removeLink}
        />
      </div>
    </div>
  );
}
