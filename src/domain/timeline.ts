import { addDays, daysBetween, localCalendarDate, type CalendarDate } from "./calendar-date";
import { analyseDependencies, knockOnFor, type DependencyEnd, type LinkFacts, type LinkState } from "./dependencies";
import { gateState, latestDecision } from "./gate-status";
import { effectiveDate, isOverdue } from "./milestone-status";
import type { PortfolioEvent } from "./next-event";
import { isCurrentWork, type ObjectiveFacts, type PortfolioSnapshot, type ProjectFacts, type WorkItemFacts } from "./portfolio";
import { PRIORITIES, WORK_ITEM_KINDS, type GateOutcome, type MilestoneStatus, type Priority, type WorkItemKind } from "./vocabulary";

export type Zoom = "month" | "quarter" | "year";

export const ZOOMS: readonly Zoom[] = ["month", "quarter", "year"];

const PX_PER_DAY: Readonly<Record<Zoom, number>> = { month: 16, quarter: 5, year: 2 };

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export interface TimeScale {
  zoom: Zoom;
  start: CalendarDate;
  end: CalendarDate;
  pxPerDay: number;
  width: number;
}

function firstOfMonth(date: CalendarDate): CalendarDate {
  return `${date.slice(0, 7)}-01`;
}

function monthAfter(date: CalendarDate): CalendarDate {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7));
  return month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
}

function monthBefore(date: CalendarDate): CalendarDate {
  return firstOfMonth(addDays(firstOfMonth(date), -1));
}

/** Whole months around everything on show, with a month's margin at each end. Always includes today. */
export function buildScale(dates: readonly CalendarDate[], today: CalendarDate, zoom: Zoom): TimeScale {
  const all = [...dates, today];
  const earliest = all.reduce((lowest, date) => (date < lowest ? date : lowest));
  const latest = all.reduce((highest, date) => (date > highest ? date : highest));
  const start = monthBefore(earliest);
  const end = monthAfter(monthAfter(latest));
  const pxPerDay = PX_PER_DAY[zoom];
  return { zoom, start, end, pxPerDay, width: daysBetween(start, end) * pxPerDay };
}

export function xOf(scale: TimeScale, date: CalendarDate): number {
  return daysBetween(scale.start, date) * scale.pxPerDay;
}

export interface Tick {
  date: CalendarDate;
  x: number;
  /** Null for a gridline that's too close to its neighbours to carry text. */
  label: string | null;
  isMajor: boolean;
}

function monthLabel(date: CalendarDate, withYear: boolean): string {
  const name = MONTH_NAMES[Number(date.slice(5, 7)) - 1] ?? "";
  return withYear ? `${name} ${date.slice(0, 4)}` : name;
}

export function buildTicks(scale: TimeScale): Tick[] {
  const ticks: Tick[] = [];
  for (let date = firstOfMonth(scale.start); date < scale.end; date = monthAfter(date)) {
    const month = Number(date.slice(5, 7));
    const isQuarterStart = (month - 1) % 3 === 0;
    const labelled = scale.zoom !== "year" || isQuarterStart;
    ticks.push({
      date,
      x: xOf(scale, date),
      label: labelled ? monthLabel(date, month === 1 || date === firstOfMonth(scale.start) || scale.zoom === "year") : null,
      isMajor: scale.zoom !== "year" || isQuarterStart,
    });
  }
  if (scale.zoom === "month") {
    // Weekly gridlines on Mondays. 2 January 2023 was a Monday.
    const offset = ((daysBetween("2023-01-02", scale.start) % 7) + 7) % 7;
    for (let date = addDays(scale.start, offset === 0 ? 0 : 7 - offset); date < scale.end; date = addDays(date, 7)) {
      const dayOfMonth = Number(date.slice(8));
      if (dayOfMonth === 1) continue;
      // A Monday just after the 1st keeps its gridline but not its number, which would collide with the month's name.
      ticks.push({ date, x: xOf(scale, date), label: dayOfMonth <= 3 ? null : String(dayOfMonth), isMajor: false });
    }
  }
  return ticks.sort((a, b) => a.x - b.x);
}

export interface Hotspot {
  start: CalendarDate;
  end: CalendarDate;
  count: number;
}

