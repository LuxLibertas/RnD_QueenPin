"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { moveOnTimelineAction } from "@/app/timeline/actions";
import type { LinkFacts } from "@/domain/dependencies";
import { applyMove, buildConnectors, buildScale, buildTicks, isChange, moveOfBar, moveOfMarker, rowsHeight, timelineDates, xOf, ZOOMS, type Hotspot, type TimelineMarker, type TimelineMove, type TimelineRow, type TimeScale, type Zoom } from "@/domain/timeline";
import { IDLE_RESULT } from "@/ui/action-result";
import { formatDate } from "@/ui/format";
import { OUTCOME_LABELS, MILESTONE_STATUS_LABELS } from "@/ui/labels";
import { WorkTypeMark } from "@/ui/Marks";
import styles from "./timeline.module.css";

const ROW_HEIGHT = 34;
const CHILD_HEIGHT = 26;
const HEIGHTS = { row: ROW_HEIGHT, child: CHILD_HEIGHT };
const ZOOM_LABELS: Readonly<Record<Zoom, string>> = { month: "Month", quarter: "Quarter", year: "Year" };

function markerHref(marker: TimelineMarker): string {
  return marker.kind === "gate" ? `/gates/${marker.id}` : `/milestones/${marker.id}`;
}

/** The text a marker carries, for its tooltip and for anyone not reading shapes and positions. */
function markerLabel(marker: TimelineMarker): string {
  const parts = [`${marker.kind === "gate" ? "Gate" : "Milestone"}: ${marker.name}`, formatDate(marker.date)];
  if (marker.baselineDate) parts.push(`baseline ${formatDate(marker.baselineDate)}`);
  if (marker.isOverdue) parts.push("overdue");
  if (marker.couldSlipTo) parts.push(`could slip to ${formatDate(marker.couldSlipTo)}`);
  if (marker.outcome) parts.push(OUTCOME_LABELS[marker.outcome]);
  else if (marker.milestoneStatus) parts.push(MILESTONE_STATUS_LABELS[marker.milestoneStatus]);
  return parts.join(", ");
}

function MarkerShape({ marker, x, y, size }: { marker: TimelineMarker; x: number; y: number; size: number }) {
  const className = [styles.marker, marker.isOverdue ? styles.markerOverdue : "", marker.isFinished ? styles.markerFinished : ""].join(" ");
  return marker.kind === "gate" ? (
    <path d={`M${x} ${y - size} L${x + size} ${y} L${x} ${y + size} L${x - size} ${y} Z`} className={className} />
  ) : (
    <circle cx={x} cy={y} r={size * 0.72} className={className} />
  );
}

type DragTarget = { kind: "marker"; marker: TimelineMarker } | { kind: "bar"; row: TimelineRow; part: "body" | "end" };

/** Only given to what can move, so anything else simply has nothing to grab. Pointer only: every marker stays a link. */
type BeginDrag = (event: React.PointerEvent, target: DragTarget) => void;

function MarkerLink({ marker, scale, y, size, beginDrag }: { marker: TimelineMarker; scale: TimeScale; y: number; size: number; beginDrag?: BeginDrag }) {
  const x = xOf(scale, marker.date);
  const label = markerLabel(marker);
  const isDraggable = beginDrag !== undefined && marker.canMove;
  return (
    <a
      href={markerHref(marker)}
      aria-label={label}
      className={`${styles.markerLink} ${isDraggable ? styles.draggable : ""}`}
      data-draggable={isDraggable ? "true" : undefined}
      onPointerDown={isDraggable ? (event) => beginDrag(event, { kind: "marker", marker }) : undefined}
      // A link would otherwise start the browser's own drag, which ends the pointer events.
      onDragStart={isDraggable ? (event) => event.preventDefault() : undefined}
    >
      <title>{label}</title>
      {/* An invisible, larger target, because the shape alone is hard to click. */}
      <circle cx={x} cy={y} r={size + 5} className={styles.hitArea} />
      <MarkerShape marker={marker} x={x} y={y} size={marker.isOverdue ? size + 2 : size} />
    </a>
  );
}

