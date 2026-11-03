// What-if scenarios. A scenario overlays the real plan (ADR 0003), and its impact comes from running the app's own
// pure functions on the overlaid plan, so the what-if figures can't disagree with the rest of the app (ADR 0006).
import { applyRowChanges, paintPeriod, valueOnDay, type Period, type PlannedRow } from "./allocation-change";
import { buildAttention, type AttentionItem } from "./attention";
import { addDays, addMonths, endOfMonth, daysBetween, type CalendarDate } from "./calendar-date";
import { capacityMix, type CapacityMix } from "./capacity-mix";
import { isCurrentWork, personLoads, portfolioRow, type PortfolioSnapshot, type WorkItemFacts } from "./portfolio";
import type { WorkItemResources } from "./resource-summary";
import type { AppSettings } from "./settings";
import { isOverCapacity, type ClosedWindow, type PersonLoad } from "./utilisation";

export interface ScenarioRow extends Period {
  id: string;
  personId: string;
  workItemId: string;
}

type RealAllocation = PortfolioSnapshot["allocations"][number];

/**
 * Rows the plan can act on. Someone archived isn't on the team, and time on archived or stopped work isn't being
 * spent, so what a scenario says about either changes nothing.
 */
export function isApplicable(snapshot: Pick<PortfolioSnapshot, "people" | "workItems">, row: Pick<ScenarioRow, "personId" | "workItemId">): boolean {
  const item = snapshot.workItems.find((candidate) => candidate.id === row.workItemId);
  return item !== undefined && isCurrentWork(item) && snapshot.people.some((person) => person.id === row.personId);
}

function plannedRows(allocations: readonly RealAllocation[], personId: string, workItemId: string): PlannedRow[] {
  return allocations
    .filter((row) => row.personId === personId && row.workItemId === workItemId)
    .map((row, index) => ({ id: String(index), startDate: row.start, endDate: row.end, mfte: row.mfte }));
}

/** The plan with the scenario laid over it: for any person, work item and date, a scenario row wins, and 0 means removed. */
export function applyScenarioOverlay(snapshot: PortfolioSnapshot, rows: readonly ScenarioRow[]): PortfolioSnapshot {
  const applicable = rows.filter((row) => isApplicable(snapshot, row));
  const pairs = new Map(applicable.map((row) => [`${row.personId}:${row.workItemId}`, { personId: row.personId, workItemId: row.workItemId }]));
  const isOverlaid = (row: RealAllocation) => pairs.has(`${row.personId}:${row.workItemId}`);

  let next = 0;
  const newId = () => `overlay-${(next += 1)}`;
  const overlaid = [...pairs.values()].flatMap(({ personId, workItemId }) => {
    let planned = plannedRows(snapshot.allocations, personId, workItemId);
    for (const row of applicable.filter((candidate) => candidate.personId === personId && candidate.workItemId === workItemId)) {
      planned = applyRowChanges(planned, paintPeriod(planned, row), newId);
    }
    return planned.map((row) => ({ personId, workItemId, start: row.startDate, end: row.endDate, mfte: row.mfte }));
  });
  return { ...snapshot, allocations: [...snapshot.allocations.filter((row) => !isOverlaid(row)), ...overlaid] };
}

/** The value in force across a period, as runs of one value. Zero where there's nothing. */
export function segmentsOf(rows: readonly PlannedRow[], startDate: CalendarDate, endDate: CalendarDate | null): Period[] {
  const isInPeriod = (date: CalendarDate) => date > startDate && (endDate === null || date <= endDate);
  const breaks = new Set<CalendarDate>([startDate]);
  for (const row of rows) {
    if (isInPeriod(row.startDate)) breaks.add(row.startDate);
    if (row.endDate !== null && isInPeriod(addDays(row.endDate, 1))) breaks.add(addDays(row.endDate, 1));
  }
  const ordered = [...breaks].sort();
  const segments: Period[] = [];
  ordered.forEach((date, index) => {
    const following = ordered[index + 1];
    const mfte = valueOnDay(rows, date);
    const last = segments.at(-1);
    const end = following === undefined ? endDate : addDays(following, -1);
    if (last !== undefined && last.mfte === mfte) last.endDate = end;
    else segments.push({ startDate: date, endDate: end, mfte });
  });
  return segments;
}

export type MoveResult =
  | { ok: true; from: Period[]; to: Period[] }
  /** The source doesn't hold enough on this date. */
  | { ok: false; shortOn: CalendarDate; holdsMfte: number };