/**
 * Periods of decision congestion: at least `minEvents` gates or critical milestones falling within `windowDays`
 * of each other. Overlapping periods merge into one, trimmed to the events that made it.
 */
export function findHotspots(events: readonly PortfolioEvent[], minEvents: number, windowDays: number): Hotspot[] {
  const dates = events.filter((event) => event.isCritical).map((event) => event.date).sort();
  const spans: { first: number; last: number }[] = [];
  dates.forEach((date, first) => {
    const windowEnd = addDays(date, windowDays - 1);
    let last = first;
    while (last + 1 < dates.length && (dates[last + 1] as CalendarDate) <= windowEnd) last += 1;
    if (last - first + 1 >= minEvents) spans.push({ first, last });
  });

  const merged: { first: number; last: number }[] = [];
  for (const span of spans) {
    const previous = merged.at(-1);
    if (previous && span.first <= previous.last) {
      previous.last = Math.max(previous.last, span.last);
    } else {
      merged.push({ ...span });
    }
  }
  return merged.map(({ first, last }) => ({ start: dates[first] as CalendarDate, end: dates[last] as CalendarDate, count: last - first + 1 }));
}

export interface TimelineMarker {
  kind: "milestone" | "gate";
  id: string;
  name: string;
  date: CalendarDate;
  /** Only when it differs from `date`, so the ghost marks real movement. */
  baselineDate: CalendarDate | null;
  isCritical: boolean;
  isOverdue: boolean;
  isFinished: boolean;
  milestoneStatus: MilestoneStatus | null;
  outcome: GateOutcome | null;
  /** Where late blockers could push it. Null when nothing is. */
  couldSlipTo: CalendarDate | null;
  /** Whether it can be dragged: open milestones, and gates waiting on a decision that isn't deferred. */
  canMove: boolean;
  /** The baseline, whether or not it differs, so a drag can redraw the ghost. */
  baseline: CalendarDate | null;
}

export interface TimelineRow {
  id: string;
  kind: WorkItemFacts["kind"];
  name: string;
  status: WorkItemFacts["status"];
  barStart: CalendarDate | null;
  barEnd: CalendarDate | null;
  /** Null for an objective with no target date, which runs on with no fixed end. */
  isOpenEnded: boolean;
  ghostStart: CalendarDate | null;
  ghostEnd: CalendarDate | null;
  markers: TimelineMarker[];
  baselineStart: CalendarDate | null;
  baselineEnd: CalendarDate | null;
  /** Dragging the body moves both dates, so only a project that hasn't started can. */
  canMoveBar: boolean;
  /** Dragging the right edge moves the end, for any project that hasn't finished. */
  canMoveEnd: boolean;
  /** How far back the end can come: the bar's start, or a later forecast start, which the end can't precede either. */
  earliestEnd: CalendarDate | null;
}

type SpanFacts =
  | Pick<ObjectiveFacts, "kind" | "createdAt" | "targetDate" | "reviewDate">
  | Pick<ProjectFacts, "kind" | "actualStartDate" | "actualEndDate" | "forecastStartDate" | "forecastEndDate" | "baselineStartDate" | "baselineEndDate">;

/**
 * Where work runs: the one rule for its bar on the Gantt and for the costs that follow its dates (ADR 0011). A
 * project runs on its actual dates, else its forecast, else its baseline. An objective runs from when it was set
 * up to its target date, else its review date; a null end means it runs on with no fixed end.
 */
export function workSpan(item: SpanFacts): { start: CalendarDate | null; end: CalendarDate | null } {
  if (item.kind === "objective") return { start: localCalendarDate(new Date(item.createdAt)), end: item.targetDate ?? item.reviewDate };
  return { start: item.actualStartDate ?? item.forecastStartDate ?? item.baselineStartDate, end: item.actualEndDate ?? item.forecastEndDate ?? item.baselineEndDate };
}