function RowChart({ row, scale, beginDrag }: { row: TimelineRow; scale: TimeScale; beginDrag?: BeginDrag }) {
  const middle = ROW_HEIGHT / 2;
  const collapsedMarkers = row.markers.filter((marker) => marker.kind === "gate" || marker.isCritical);
  const barEnd = row.barEnd ?? (row.isOpenEnded ? scale.end : null);
  const barX = row.barStart ? xOf(scale, row.barStart) : null;
  const barWidth = barX !== null && barEnd ? Math.max(4, xOf(scale, barEnd) - barX) : null;

  return (
    <svg width={scale.width} height={ROW_HEIGHT} className={styles.rowSvg} role="presentation">
      {row.ghostStart && row.ghostEnd ? (
        <rect x={xOf(scale, row.ghostStart)} y={middle + 8} width={Math.max(2, xOf(scale, row.ghostEnd) - xOf(scale, row.ghostStart))} height={3} className={styles.ghostBar}>
          <title>{`Baseline: ${formatDate(row.ghostStart)} to ${formatDate(row.ghostEnd)}`}</title>
        </rect>
      ) : null}
      {barX !== null && barWidth !== null ? (
        <rect
          x={barX}
          y={middle - 6}
          width={barWidth}
          height={12}
          rx={row.kind === "objective" ? 6 : 2}
          className={`${row.kind === "objective" ? styles.objectiveBar : styles.projectBar} ${row.isOpenEnded ? styles.openEnded : ""} ${beginDrag && row.canMoveBar ? styles.draggable : ""}`}
          data-bar={row.id}
          data-draggable={beginDrag && row.canMoveBar ? "true" : undefined}
          onPointerDown={beginDrag && row.canMoveBar ? (event) => beginDrag(event, { kind: "bar", row, part: "body" }) : undefined}
        >
          <title>{row.isOpenEnded ? `${row.name}: no target date set` : `${row.name}: ${formatDate(row.barStart)} to ${formatDate(barEnd)}`}</title>
        </rect>
      ) : null}
      {beginDrag && row.canMoveEnd && barX !== null && barWidth !== null ? (
        <rect x={barX + barWidth - 4} y={middle - 10} width={8} height={20} className={styles.barEnd} data-bar-end={row.id} onPointerDown={(event) => beginDrag(event, { kind: "bar", row, part: "end" })}>
          <title>{`Drag to move the end of ${row.name}`}</title>
        </rect>
      ) : null}
      {collapsedMarkers.map((marker) => (
        <MarkerLink key={marker.id} marker={marker} scale={scale} y={middle} size={7} beginDrag={beginDrag} />
      ))}
    </svg>
  );
}

function ChildChart({ marker, scale, beginDrag }: { marker: TimelineMarker; scale: TimeScale; beginDrag?: BeginDrag }) {
  const middle = CHILD_HEIGHT / 2;
  const x = xOf(scale, marker.date);
  return (
    <svg width={scale.width} height={CHILD_HEIGHT} className={styles.rowSvg} role="presentation">
      {marker.baselineDate ? (
        <>
          <line x1={xOf(scale, marker.baselineDate)} x2={x} y1={middle} y2={middle} className={styles.ghostLine} />
          <circle cx={xOf(scale, marker.baselineDate)} cy={middle} r={3.5} className={styles.ghostMarker}>
            <title>{`Baseline: ${formatDate(marker.baselineDate)}`}</title>
          </circle>
        </>
      ) : null}
      <MarkerLink marker={marker} scale={scale} y={middle} size={6} beginDrag={beginDrag} />
    </svg>
  );
}

function asFormData(move: TimelineMove, isUndo: boolean): FormData {
  const formData = new FormData();
  formData.set("target", move.target);
  formData.set("id", move.id);
  if (move.target === "project") {
    formData.set("start", move.start);
    formData.set("end", move.end);
  } else {
    formData.set("date", move.date);
  }
  if (isUndo) formData.set("isUndo", "on");
  return formData;
}

function describeMove(move: TimelineMove): string {
  return move.target === "project" ? `${formatDate(move.start)} to ${formatDate(move.end)}` : formatDate(move.date);
}

interface Notice {
  message: string;
  undo: TimelineMove | null;
  isError: boolean;
}

