import type { CalendarDate } from "./calendar-date";
import { needsDecisionSoon } from "./gate-status";
import { isDueWithin, isOverdue } from "./milestone-status";
import { isActiveWork, isOnCurrentWork, personLoads, type GateFacts, type MilestoneFacts, type PortfolioSnapshot } from "./portfolio";
import type { AppSettings } from "./settings";
import { teamUtilisationPercent } from "./utilisation";

// Each KPI has one predicate, and its card's filtered list uses the same one, so the two can't disagree.
export function milestonesDueSoon(snapshot: PortfolioSnapshot, today: CalendarDate, settings: AppSettings): MilestoneFacts[] {
  return snapshot.milestones.filter((milestone) => isOnCurrentWork(snapshot, milestone) && isDueWithin(milestone, today, settings.milestoneLookaheadDays));
}

export function overdueMilestones(snapshot: PortfolioSnapshot, today: CalendarDate): MilestoneFacts[] {
  return snapshot.milestones.filter((milestone) => isOnCurrentWork(snapshot, milestone) && isOverdue(milestone, today));
}

export function gatesAwaitingDecision(snapshot: PortfolioSnapshot, today: CalendarDate, settings: AppSettings): GateFacts[] {
  return snapshot.gates.filter((gate) => isOnCurrentWork(snapshot, gate) && needsDecisionSoon(gate, today, settings.gateLookaheadDays));
}

export interface Kpis {
  activeObjectives: number;
  activeProjects: number;
  milestonesDueSoon: number;
  gatesAwaitingDecision: number;
  overdueMilestones: number;
  teamUtilisationPercent: number | null;
}

export function computeKpis(snapshot: PortfolioSnapshot, today: CalendarDate, settings: AppSettings): Kpis {
  return {
    activeObjectives: snapshot.workItems.filter((item) => item.kind === "objective" && isActiveWork(item)).length,
    activeProjects: snapshot.workItems.filter((item) => item.kind === "project" && isActiveWork(item)).length,
    milestonesDueSoon: milestonesDueSoon(snapshot, today, settings).length,
    gatesAwaitingDecision: gatesAwaitingDecision(snapshot, today, settings).length,
    overdueMilestones: overdueMilestones(snapshot, today).length,
    teamUtilisationPercent: teamUtilisationPercent([...personLoads(snapshot, today, settings).values()]),
  };
}
