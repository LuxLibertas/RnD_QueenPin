// The automatic flags beyond gate decisions, which `decisions-needed.ts` covers. Every row says why it's there,
// and a thing with several problems is one row with several reasons, not several rows (plan decision 2).
import { daysBetween, formatCalendarDate, type CalendarDate } from "./calendar-date";
import { formatCapacity } from "./capacity";
import { analyseDependencies, knockOnFor, type DependencyEnd, type KnockOn, type StoppedBlocker } from "./dependencies";
import { compareWithBudget, formatMoney, standingBudget, workItemFinance } from "./finance";
import { ageInDays, isStale } from "./freshness";
import { isOverdue } from "./milestone-status";
import { allocationsOnCurrentWork, isCurrentWork, isOnCurrentWork, personLoads, portfolioRow, type PortfolioSnapshot, type WorkItemFacts } from "./portfolio";
import { simultaneousWorkItems } from "./priorities";
import { isCriticalRisk, isPastReview, riskScore } from "./risks";
import type { AppSettings } from "./settings";
import { findSinglePointsOfFailure, type SkillGap, type SolePerson } from "./single-point-of-failure";
import { workSpan } from "./timeline";
import { isOverCapacity, nextDaysWindow } from "./utilisation";

export type AttentionGroup = "schedule" | "resources" | "risks" | "freshness";
export type AttentionSeverity = "act" | "watch";

export type AttentionSubject =
  | { type: "milestone"; id: string }
  | { type: "workItem"; id: string; kind: WorkItemFacts["kind"] }
  | { type: "person"; id: string }
  | { type: "risk"; id: string }
  | { type: "skill"; id: string };

export interface AttentionItem {
  key: string;
  group: AttentionGroup;
  severity: AttentionSeverity;
  title: string;
  /** Where it belongs, when the title alone doesn't say. */
  context: string | null;
  subject: AttentionSubject;
  /** One line each. Every automatic flag explains itself (brief section 7). */
  reasons: string[];
  /** Orders items within a severity: the bigger, the worse. */
  weight: number;
}

function days(count: number): string {
  return `${count} ${count === 1 ? "day" : "days"}`;
}

function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

function stoppedReason(blocker: StoppedBlocker): string {
  if (blocker.stoppedAs === "archived") return `Waiting on "${blocker.name}", which was archived`;
  return blocker.stoppedParentName !== null ? `Waiting on "${blocker.name}", but "${blocker.stoppedParentName}" was ${blocker.stoppedAs}` : `Waiting on "${blocker.name}", which was ${blocker.stoppedAs}`;
}

/** What late or stopped work means for something waiting on it. The same words wherever it's shown. */
export function waitingReasons(knockOn: KnockOn | null): string[] {
  if (knockOn === null) return [];
  const reasons = knockOn.stoppedBlockers.map(stoppedReason);
  reasons.push(...knockOn.slippingBlockers.map((blocker) => `Waiting on "${blocker.name}", which is ${days(blocker.slipDays)} late`));
  if (knockOn.couldSlipTo !== null) {
    const cause = knockOn.blockers[0]?.name;
    reasons.push(`Could slip by ${days(knockOn.daysLater)} to ${formatCalendarDate(knockOn.couldSlipTo)}${cause ? `, because of "${cause}"` : ""}`);
  }
  return reasons;
}

/** The same words on the dashboard and the People page. */
export function skillGapReason(gap: SkillGap): string {
  const needs = `${listNames(gap.workItems.map((item) => item.name))} ${gap.workItems.length === 1 ? "needs" : "need"} it`;
  return gap.holder === null ? `Nobody holds this skill, and ${needs}` : `Only ${gap.holder.name} holds this skill, and ${needs}`;
}

export function solePersonReason(sole: SolePerson): string {
  return `Critical work with only ${sole.person.name} on it`;
}

function scheduleItems(snapshot: PortfolioSnapshot, today: CalendarDate): AttentionItem[] {
  const analysis = analyseDependencies(snapshot, today);
  const nameOf = (id: string) => snapshot.workItems.find((item) => item.id === id)?.name ?? null;
  const items: AttentionItem[] = [];

  for (const milestone of snapshot.milestones) {
    if (milestone.status === "completed" || !isOnCurrentWork(snapshot, milestone)) continue;
    const end: DependencyEnd = { kind: "milestone", id: milestone.id };
    const overdue = isOverdue(milestone, today);
    const isBlocked = milestone.status === "blocked";
    const knockOn = knockOnFor(analysis, end);
    const waiting = waitingReasons(knockOn);
    if (!overdue && !isBlocked && waiting.length === 0) continue;

    const date = milestone.forecastDate ?? milestone.baselineDate;
    const overdueDays = overdue && date !== null ? daysBetween(date, today) : 0;
    const reasons = [...(overdue ? [`Overdue by ${days(overdueDays)}`] : []), ...(isBlocked ? ["Marked as blocked"] : []), ...waiting];
    items.push({
      key: `milestone:${milestone.id}`,
      group: "schedule",
      severity: isBlocked || (overdue && milestone.isCritical) || (knockOn?.stoppedBlockers.length ?? 0) > 0 ? "act" : "watch",
      title: milestone.name,
      context: nameOf(milestone.workItemId),
      subject: { type: "milestone", id: milestone.id },
      reasons,
      weight: overdueDays + (knockOn?.daysLater ?? 0),
    });
  }

  for (const item of snapshot.workItems) {
    const isBlocked = item.kind === "project" && item.status === "blocked";
    const knockOn = knockOnFor(analysis, { kind: "workItem", id: item.id });
    const waiting = waitingReasons(knockOn);
    if (!isBlocked && waiting.length === 0) continue;
    items.push({
      key: `workItem:${item.id}`,
      group: "schedule",
      severity: isBlocked || (knockOn?.stoppedBlockers.length ?? 0) > 0 ? "act" : "watch",
      title: item.name,
      context: null,
      subject: { type: "workItem", id: item.id, kind: item.kind },
      reasons: [...(isBlocked ? ["Marked as blocked"] : []), ...waiting],
      weight: knockOn?.daysLater ?? 0,
    });
  }
  return items;
}

