import type { CalendarDate } from "./calendar-date";
import { gateState, type GateDates } from "./gate-status";
import { effectiveDate, isOverdue, type MilestoneDates } from "./milestone-status";

export interface PortfolioEvent {
  kind: "milestone" | "gate";
  id: string;
  workItemId: string;
  name: string;
  date: CalendarDate;
  isOverdue: boolean;
  isCritical: boolean;
}

export interface EventMilestone extends MilestoneDates {
  id: string;
  workItemId: string;
  name: string;
  isCritical: boolean;
}

export interface EventGate extends GateDates {
  id: string;
  workItemId: string;
  name: string;
}

/** Everything still to happen, earliest first, so overdue items lead. Dateless items have no place in time. */
export function openEvents(milestones: readonly EventMilestone[], gates: readonly EventGate[], today: CalendarDate): PortfolioEvent[] {
  const events: PortfolioEvent[] = [];
  for (const milestone of milestones) {
    const date = effectiveDate(milestone);
    if (milestone.status === "completed" || date === null) continue;
    events.push({
      kind: "milestone",
      id: milestone.id,
      workItemId: milestone.workItemId,
      name: milestone.name,
      date,
      isOverdue: isOverdue(milestone, today),
      isCritical: milestone.isCritical,
    });
  }
  for (const gate of gates) {
    const state = gateState(gate, today);
    if (!state.isAwaitingDecision || state.dueDate === null) continue;
    events.push({
      kind: "gate",
      id: gate.id,
      workItemId: gate.workItemId,
      name: gate.name,
      date: state.dueDate,
      isOverdue: state.isOverdue,
      isCritical: true,
    });
  }
  return events.sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
}
