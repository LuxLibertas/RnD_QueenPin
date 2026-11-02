import { daysBetween, type CalendarDate } from "./calendar-date";
import { daysLate, effectiveDate } from "./milestone-status";
import type { DependencyType } from "./vocabulary";
import { isCurrentWork, isOnCurrentWork, type MilestoneFacts, type PortfolioSnapshot, type WorkItemFacts } from "./portfolio";

export interface DependencyEnd {
  kind: "workItem" | "milestone";
  id: string;
}

export interface DependencyFacts {
  id: string;
  type: DependencyType;
  blocker: DependencyEnd;
  blocked: DependencyEnd;
  note: string;
}

function keyOf(end: DependencyEnd): string {
  return `${end.kind}:${end.id}`;
}

/** Whether linking blocker to blocked would make something wait, however indirectly, on itself. */
export function wouldCreateCycle(dependencies: readonly DependencyFacts[], blocker: DependencyEnd, blocked: DependencyEnd): boolean {
  const target = keyOf(blocked);
  const seen = new Set<string>();
  // Walk upstream from the blocker: if the blocked item is already behind it, the new link closes a loop.
  const stack = [keyOf(blocker)];
  while (stack.length > 0) {
    const current = stack.pop() as string;
    if (current === target) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const dependency of dependencies) {
      if (keyOf(dependency.blocked) === current) stack.push(keyOf(dependency.blocker));
    }
  }
  return false;
}

interface NodeState {
  name: string;
  /** When it finishes: actual, else forecast. */
  finish: CalendarDate | null;
  /** When it starts. Null where a start doesn't apply. */
  start: CalendarDate | null;
  isFinished: boolean;
  isStarted: boolean;
  /** The date this item's own plan says it can go ahead by. */
  ownDate: CalendarDate | null;
  /** How far behind its baseline it is. Zero if not slipping or finished. */
  slipDays: number;
}

function milestoneState(milestone: MilestoneFacts, isStopped: boolean, today: CalendarDate): NodeState {
  const date = effectiveDate(milestone);
  return {
    name: milestone.name,
    finish: date,
    start: date,
    isFinished: milestone.status === "completed" || isStopped,
    isStarted: milestone.status !== "not_started",
    ownDate: milestone.forecastDate ?? milestone.baselineDate,
    slipDays: daysLate(milestone, today),
  };
}

function workItemState(item: WorkItemFacts): NodeState {
  if (item.kind === "objective") {
    return { name: item.name, finish: item.targetDate, start: null, isFinished: !isCurrentWork(item), isStarted: true, ownDate: item.targetDate, slipDays: 0 };
  }
  const finish = item.actualEndDate ?? item.forecastEndDate ?? item.baselineEndDate;
  const start = item.actualStartDate ?? item.forecastStartDate ?? item.baselineStartDate;
  const isStarted = item.actualStartDate !== null;
  const isFinished = item.actualEndDate !== null || !isCurrentWork(item);
  const planned = item.forecastEndDate;
  const baseline = item.baselineEndDate;
  const slipDays = !isFinished && planned !== null && baseline !== null ? Math.max(0, daysBetween(baseline, planned)) : 0;
  return { name: item.name, finish, start, isFinished, isStarted, ownDate: isStarted ? finish : (item.forecastStartDate ?? item.baselineStartDate), slipDays };
}

export interface BlockerInfo {
  end: DependencyEnd;
  name: string;
  /** When the blocker is now expected, knock-ons from its own blockers included. */
  expectedDate: CalendarDate | null;
  /** How far the blocker itself is behind its baseline. */
  slipDays: number;
}

export interface KnockOn {
  end: DependencyEnd;
  name: string;
  /** What this item's own plan says. */
  ownDate: CalendarDate | null;
  /** The latest date its unmet blockers allow. Null when no blocker is holding it past its date. */
  couldSlipTo: CalendarDate | null;
  daysLater: number;
  /** Blockers not yet met, latest first. */
  blockers: BlockerInfo[];
  /** The blockers that are themselves behind their baseline. */
  slippingBlockers: BlockerInfo[];
}

