import { daysBetween, type CalendarDate } from "./calendar-date";
import { gateState, openConditions } from "./gate-status";
import { effectiveDate } from "./milestone-status";
import { isOnCurrentWork, type PortfolioSnapshot } from "./portfolio";
import type { AppSettings } from "./settings";

export interface DecisionNeeded {
  kind: "gate" | "condition";
  /** The gate itself, or the gate a condition belongs to. */
  gateId: string;
  /** What needs deciding: the gate's name or the condition's text. */
  title: string;
  gateName: string;
  workItemId: string;
  workItemName: string;
  /** Null only for a condition recorded without a due date. */
  date: CalendarDate | null;
  isOverdue: boolean;
  /** One line saying why this is here. Every automatic flag explains itself (brief section 7). */
  why: string;
}

function days(count: number): string {
  return `${count} ${count === 1 ? "day" : "days"}`;
}

function whenText(date: CalendarDate, today: CalendarDate): string {
  const distance = daysBetween(today, date);
  if (distance < 0) return `overdue by ${days(-distance)}`;
  if (distance === 0) return "due today";
  return `due in ${days(distance)}`;
}

/**
 * Decisions the lead owes: gates overdue or inside the look-ahead, and tracked conditions likewise.
 * An open condition with no due date always shows, because no date could ever bring it into view.
 */
export function decisionsNeeded(snapshot: PortfolioSnapshot, today: CalendarDate, settings: AppSettings): DecisionNeeded[] {
  const items: DecisionNeeded[] = [];
  const nameOf = (workItemId: string) => snapshot.workItems.find((item) => item.id === workItemId)?.name ?? "Unknown";

  for (const gate of snapshot.gates) {
    if (!isOnCurrentWork(snapshot, gate)) continue;
    const state = gateState(gate, today);
    const base = { gateId: gate.id, gateName: gate.name, workItemId: gate.workItemId, workItemName: nameOf(gate.workItemId) };

    if (state.isAwaitingDecision && state.dueDate !== null && daysBetween(today, state.dueDate) <= settings.gateLookaheadDays) {
      const lead = state.isDeferred ? `Deferred, and the review is ${whenText(state.dueDate, today)}` : `Decision ${whenText(state.dueDate, today)}`;
      const dueDate = state.dueDate;
      const lateEvidence = snapshot.milestones.find((milestone) => {
        if (!gate.linkedMilestoneIds.includes(milestone.id) || milestone.status === "completed") return false;
        const expected = effectiveDate(milestone);
        return expected !== null && expected > dueDate;
      });
      const evidenceNote = lateEvidence ? `. Linked milestone "${lateEvidence.name}" isn't expected until ${days(daysBetween(dueDate, effectiveDate(lateEvidence) as CalendarDate))} after this date` : "";
      items.push({ ...base, kind: "gate", title: gate.name, date: state.dueDate, isOverdue: state.isOverdue, why: `${lead}${evidenceNote}` });
    }

    for (const condition of openConditions(gate.decisions, gate.conditions)) {
      const { dueDate } = condition;
      if (dueDate !== null && daysBetween(today, dueDate) > settings.gateLookaheadDays) continue;
      items.push({
        ...base,
        kind: "condition",
        title: condition.description,
        date: dueDate,
        isOverdue: dueDate !== null && dueDate < today,
        why: `Condition on the CONDITIONAL GO at "${gate.name}", ${dueDate === null ? "with no due date" : whenText(dueDate, today)}`,
      });
    }
  }

  return items.sort((a, b) => Number(a.date === null) - Number(b.date === null) || (a.date ?? "").localeCompare(b.date ?? "") || a.title.localeCompare(b.title));
}