export function TimelineChart({
  rows: savedRows,
  hotspots,
  today,
  links = [],
  initiallyExpanded = false,
  canDrag = false,
}: {
  rows: readonly TimelineRow[];
  hotspots: readonly Hotspot[];
  today: string;
  links?: readonly LinkFacts[];
  initiallyExpanded?: boolean;
  canDrag?: boolean;
}) {
  const [activeMove, setActiveMove] = useState<TimelineMove | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [isSaving, startSaving] = useTransition();
  const swallowClick = useRef(false);
  const rows = useMemo(() => applyMove(savedRows, activeMove), [savedRows, activeMove]);
  const [zoom, setZoom] = useState<Zoom>("quarter");
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set(initiallyExpanded ? rows.map((row) => row.id) : []));
  const [showLinks, setShowLinks] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Worked out from what's saved, so the axis holds still under a drag.
  const scale = useMemo(() => buildScale(timelineDates(savedRows), today, zoom), [savedRows, today, zoom]);
  const ticks = useMemo(() => buildTicks(scale), [scale]);
  const todayX = xOf(scale, today);
  const connectors = useMemo(() => (showLinks ? buildConnectors(rows, expanded, links, scale, HEIGHTS) : []), [showLinks, rows, expanded, links, scale]);

  // Open with today in view rather than at the far left of a long history.
  useEffect(() => {
    const container = scrollRef.current;
    if (container) container.scrollLeft = Math.max(0, todayX - container.clientWidth * 0.3);
  }, [todayX]);

  function save(name: string, before: TimelineMove, after: TimelineMove, isUndo: boolean) {
    startSaving(async () => {
      const result = await moveOnTimelineAction(IDLE_RESULT, asFormData(after, isUndo));
      setActiveMove(null);
      if (result.status === "error") setNotice({ message: result.message ?? "That couldn't be moved.", undo: null, isError: true });
      else if (isUndo) setNotice({ message: `${name} is back at ${describeMove(after)}.`, undo: null, isError: false });
      else setNotice({ message: `${name} moved to ${describeMove(after)}. The baseline hasn't changed.`, undo: before, isError: false });
    });
  }

  const beginDrag: BeginDrag = (event, target) => {
    if (event.button !== 0 || isSaving) return;
    const startX = event.clientX;
    const name = target.kind === "marker" ? target.marker.name : target.row.name;
    const before = target.kind === "marker" ? moveOfMarker(target.marker) : moveOfBar(target.row, target.part);
    if (before === null) return;
    let hasMoved = false;
    let latest: TimelineMove | null = null;

    const moveTo = (dx: number): TimelineMove | null => (target.kind === "marker" ? moveOfMarker(target.marker, dx, scale) : moveOfBar(target.row, target.part, dx, scale));

    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      // A shaky click isn't a drag.
      if (!hasMoved && Math.abs(dx) < 4) return;
      hasMoved = true;
      latest = moveTo(dx);
      setActiveMove(latest);
      if (latest) setNotice({ message: `${name}: ${describeMove(latest)}`, undo: null, isError: false });
    };

    const stop = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      window.removeEventListener("keydown", onKey);
    };

    const endDragClick = () => {
      if (!hasMoved) return;
      // The click that follows a drag isn't a request to open the link. The timer clears it if no click comes.
      swallowClick.current = true;
      window.setTimeout(() => {
        swallowClick.current = false;
      }, 100);
    };

    const onUp = () => {
      stop();
      endDragClick();
      if (latest && isChange(savedRows, latest)) {
        save(name, before, latest, false);
      } else {
        setActiveMove(null);
        if (hasMoved) setNotice(null);
      }
    };

    const onCancel = () => {
      stop();
      endDragClick();
      setActiveMove(null);
      setNotice(null);
    };

    const onKey = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === "Escape") onCancel();
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    window.addEventListener("keydown", onKey);
  };

  function toggle(id: string) {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <>
      <div className={styles.toolbar}>
        <div role="group" aria-label="Zoom" className={styles.zoom}>
          {ZOOMS.map((option) => (
            <button key={option} type="button" className={styles.zoomButton} aria-pressed={zoom === option} onClick={() => setZoom(option)}>
              {ZOOM_LABELS[option]}
            </button>
          ))}
        </div>
        <div className={styles.toolbarGroup}>
          {links.length > 0 ? (
            <button type="button" className={styles.expandAll} aria-pressed={showLinks} onClick={() => setShowLinks(!showLinks)}>
              {showLinks ? "Hide dependency lines" : "Show dependency lines"}
            </button>
          ) : null}
          <button type="button" className={styles.expandAll} onClick={() => setExpanded(expanded.size > 0 ? new Set() : new Set(rows.map((row) => row.id)))}>
            {expanded.size > 0 ? "Collapse all" : "Expand all"}
          </button>
        </div>
      </div>

      {canDrag ? (
        <div className={`${styles.notice} ${notice?.isError ? styles.noticeError : ""}`} role="status" aria-live="polite">
          <span>{notice?.message ?? "Drag a marker or a project bar to move its forecast. Baselines never move, and every move is logged."}</span>
          {notice?.undo ? (
            <button
              type="button"
              className={styles.undo}
              disabled={isSaving}
              onClick={() => {
                const target = notice.undo;
                if (target) save(notice.message.split(" moved to ")[0] ?? "That", target, target, true);
              }}
            >
              Undo
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Scrollable, so it must be reachable by keyboard too. */}
      <div
        ref={scrollRef}
        className={styles.scroll}
        data-dragging={activeMove !== null ? "true" : undefined}
        tabIndex={0}
        role="region"
        aria-label="Portfolio timeline chart"
        onClickCapture={(event) => {
          if (!swallowClick.current) return;
          swallowClick.current = false;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        <div className={styles.canvas} style={{ width: `calc(var(--timeline-label-width) + ${scale.width}px)` }}>
          <div className={styles.backdrop} style={{ width: scale.width }} aria-hidden="true">
            {ticks.map((tick) => (
              <span key={tick.date} className={tick.isMajor ? styles.gridMajor : styles.gridMinor} style={{ left: tick.x }} />
            ))}
            {hotspots.map((hotspot) => (
              <span key={hotspot.start} className={styles.hotspot} style={{ left: xOf(scale, hotspot.start) - 4, width: xOf(scale, hotspot.end) - xOf(scale, hotspot.start) + 8 }} />
            ))}
            <span className={styles.todayLine} style={{ left: todayX }} />
          </div>

          <div className={styles.axis}>
            <div className={styles.axisLabel}>Work item</div>
            <div className={styles.axisTicks} style={{ width: scale.width }}>
              {ticks
                .filter((tick) => tick.label !== null)
                .map((tick) => (
                  <span key={tick.date} className={tick.isMajor ? styles.tickMajor : styles.tickMinor} style={{ left: tick.x }}>
                    {tick.label}
                  </span>
                ))}
              <span className={styles.todayFlag} style={{ left: todayX }}>
                Today
              </span>
            </div>
          </div>

          <div className={styles.rows}>
          {rows.map((row) => {
            const isExpanded = expanded.has(row.id);
            return (
              <div key={row.id}>
                <div className={styles.row} style={{ height: ROW_HEIGHT }}>
                  <div className={`${styles.label} ${row.kind === "objective" ? styles.labelObjective : styles.labelProject}`}>
                    <button
                      type="button"
                      className={styles.disclosure}
                      aria-expanded={isExpanded}
                      aria-label={`${isExpanded ? "Collapse" : "Expand"} ${row.name}`}
                      disabled={row.markers.length === 0}
                      onClick={() => toggle(row.id)}
                    >
                      <svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true" className={isExpanded ? styles.chevronOpen : undefined}>
                        <path d="M3 1.5 7 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </button>
                    <WorkTypeMark kind={row.kind} />
                    <a href={`/${row.kind === "objective" ? "objectives" : "projects"}/${row.id}`} className={styles.labelLink} title={row.name}>
                      {row.name}
                    </a>
                  </div>
                  <RowChart row={row} scale={scale} beginDrag={canDrag ? beginDrag : undefined} />
                </div>
                {isExpanded
                  ? row.markers.map((marker) => (
                      <div key={marker.id} className={styles.row} style={{ height: CHILD_HEIGHT }}>
                        <div className={`${styles.label} ${styles.labelChild}`}>
                          <a href={markerHref(marker)} className={styles.labelLink} title={marker.name}>
                            {marker.name}
                          </a>
                        </div>
                        <ChildChart marker={marker} scale={scale} beginDrag={canDrag ? beginDrag : undefined} />
                      </div>
                    ))
                  : null}
              </div>
            );
          })}
            {connectors.length > 0 ? (
              <svg className={styles.connectors} width={scale.width} height={rowsHeight(rows, expanded, HEIGHTS)} aria-hidden="true">
                <defs>
                  <marker id="connector-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                    <path d="M0 0 8 4 0 8z" className={styles.arrow} />
                  </marker>
                  <marker id="connector-arrow-knock-on" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
                    <path d="M0 0 8 4 0 8z" className={styles.arrowKnockOn} />
                  </marker>
                </defs>
                {connectors.map((connector) => (
                  <path
                    key={connector.id}
                    d={connector.path}
                    data-connector-state={connector.state}
                    className={connector.state === "knock_on" ? styles.connectorKnockOn : connector.state === "met" ? styles.connectorMet : styles.connector}
                    markerEnd={connector.state === "knock_on" ? "url(#connector-arrow-knock-on)" : "url(#connector-arrow)"}
                  />
                ))}
              </svg>
            ) : null}
          </div>
        </div>
      </div>
    </>
  );
}