/**
 * What late work does to whatever waits on it. This only reports: forecasts stay the user's to change (plan decision 5).
 * A date already past can't be what will happen, so anything unfinished lands no earlier than today.
 * Work that has stopped holds nothing up, and nothing is waiting on its behalf.
 * Results carry through chains, so if C waits on B, and B on a late A, C feels it too.
 */
export function analyseDependencies(snapshot: Pick<PortfolioSnapshot, "dependencies" | "milestones" | "workItems">, today: CalendarDate): Map<string, KnockOn> {
  const states = new Map<string, NodeState>();
  for (const milestone of snapshot.milestones) states.set(keyOf({ kind: "milestone", id: milestone.id }), milestoneState(milestone, !isOnCurrentWork(snapshot, milestone), today));
  for (const item of snapshot.workItems) states.set(keyOf({ kind: "workItem", id: item.id }), workItemState(item));

  const realistic = (date: CalendarDate | null): CalendarDate | null => (date === null ? null : date < today ? today : date);
  const memo = new Map<string, CalendarDate | null>();

  // The latest date this node's unmet blockers allow. A cycle shouldn't exist, but a guard stops one hanging the page.
  function heldUntil(key: string, visiting: ReadonlySet<string>): CalendarDate | null {
    if (memo.has(key)) return memo.get(key) ?? null;
    if (visiting.has(key)) return null;
    const next = new Set(visiting).add(key);
    let latest: CalendarDate | null = null;
    for (const dependency of snapshot.dependencies) {
      if (keyOf(dependency.blocked) !== key) continue;
      const landing = landingOf(dependency, next);
      if (landing !== null && (latest === null || landing > latest)) latest = landing;
    }
    memo.set(key, latest);
    return latest;
  }

  /** When a dependency will be met. Null if it already is, or if it can't be placed in time. */
  function landingOf(dependency: DependencyFacts, visiting: ReadonlySet<string>): CalendarDate | null {
    const key = keyOf(dependency.blocker);
    const state = states.get(key);
    if (!state) return null;
    if (state.isFinished || (dependency.type === "requires_start" && state.isStarted)) return null;
    const own = realistic(dependency.type === "requires_start" ? (state.start ?? state.finish) : state.finish);
    const held = heldUntil(key, visiting);
    if (own === null) return held;
    return held !== null && held > own ? held : own;
  }

  const result = new Map<string, KnockOn>();
  for (const dependency of snapshot.dependencies) {
    const key = keyOf(dependency.blocked);
    const state = states.get(key);
    if (!state || state.isFinished || result.has(key)) continue;

    const blockers: BlockerInfo[] = snapshot.dependencies
      .filter((candidate) => keyOf(candidate.blocked) === key)
      .flatMap((candidate) => {
        const blockerState = states.get(keyOf(candidate.blocker));
        if (!blockerState) return [];
        const landing = landingOf(candidate, new Set([key]));
        const isMet = blockerState.isFinished || (candidate.type === "requires_start" && blockerState.isStarted);
        if (isMet) return [];
        return [{ end: candidate.blocker, name: blockerState.name, expectedDate: landing, slipDays: blockerState.slipDays }];
      })
      .sort((a, b) => (b.expectedDate ?? "").localeCompare(a.expectedDate ?? ""));

    const held = heldUntil(key, new Set());
    const isHeldPast = held !== null && state.ownDate !== null && held > state.ownDate;
    result.set(key, {
      end: dependency.blocked,
      name: state.name,
      ownDate: state.ownDate,
      couldSlipTo: isHeldPast ? held : null,
      daysLater: isHeldPast && state.ownDate !== null ? daysBetween(state.ownDate, held as CalendarDate) : 0,
      blockers,
      slippingBlockers: blockers.filter((blocker) => blocker.slipDays > 0),
    });
  }
  return result;
}

export function knockOnFor(analysis: ReadonlyMap<string, KnockOn>, end: DependencyEnd): KnockOn | null {
  return analysis.get(keyOf(end)) ?? null;
}