function barOf(item: WorkItemFacts): Pick<TimelineRow, "barStart" | "barEnd" | "isOpenEnded" | "ghostStart" | "ghostEnd"> {
  const { start: barStart, end: barEnd } = workSpan(item);
  if (item.kind === "objective") {
    return { barStart, barEnd, isOpenEnded: barEnd === null, ghostStart: null, ghostEnd: null };
  }
  // The ghost shows that the plan moved, so it compares forecast with baseline. Starting a day early isn't a replan.
  const plannedStart = item.forecastStartDate ?? item.baselineStartDate;
  const plannedEnd = item.forecastEndDate ?? item.baselineEndDate;
  const baselineMoved = item.baselineStartDate !== null && item.baselineEndDate !== null && (item.baselineStartDate !== plannedStart || item.baselineEndDate !== plannedEnd);
  return {
    barStart,
    barEnd,
    isOpenEnded: false,
    ghostStart: baselineMoved ? item.baselineStartDate : null,
    ghostEnd: baselineMoved ? item.baselineEndDate : null,
  };
}

const PRIORITY_ORDER: Readonly<Record<WorkItemFacts["priority"], number>> = { critical: 0, high: 1, medium: 2, low: 3 };

/** Current work in timeline order: objectives then projects, most important first. */
export interface TimelineFilters {
  ownerId: string | null;
  priority: Priority | null;
  kind: WorkItemKind | null;
  status: WorkItemFacts["status"] | null;
}

export const NO_FILTERS: TimelineFilters = { ownerId: null, priority: null, kind: null, status: null };

export const FILTERABLE_STATUSES: readonly WorkItemFacts["status"][] = ["proposed", "planned", "active", "on_hold", "blocked"];

/** Filters from the URL. Anything that isn't a real value is ignored, so a bad link shows everything rather than nothing. */
export function parseTimelineFilters(params: { owner?: string; priority?: string; kind?: string; status?: string }): TimelineFilters {
  return {
    ownerId: params.owner ? params.owner : null,
    priority: PRIORITIES.find((value) => value === params.priority) ?? null,
    kind: WORK_ITEM_KINDS.find((value) => value === params.kind) ?? null,
    status: FILTERABLE_STATUSES.find((value) => value === params.status) ?? null,
  };
}

function matchesFilters(item: WorkItemFacts, filters: TimelineFilters): boolean {
  return (
    (filters.ownerId === null || item.ownerId === filters.ownerId) &&
    (filters.priority === null || item.priority === filters.priority) &&
    (filters.kind === null || item.kind === filters.kind) &&
    (filters.status === null || item.status === filters.status)
  );
}

export function buildTimelineRows(snapshot: PortfolioSnapshot, today: CalendarDate, filters: TimelineFilters = NO_FILTERS): TimelineRow[] {
  const analysis = analyseDependencies(snapshot, today);
  const rowFor = (item: WorkItemFacts): TimelineRow => {
    const markers: TimelineMarker[] = [];
    for (const milestone of snapshot.milestones) {
      const date = effectiveDate(milestone);
      if (milestone.workItemId !== item.id || date === null) continue;
      markers.push({
        kind: "milestone",
        id: milestone.id,
        name: milestone.name,
        date,
        baselineDate: milestone.baselineDate !== date ? milestone.baselineDate : null,
        isCritical: milestone.isCritical,
        isOverdue: isOverdue(milestone, today),
        isFinished: milestone.status === "completed",
        milestoneStatus: milestone.status,
        outcome: null,
        couldSlipTo: knockOnFor(analysis, { kind: "milestone", id: milestone.id })?.couldSlipTo ?? null,
        canMove: milestone.status !== "completed",
        baseline: milestone.baselineDate,
      });
    }
    for (const gate of snapshot.gates) {
      if (gate.workItemId !== item.id) continue;
      const state = gateState(gate, today);
      const decided = !state.isAwaitingDecision ? latestDecision(gate.decisions) : null;
      const date = decided?.decidedOn ?? state.dueDate;
      if (date === null) continue;
      markers.push({
        kind: "gate",
        id: gate.id,
        name: gate.name,
        date,
        baselineDate: gate.baselineDate !== date ? gate.baselineDate : null,
        isCritical: true,
        isOverdue: state.isOverdue,
        isFinished: decided !== null,
        milestoneStatus: null,
        outcome: state.latest?.outcome ?? null,
        couldSlipTo: null,
        // A deferred gate's date comes from its DEFER's review date, so a forecast here wouldn't move it.
        canMove: state.isAwaitingDecision && !state.isDeferred,
        baseline: gate.baselineDate,
      });
    }
    markers.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
    const isProject = item.kind === "project";
    const bar = barOf(item);
    const forecastStart = isProject ? item.forecastStartDate : null;
    return {
      id: item.id,
      kind: item.kind,
      name: item.name,
      status: item.status,
      ...bar,
      earliestEnd: forecastStart !== null && (bar.barStart === null || forecastStart > bar.barStart) ? forecastStart : bar.barStart,
      markers,
      baselineStart: isProject ? item.baselineStartDate : null,
      baselineEnd: isProject ? item.baselineEndDate : null,
      canMoveBar: isProject && item.actualStartDate === null && item.actualEndDate === null,
      canMoveEnd: isProject && item.actualEndDate === null,
    };
  };

  const current = snapshot.workItems.filter((item) => isCurrentWork(item) && matchesFilters(item, filters));
  const ordered = (kind: WorkItemFacts["kind"]) =>
    current.filter((item) => item.kind === kind).sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || a.name.localeCompare(b.name));
  return [...ordered("objective"), ...ordered("project")].map(rowFor);
}