/**
 * "Move this much from one work item to another": the absolute rows that say so, split wherever either side's plan
 * changes value within the period. `fromRows` and `toRows` are what the scenario currently sees.
 */
export function moveShare(fromRows: readonly PlannedRow[], toRows: readonly PlannedRow[], move: { startDate: CalendarDate; endDate: CalendarDate | null; mfte: number }): MoveResult {
  const fromSegments = segmentsOf(fromRows, move.startDate, move.endDate);
  const tooSmall = fromSegments.find((segment) => segment.mfte < move.mfte);
  if (tooSmall !== undefined) return { ok: false, shortOn: tooSmall.startDate, holdsMfte: tooSmall.mfte };
  return {
    ok: true,
    from: fromSegments.map((segment) => ({ ...segment, mfte: segment.mfte - move.mfte })),
    to: segmentsOf(toRows, move.startDate, move.endDate).map((segment) => ({ ...segment, mfte: segment.mfte + move.mfte })),
  };
}

/** A comparison reads this many periods at most, so a one-day utilisation window can't make the page crawl. */
const MAX_COMPARISON_WINDOWS = 26;

/**
 * Consecutive utilisation windows across the planning horizon. The first is the window the rest of the app uses, so
 * its figures match the People page and the dashboard exactly.
 */
export function comparisonWindows(today: CalendarDate, settings: Pick<AppSettings, "utilisationWindowDays" | "planningHorizonMonths">): ClosedWindow[] {
  const horizonEnd = endOfMonth(addMonths(today, settings.planningHorizonMonths - 1));
  const days = daysBetween(today, horizonEnd) + 1;
  const count = Math.min(MAX_COMPARISON_WINDOWS, Math.ceil(days / settings.utilisationWindowDays));
  return Array.from({ length: count }, (_, index) => {
    const start = addDays(today, index * settings.utilisationWindowDays);
    return { start, end: addDays(start, settings.utilisationWindowDays - 1) };
  });
}

export interface PersonPeriod {
  plan: PersonLoad;
  scenario: PersonLoad;
  isPlanOver: boolean;
  isScenarioOver: boolean;
}

export interface PersonImpact {
  id: string;
  name: string;
  periods: PersonPeriod[];
  isChanged: boolean;
}

export interface WorkPeriod {
  plan: WorkItemResources;
  scenario: WorkItemResources;
}

export interface WorkImpact {
  id: string;
  name: string;
  kind: WorkItemFacts["kind"];
  isCritical: boolean;
  periods: WorkPeriod[];
  isChanged: boolean;
}

export type FlagChangeKind = "raised" | "cleared" | "changed";

export interface FlagChange {
  key: string;
  kind: FlagChangeKind;
  title: string;
  context: string | null;
  subject: AttentionItem["subject"];
  severity: AttentionItem["severity"];
  /** The reasons that differ, as they read first: only on today's plan, and only with the scenario. */
  planReasons: string[];
  scenarioReasons: string[];
  /** The periods this holds over. */
  from: CalendarDate;
  to: CalendarDate;
}

export interface ScenarioImpact {
  windows: ClosedWindow[];
  people: PersonImpact[];
  work: WorkImpact[];
  flagChanges: FlagChange[];
  mix: { plan: CapacityMix; scenario: CapacityMix }[];
}

function flagChangesIn(plan: readonly AttentionItem[], scenario: readonly AttentionItem[]): (Omit<FlagChange, "from" | "to">)[] {
  const keys = new Set([...plan, ...scenario].map((item) => item.key));
  return [...keys].flatMap((key) => {
    const before = plan.find((item) => item.key === key);
    const after = scenario.find((item) => item.key === key);
    const shown = after ?? before;
    if (shown === undefined) return [];
    // A reason holding either way isn't what changed, so showing it would only bury what did.
    const planReasons = (before?.reasons ?? []).filter((reason) => !after?.reasons.includes(reason));
    const scenarioReasons = (after?.reasons ?? []).filter((reason) => !before?.reasons.includes(reason));
    if (planReasons.length === 0 && scenarioReasons.length === 0) return [];
    const kind: FlagChangeKind = before === undefined ? "raised" : after === undefined ? "cleared" : "changed";
    return [{ key, kind, title: shown.title, context: shown.context, subject: shown.subject, severity: shown.severity, planReasons, scenarioReasons }];
  });
}

const KIND_ORDER: Readonly<Record<FlagChangeKind, number>> = { raised: 0, changed: 1, cleared: 2 };

function byConcern(a: FlagChange, b: FlagChange): number {
  return KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || Number(a.severity !== "act") - Number(b.severity !== "act") || a.from.localeCompare(b.from) || a.title.localeCompare(b.title);
}

