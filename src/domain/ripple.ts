// "If this slips, what moves?" Answered by running the real dependency analysis on a copy of the plan (ADR 0009).
import { addDays, daysBetween, type CalendarDate } from "./calendar-date";
import { analyseDependencies, type DependencyEnd, type KnockOn } from "./dependencies";
import { effectiveDate } from "./milestone-status";
import type { MilestoneFacts, PortfolioSnapshot, WorkItemFacts } from "./portfolio";

type PlanGraph = Pick<PortfolioSnapshot, "dependencies" | "milestones" | "workItems">;

export interface RippleEffect {
  end: DependencyEnd;
  name: string;
  /** When it's expected now: its own date, or later if something already holds it up. */
  from: CalendarDate;
  /** When it would be expected after the slip. */
  to: CalendarDate;
  days: number;
}

const shift = (date: CalendarDate | null, days: number): CalendarDate | null => (date === null ? null : addDays(date, days));

/**
 * The plan with one item later by `days`, as a forecast change would make it. Finished work can't slip, so it comes
 * back unchanged. A project that hasn't started moves whole; one under way moves only its end. A work item carries its
 * open milestones with it, because a collapsed row in the matrix stands for them and shows their links.
 */
export function withSlip(graph: PlanGraph, end: DependencyEnd, days: number): PlanGraph {
  const slipMilestone = (milestone: MilestoneFacts): MilestoneFacts => (milestone.status === "completed" ? milestone : { ...milestone, forecastDate: shift(effectiveDate(milestone), days) });
  if (end.kind === "milestone") {
    return { ...graph, milestones: graph.milestones.map((milestone) => (milestone.id === end.id ? slipMilestone(milestone) : milestone)) };
  }
  const item = graph.workItems.find((candidate) => candidate.id === end.id);
  if (!item || (item.kind === "project" && item.actualEndDate !== null)) return graph;
  const slipped = ((): WorkItemFacts => {
    if (item.kind === "objective") return { ...item, targetDate: shift(item.targetDate, days) };
    const finish = item.forecastEndDate ?? item.baselineEndDate;
    if (item.actualStartDate !== null) return { ...item, forecastEndDate: shift(finish, days) };
    return { ...item, forecastStartDate: shift(item.forecastStartDate ?? item.baselineStartDate, days), forecastEndDate: shift(finish, days) };
  })();
  return {
    ...graph,
    workItems: graph.workItems.map((candidate) => (candidate.id === end.id ? slipped : candidate)),
    milestones: graph.milestones.map((milestone) => (milestone.workItemId === end.id ? slipMilestone(milestone) : milestone)),
  };
}

function expected(knockOn: KnockOn): CalendarDate | null {
  return knockOn.couldSlipTo ?? knockOn.ownDate;
}

/**
 * What would land later if `end` slipped by `days`, through chains, latest knock-on first. This only reports: nothing
 * is saved, and forecasts stay the user's to change (ADR 0005). A slip that still lands before today moves nothing,
 * because the analysis already treats unfinished work as landing no earlier than today.
 */
export function rippleOf(graph: PlanGraph, end: DependencyEnd, days: number, today: CalendarDate): RippleEffect[] {
  if (!Number.isInteger(days) || days <= 0) return [];
  const before = analyseDependencies(graph, today);
  const after = analyseDependencies(withSlip(graph, end, days), today);
  // What slipped by assumption isn't a knock-on: the item itself, and for a work item, its own milestones.
  const moved = new Set([`${end.kind}:${end.id}`, ...(end.kind === "workItem" ? graph.milestones.filter((milestone) => milestone.workItemId === end.id).map((milestone) => `milestone:${milestone.id}`) : [])]);
  const effects: RippleEffect[] = [];
  for (const [key, knockOn] of after) {
    if (moved.has(key)) continue;
    const previous = before.get(key);
    const from = previous ? expected(previous) : null;
    const to = expected(knockOn);
    if (from === null || to === null || to <= from) continue;
    effects.push({ end: knockOn.end, name: knockOn.name, from, to, days: daysBetween(from, to) });
  }
  return effects.sort((a, b) => b.days - a.days || a.name.localeCompare(b.name));
}