/** Every date a scale must cover, so nothing falls off the edge. */
export function timelineDates(rows: readonly TimelineRow[]): CalendarDate[] {
  return rows.flatMap((row) =>
    [row.barStart, row.barEnd, row.ghostStart, row.ghostEnd, ...row.markers.flatMap((marker) => [marker.date, marker.baselineDate])].filter((date) => date !== null),
  );
}

export interface RowHeights {
  row: number;
  child: number;
}

export interface Connector {
  id: string;
  state: LinkState;
  path: string;
}

/** An elbow going forwards, and an S going backwards, which is what a knock-on looks like: the blocker lands later. */
export function connectorPath(from: { x: number; y: number }, to: { x: number; y: number }): string {
  const gap = 10;
  if (to.x >= from.x + gap * 2 && to.y !== from.y) {
    const turn = to.x - gap;
    return `M${from.x} ${from.y} H${turn} V${to.y} H${to.x}`;
  }
  const between = to.y === from.y ? from.y - 12 : (from.y + to.y) / 2;
  return `M${from.x} ${from.y} H${from.x + gap} V${between} H${to.x - gap} V${to.y} H${to.x}`;
}

/**
 * Lines between what's on show. A milestone's line starts at its marker when it has its own row, and on its parent's
 * row when collapsed. Anything filtered out takes its lines with it.
 */
export function buildConnectors(rows: readonly TimelineRow[], expanded: ReadonlySet<string>, links: readonly LinkFacts[], scale: TimeScale, heights: RowHeights): Connector[] {
  const rowCentre = new Map<string, number>();
  const markerCentre = new Map<string, { y: number; date: CalendarDate }>();
  let top = 0;
  for (const row of rows) {
    rowCentre.set(row.id, top + heights.row / 2);
    const isExpanded = expanded.has(row.id);
    const rowTop = top;
    top += heights.row;
    for (const marker of row.markers) {
      if (marker.kind !== "milestone") {
        if (isExpanded) top += heights.child;
        continue;
      }
      markerCentre.set(marker.id, { y: isExpanded ? top + heights.child / 2 : rowTop + heights.row / 2, date: marker.date });
      if (isExpanded) top += heights.child;
    }
  }

  const point = (end: DependencyEnd, date: (row: TimelineRow) => CalendarDate | null): { x: number; y: number } | null => {
    if (end.kind === "milestone") {
      const marker = markerCentre.get(end.id);
      return marker ? { x: xOf(scale, marker.date), y: marker.y } : null;
    }
    const row = rows.find((candidate) => candidate.id === end.id);
    const y = rowCentre.get(end.id);
    const when = row ? date(row) : null;
    return when === null || y === undefined ? null : { x: xOf(scale, when), y };
  };

  return links.flatMap((link): Connector[] => {
    const from = point(link.blocker, (row) => (link.type === "requires_start" ? row.barStart : row.barEnd));
    const to = point(link.blocked, (row) => row.barStart);
    return from !== null && to !== null ? [{ id: link.id, state: link.state, path: connectorPath(from, to) }] : [];
  });
}