/** What the scenario does to the plan, period by period. It says nothing about dates, because nothing links time to delivery. */
export function scenarioImpact(snapshot: PortfolioSnapshot, rows: readonly ScenarioRow[], today: CalendarDate, settings: AppSettings): ScenarioImpact {
  const windows = comparisonWindows(today, settings);
  const overlaid = applyScenarioOverlay(snapshot, rows);
  const tolerance = settings.overAllocationTolerancePercent;
  const noEvents: never[] = [];

  const planLoads = windows.map((window) => personLoads(snapshot, window.start, settings));
  const scenarioLoads = windows.map((window) => personLoads(overlaid, window.start, settings));
  const people = snapshot.people.map((person): PersonImpact => {
    const periods = windows.map((_, index): PersonPeriod => {
      const plan = planLoads[index]?.get(person.id) as PersonLoad;
      const scenario = scenarioLoads[index]?.get(person.id) as PersonLoad;
      return { plan, scenario, isPlanOver: isOverCapacity(plan, tolerance), isScenarioOver: isOverCapacity(scenario, tolerance) };
    });
    return { id: person.id, name: person.name, periods, isChanged: periods.some((period) => period.plan.allocatedMfte !== period.scenario.allocatedMfte) };
  });

  const work = snapshot.workItems.filter(isCurrentWork).map((item): WorkImpact => {
    const periods = windows.map((window): WorkPeriod => ({ plan: portfolioRow(item, snapshot, window.start, settings, noEvents).resources, scenario: portfolioRow(item, overlaid, window.start, settings, noEvents).resources }));
    return { id: item.id, name: item.name, kind: item.kind, isCritical: item.isCritical, periods, isChanged: periods.some((period) => period.plan.allocatedMfte !== period.scenario.allocatedMfte || period.plan.peopleCount !== period.scenario.peopleCount) };
  });

  // A flag holding across neighbouring periods reads as one change, not one per period.
  const merged: (FlagChange & { lastIndex: number })[] = [];
  windows.forEach((window, index) => {
    const plan = buildAttention(snapshot, window.start, settings).resources;
    const scenario = buildAttention(overlaid, window.start, settings).resources;
    for (const change of flagChangesIn(plan, scenario)) {
      const running = merged.find((entry) => entry.key === change.key && entry.kind === change.kind && entry.lastIndex === index - 1);
      if (running !== undefined) {
        running.lastIndex = index;
        running.to = window.end;
      } else {
        merged.push({ ...change, from: window.start, to: window.end, lastIndex: index });
      }
    }
  });
  const flagChanges = merged.map(({ lastIndex: _lastIndex, ...change }): FlagChange => change).sort(byConcern);

  return { windows, people, work, flagChanges, mix: windows.map((window) => ({ plan: capacityMix(snapshot, window), scenario: capacityMix(overlaid, window) })) };
}

export interface PromotionStep<Row> {
  row: Row;
  startDate: CalendarDate;
  endDate: CalendarDate | null;
  mfte: number;
  /** What the real plan says across the same dates today. */
  current: Period[];
  /** False when the plan already says this. */
  isChange: boolean;
  /** True when the row began in the past, and only the part from today on applies. */
  isClipped: boolean;
}

export interface PromotionPlan<Row> {
  steps: PromotionStep<Row>[];
  /** Over before today: promoting can't reach the past. */
  past: Row[];
  /** On someone archived or on work that has stopped. */
  notApplicable: Row[];
}

/** What promoting would do. The same plan is shown as the preview and worked out again when it runs. */
export function planPromotion<Row extends ScenarioRow>(snapshot: PortfolioSnapshot, rows: readonly Row[], today: CalendarDate): PromotionPlan<Row> {
  const plan: PromotionPlan<Row> = { steps: [], past: [], notApplicable: [] };
  for (const row of rows) {
    if (!isApplicable(snapshot, row)) {
      plan.notApplicable.push(row);
    } else if (row.endDate !== null && row.endDate < today) {
      plan.past.push(row);
    } else {
      const startDate = row.startDate < today ? today : row.startDate;
      const current = segmentsOf(plannedRows(snapshot.allocations, row.personId, row.workItemId), startDate, row.endDate);
      plan.steps.push({ row, startDate, endDate: row.endDate, mfte: row.mfte, current, isChange: !(current.length === 1 && current[0]?.mfte === row.mfte), isClipped: startDate !== row.startDate });
    }
  }
  return plan;
}