/**
 * Over budget by more than the tolerance in Settings, forecast as the plan stands today (ADR 0011). Only work with a
 * budget can be over it, so nothing else is costed here.
 */
function budgetOverrun(item: WorkItemFacts, snapshot: PortfolioSnapshot, today: CalendarDate, settings: AppSettings): { reason: string; weight: number } | null {
  const budget = standingBudget(snapshot.money.budgets.filter((row) => row.workItemId === item.id));
  if (budget === null) return null;
  const finance = workItemFinance(
    { id: item.id, name: item.name, kind: item.kind, isCurrent: true, span: workSpan(item) },
    { people: snapshot.people, rates: snapshot.money.rates, lines: snapshot.money.lines, allocations: [...snapshot.allocations, ...snapshot.money.archivedPeopleAllocations], corrections: snapshot.money.corrections },
    today,
    settings.planningHorizonMonths,
  );
  const comparison = compareWithBudget(finance, budget.amounts, settings.budgetTolerancePercent);
  if (!comparison.isOverrun || comparison.variance === null || comparison.budgetTotal === null) return null;
  const money = (amount: number) => formatMoney(amount, settings.currency);
  const percent = comparison.variancePercent === null ? "" : ` (${comparison.variancePercent.toFixed(1)}%)`;
  const later = comparison.monthsLater !== null && comparison.monthsLater > 0 ? `, and spending runs ${comparison.monthsLater === 1 ? "1 month" : `${comparison.monthsLater} months`} past it` : "";
  return {
    reason: `Over budget: forecast ${money(comparison.forecastTotal)} against ${money(comparison.budgetTotal)}, ${money(comparison.variance)}${percent} over, above the tolerance of ${settings.budgetTolerancePercent}%${later}`,
    weight: Math.round(comparison.variancePercent ?? 100),
  };
}