/** The full height of the rows, so an overlay covers exactly them. */
export function rowsHeight(rows: readonly TimelineRow[], expanded: ReadonlySet<string>, heights: RowHeights): number {
  return rows.reduce((total, row) => total + heights.row + (expanded.has(row.id) ? row.markers.length * heights.child : 0), 0);
}

export type TimelineMove = { target: "milestone" | "gate"; id: string; date: CalendarDate } | { target: "project"; id: string; start: CalendarDate; end: CalendarDate };

function shiftDate(date: CalendarDate, dx: number, scale: TimeScale): CalendarDate {
  return addDays(date, Math.round(dx / scale.pxPerDay));
}

export function moveOfMarker(marker: TimelineMarker, dx = 0, scale?: TimeScale): TimelineMove {
  return { target: marker.kind, id: marker.id, date: scale ? shiftDate(marker.date, dx, scale) : marker.date };
}

/** Dragging the body keeps a bar's length. Dragging its end can't take it past its start. */
export function moveOfBar(row: TimelineRow, part: "body" | "end", dx = 0, scale?: TimeScale): TimelineMove | null {
  if (row.barStart === null || row.barEnd === null) return null;
  if (!scale) return { target: "project", id: row.id, start: row.barStart, end: row.barEnd };
  const end = shiftDate(row.barEnd, dx, scale);
  if (part === "body") return { target: "project", id: row.id, start: shiftDate(row.barStart, dx, scale), end };
  const earliest = row.earliestEnd ?? row.barStart;
  return { target: "project", id: row.id, start: row.barStart, end: end < earliest ? earliest : end };
}

/** How the rows look with a move applied, so a drag shows its result before anything is saved. */
export function applyMove(rows: readonly TimelineRow[], move: TimelineMove | null): readonly TimelineRow[] {
  if (move === null) return rows;
  return rows.map((row) => {
    if (move.target === "project") {
      if (row.id !== move.id) return row;
      const hasMoved = row.baselineStart !== null && row.baselineEnd !== null && (row.baselineStart !== move.start || row.baselineEnd !== move.end);
      return { ...row, barStart: move.start, barEnd: move.end, ghostStart: hasMoved ? row.baselineStart : null, ghostEnd: hasMoved ? row.baselineEnd : null };
    }
    if (!row.markers.some((marker) => marker.id === move.id)) return row;
    return { ...row, markers: row.markers.map((marker) => (marker.id === move.id ? { ...marker, date: move.date, baselineDate: marker.baseline !== move.date ? marker.baseline : null } : marker)) };
  });
}

/** Whether a move would change anything. A drag that lands back where it began isn't worth a line of history. */
export function isChange(rows: readonly TimelineRow[], move: TimelineMove): boolean {
  if (move.target === "project") {
    const row = rows.find((candidate) => candidate.id === move.id);
    return row?.barStart !== move.start || row?.barEnd !== move.end;
  }
  return rows.flatMap((row) => row.markers).find((marker) => marker.id === move.id)?.date !== move.date;
}

/** Why a move isn't allowed, or null if it is. The chart won't offer these, and the server checks them regardless. */
export function refusalFor(rows: readonly TimelineRow[], move: TimelineMove): string | null {
  if (move.target === "project") {
    const row = rows.find((candidate) => candidate.id === move.id && candidate.kind === "project");
    if (!row) return "That project isn't on the timeline.";
    if (move.end < move.start) return "A project can't end before it starts.";
    if (move.start !== row.barStart && !row.canMoveBar) return "This project has started, so its start date is on record. Only its end can move.";
    if (!row.canMoveEnd) return "This project has finished, so its dates are on record.";
    return null;
  }
  const marker = rows.flatMap((row) => row.markers).find((candidate) => candidate.id === move.id && candidate.kind === move.target);
  if (!marker) return "That isn't on the timeline.";
  if (marker.canMove) return null;
  return marker.kind === "gate" ? "This gate has been decided or deferred, so its date can't be dragged." : "This milestone is finished, so its date is on record.";
}