function resourceItems(snapshot: PortfolioSnapshot, today: CalendarDate, settings: AppSettings): AttentionItem[] {
  const window = nextDaysWindow(today, settings.utilisationWindowDays);
  const display = (mfte: number) => formatCapacity(mfte, settings.capacityDisplay, settings.standardHoursPerWeek);
  const items = new Map<string, AttentionItem>();

  function add(item: Omit<AttentionItem, "group">): void {
    const existing = items.get(item.key);
    if (!existing) {
      items.set(item.key, { ...item, group: "resources" });
      return;
    }
    existing.reasons.push(...item.reasons);
    existing.weight += item.weight;
    if (item.severity === "act") existing.severity = "act";
  }

  const { skills, people } = findSinglePointsOfFailure(snapshot, window);
  for (const gap of skills) {
    add({
      key: `skill:${gap.skillId}`,
      severity: gap.holder === null || gap.workItems.length > 1 ? "act" : "watch",
      title: gap.skillName,
      context: null,
      subject: { type: "skill", id: gap.skillId },
      reasons: [skillGapReason(gap)],
      weight: gap.workItems.length * 50,
    });
  }

  const loads = personLoads(snapshot, today, settings);
  const limit = 100 + settings.overAllocationTolerancePercent;
  const counted = allocationsOnCurrentWork(snapshot);
  for (const person of snapshot.people) {
    const load = loads.get(person.id);
    if (load && isOverCapacity(load, settings.overAllocationTolerancePercent)) {
      const utilisation = load.utilisationPercent;
      const isReducedByLeave = load.effectiveCapacityMfte < load.capacityMfte;
      add({
        key: `person:${person.id}`,
        severity: "act",
        title: person.name,
        context: null,
        subject: { type: "person", id: person.id },
        reasons: [
          utilisation === null
            ? `Over capacity, with ${display(load.allocatedMfte)} allocated and no capacity available over the next ${settings.utilisationWindowDays} days${isReducedByLeave ? ", because of leave or other unavailability" : ""}`
            : `Over capacity at ${Math.round(utilisation)}% over the next ${settings.utilisationWindowDays} days: ${display(load.allocatedMfte)} allocated of ${display(load.effectiveCapacityMfte)} available${isReducedByLeave ? ", which leave or other unavailability reduces" : ""}`,
        ],
        // Nothing can be done with no capacity at all, so it outranks any percentage.
        weight: utilisation === null ? Number.MAX_SAFE_INTEGER : utilisation - limit,
      });
    }
    const simultaneous = simultaneousWorkItems(counted, person.id, window);
    if (simultaneous.length > settings.maxSimultaneousPriorities) {
      add({
        key: `person:${person.id}`,
        severity: "watch",
        title: person.name,
        context: null,
        subject: { type: "person", id: person.id },
        reasons: [`Spread across ${simultaneous.length} work items at once, above the limit of ${settings.maxSimultaneousPriorities}`],
        weight: 10,
      });
    }
  }

  const events: never[] = [];
  for (const item of snapshot.workItems) {
    if (!isCurrentWork(item)) continue;
    const overrun = budgetOverrun(item, snapshot, today, settings);
    if (overrun !== null) {
      add({
        key: `workItem:${item.id}`,
        severity: item.isCritical ? "act" : "watch",
        title: item.name,
        context: null,
        subject: { type: "workItem", id: item.id, kind: item.kind },
        reasons: [overrun.reason],
        weight: overrun.weight,
      });
    }
    const { requiredMfte, allocatedMfte, isUnderResourced } = portfolioRow(item, snapshot, today, settings, events).resources;
    if (isUnderResourced && requiredMfte !== null) {
      add({
        key: `workItem:${item.id}`,
        severity: item.isCritical ? "act" : "watch",
        title: item.name,
        context: null,
        subject: { type: "workItem", id: item.id, kind: item.kind },
        reasons: [`Under-resourced: ${display(allocatedMfte)} allocated of ${display(requiredMfte)} required`],
        weight: requiredMfte - allocatedMfte,
      });
    }
  }
  for (const sole of people) {
    add({
      key: `workItem:${sole.workItem.id}`,
      severity: "watch",
      title: sole.workItem.name,
      context: null,
      subject: { type: "workItem", id: sole.workItem.id, kind: sole.workItem.kind },
      reasons: [solePersonReason(sole)],
      weight: 25,
    });
  }
  return [...items.values()];
}

function riskItems(snapshot: PortfolioSnapshot, today: CalendarDate, settings: AppSettings): AttentionItem[] {
  return snapshot.risks.flatMap((risk): AttentionItem[] => {
    if (!isOnCurrentWork(snapshot, risk)) return [];
    const isCritical = isCriticalRisk(risk, settings.criticalRiskScore);
    const isLate = isPastReview(risk, today);
    if (!isCritical && !isLate) return [];
    const score = riskScore(risk);
    const reasons = [
      ...(isCritical ? [`Scores ${score} (${risk.probability} × ${risk.impact}), at or above the critical score of ${settings.criticalRiskScore}`] : []),
      ...(isLate && risk.reviewDate !== null ? [`Review was due ${days(daysBetween(risk.reviewDate, today))} ago`] : []),
    ];
    return [
      {
        key: `risk:${risk.id}`,
        group: "risks",
        severity: isCritical ? "act" : "watch",
        title: risk.description,
        context: snapshot.workItems.find((item) => item.id === risk.workItemId)?.name ?? null,
        subject: { type: "risk", id: risk.id },
        reasons,
        weight: score,
      },
    ];
  });
}

function freshnessItems(snapshot: PortfolioSnapshot, today: CalendarDate, settings: AppSettings): AttentionItem[] {
  return snapshot.workItems.filter(isCurrentWork).flatMap((item): AttentionItem[] => {
    if (!isStale(item.lastUpdatedAt, today, settings.staleAfterDays)) return [];
    const age = ageInDays(item.lastUpdatedAt, today);
    return [
      {
        key: `stale:${item.id}`,
        group: "freshness",
        severity: "watch",
        title: item.name,
        context: null,
        subject: { type: "workItem", id: item.id, kind: item.kind },
        reasons: [age === null ? "No update has ever been recorded" : `No meaningful update for ${days(age)}, above the limit of ${settings.staleAfterDays}`],
        weight: age ?? Number.MAX_SAFE_INTEGER,
      },
    ];
  });
}

function bySeverity(a: AttentionItem, b: AttentionItem): number {
  return Number(a.severity !== "act") - Number(b.severity !== "act") || b.weight - a.weight || a.title.localeCompare(b.title);
}

export type AttentionGroups = Readonly<Record<AttentionGroup, readonly AttentionItem[]>>;

export function buildAttention(snapshot: PortfolioSnapshot, today: CalendarDate, settings: AppSettings): AttentionGroups {
  return {
    schedule: scheduleItems(snapshot, today).sort(bySeverity),
    resources: resourceItems(snapshot, today, settings).sort(bySeverity),
    risks: riskItems(snapshot, today, settings).sort(bySeverity),
    freshness: freshnessItems(snapshot, today, settings).sort(bySeverity),
  };
}
