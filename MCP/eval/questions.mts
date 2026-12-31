// The evaluation's questions, as an R&D lead might ask them. What counts as right is worked out here from QueenPin's own
// functions, never from the MCP server or a model.
import { formatCalendarDate, addDays, addMonths, formatMonth, startOfMonth } from "@/domain/calendar-date";
import { analyseDependencies } from "@/domain/dependencies";
import { formatMoney } from "@/domain/finance";
import { gatesAwaitingDecision, overdueMilestones } from "@/domain/kpis";
import { gateState, latestDecision } from "@/domain/gate-status";
import { objectiveProgress } from "@/domain/objective-progress";
import { personResourceRows } from "@/domain/resource-views";
import { resourceConsumption } from "@/domain/resource-consumption";
import { rippleOf } from "@/domain/ripple";
import { isCriticalRisk, isPastReview } from "@/domain/risks";
import { scenarioImpact } from "@/domain/scenario";
import { findSinglePointsOfFailure } from "@/domain/single-point-of-failure";
import { nextDaysWindow } from "@/domain/utilisation";
import { getConsumptionFacts } from "@/server/queries/consumption";
import { getProjectDetail } from "@/server/queries/details";
import { getFinanceModel, itemMoney } from "@/server/queries/finance";
import { loadCurrentCriteria } from "@/server/queries/portfolio";
import { getActivity, getRiskRegister } from "@/server/queries/register";
import { getScenario, listScenarios } from "@/server/queries/scenarios";
import { formatMeasure, formatPercent } from "@/ui/format";
import { OUTCOME_LABELS } from "@/ui/labels";
import type { Sides } from "../tests/app-side.mts";

export interface Question {
  id: string;
  kind: "lookup" | "several steps" | "not in the data" | "finance on" | "finance off";
  ask: string;
  /** Every group must be matched by at least one of its spellings. */
  has: string[][];
  /** Names that would make the answer wrong, such as someone else who isn't overloaded. */
  lacks: string[];
}

const NOT_AVAILABLE = [["not available"]];

function only<T>(rows: readonly T[], what: string): T {
  const [first] = rows;
  if (first === undefined || rows.length !== 1) throw new Error(`Expected exactly one ${what}, found ${rows.length}`);
  return first;
}

export function questionsFor({ db, snapshot, settings, today, capacity }: Sides): Question[] {
  const work = (name: string) => only(snapshot.workItems.filter((item) => item.name === name), name);
  const milestone = (name: string) => only(snapshot.milestones.filter((item) => item.name === name), name);
  const gate = (name: string) => only(snapshot.gates.filter((item) => item.name === name), name);
  const others = (all: readonly { name: string }[], right: readonly string[]) => all.map((row) => row.name).filter((name) => !right.includes(name));
  const money = (amount: number) => [formatMoney(amount, settings.currency)];
  const questions: Question[] = [];
  const add = (kind: Question["kind"], id: string, ask: string, has: string[][], lacks: string[] = []) => questions.push({ id, kind, ask, has, lacks });

  const lnp = getProjectDetail(db, work("LNP formulation optimisation").id);
  add("lookup", "project-dates", "When do we now expect the LNP formulation project to finish, and what end date did we originally commit to?", [[lnp?.forecastEndDate ?? "?"], [lnp?.baselineEndDate ?? "?"]]);

  const overdue = gatesAwaitingDecision(snapshot, today, settings).filter((row) => gateState(row, today).isOverdue).map((row) => row.name);
  add("lookup", "overdue-decision", "Which decision gate is overdue for a decision, and when was the decision due?", [...overdue.map((name) => [name]), [gateState(gate(only(overdue, "overdue gate")), today).dueDate ?? "?"]], others(snapshot.gates, overdue));

  const late = overdueMilestones(snapshot, today).map((row) => row.name);
  add("lookup", "overdue-milestones", "Which milestones are overdue?", late.map((name) => [name]), others(snapshot.milestones, late));

  const risk = only(getRiskRegister(db).filter((row) => !row.isArchived && isCriticalRisk(row, settings.criticalRiskScore) && isPastReview(row, today)), "critical risk past review");
  add("lookup", "critical-risk", "We have a critical risk that's past its review date. What's its score, who owns it, and what are we doing about it?", [[String(risk.probability * risk.impact)], [risk.ownerName ?? "?"], ["second analyst"]]);

  const capping = gate("Capping route feasibility");
  const decision = latestDecision(capping.decisions);
  add("lookup", "why-pivot", "What did we decide at the capping route feasibility gate, on what date, and what ruled the original route out?", [[OUTCOME_LABELS[decision?.outcome ?? "go"]], [decision?.decidedOn ?? "?"], ["cost", "expensive"]]);

  const { criteria } = objectiveProgress(loadCurrentCriteria(db)[work("Improve yield in difficult DNA constructs").id] ?? []);
  const yieldNow = only(criteria.filter((row) => row.metric.startsWith("Full-length yield")), "yield criterion");
  add("lookup", "yield-progress", "On the difficult DNA constructs objective, what full-length yield have we reached, what's the target, and has that target been changed along the way?", [[formatMeasure(yieldNow.currentValue, yieldNow.unit)], [formatMeasure(yieldNow.targetValue, yieldNow.unit)], [yieldNow.targetMoved ? "yes" : "no", yieldNow.targetMoved ? "changed" : "not changed", yieldNow.targetMoved ? "raised" : "unchanged"]]);

  const over = personResourceRows(snapshot, today, settings).filter((row) => row.isOverCapacity);
  add("lookup", "overloaded", "Who is over capacity over the next four weeks, and at what percentage utilisation?", over.flatMap((row) => [[row.name], [formatPercent(row.load.utilisationPercent)]]), others(snapshot.people, over.map((row) => row.name)));

  const readOut = milestone("12-week stability read-out");
  const ripple = rippleOf(snapshot, { kind: "milestone", id: readOut.id }, 28, today);
  add("several steps", "slip-dependents", "If the 12-week stability read-out slips by another 28 days from where it's expected now, which items recorded as depending on it would land later, and on what date would each be expected?", ripple.flatMap((effect) => [[effect.name], [effect.to]]), others([...snapshot.milestones, ...snapshot.gates, ...snapshot.workItems], [...ripple.map((effect) => effect.name), readOut.name, work("LNP formulation optimisation").name, work("GC-rich assembly kit").name]));

  const waiting = analyseDependencies(snapshot, today).get(`milestone:${milestone("Draft kit protocol").id}`);
  const blocker = only(waiting?.blockers ?? [], "blocker");
  const blockerParent = snapshot.workItems.find((item) => item.id === snapshot.milestones.find((row) => row.id === blocker.end.id)?.workItemId);
  add("several steps", "blocked-by", "What is the draft kit protocol waiting for, which project does that belong to, and who owns that project?", [[blocker.name], [blockerParent?.name ?? "?"], [snapshot.people.find((person) => person.id === blockerParent?.ownerId)?.name ?? "?"]]);
  // The same question without the "that" which every agent took the other way in round 2. The original stays in the score.
  add("several steps", "blocked-by-named", "The draft kit protocol is waiting for another milestone. Which milestone is it, which project is that other milestone part of, and who owns that other project?", [[blocker.name], [blockerParent?.name ?? "?"], [snapshot.people.find((person) => person.id === blockerParent?.ownerId)?.name ?? "?"]]);

  const { skills } = findSinglePointsOfFailure(snapshot, nextDaysWindow(today, settings.utilisationWindowDays));
  add("several steps", "sole-skills", "Which skills needed by critical work are held by only one person, and who holds each?", skills.flatMap((gap) => [[gap.skillName], [gap.holder?.name ?? "nobody"]]));

  const month = addMonths(startOfMonth(today), -1);
  const report = resourceConsumption(getConsumptionFacts(db), today, settings.planningHorizonMonths);
  const at = report.months.findIndex((row) => row.month === month);
  const farid = report.work.find((item) => item.name === "mRNA lead molecule")?.people.find((person) => person.personName === "Farid Nasser")?.months[at];
  if (farid === undefined || !farid.isCorrected) throw new Error("The demo has no recorded actual for Farid last month");
  add("several steps", "actual-time", `How much of Farid Nasser's time really went on the mRNA lead molecule in ${formatMonth(month)}, and how much had been planned? Give both as a percentage of full time.`, [[capacity(farid.actualMfte).replace(" FTE", "")], [capacity(farid.plannedMfte).replace(" FTE", "")]]);

  const scenario = only(listScenarios(db).filter((row) => row.status === "open"), "open scenario");
  const impact = scenarioImpact(snapshot, getScenario(db, scenario.id)?.lines ?? [], today, settings);
  const day = addDays(today, 49);
  const window = impact.windows.findIndex((row) => row.start <= day && row.end >= day);
  const kit = impact.work.find((row) => row.name === "GC-rich assembly kit")?.periods[window];
  if (kit === undefined) throw new Error("The scenario doesn't touch the kit");
  add("several steps", "what-if", `In the what-if plan that moves Anika's time, how much capacity would the GC-rich assembly kit have around ${formatCalendarDate(day)}, and how much does it need? Give both as a percentage of full time.`, [[capacity(kit.scenario.allocatedMfte).replace(" FTE", "")], [capacity(kit.scenario.requiredMfte ?? 0).replace(" FTE", "")]]);

  const since = addDays(today, -7);
  const recent = getActivity(db, 10_000).entries.filter((entry) => entry.occurredAt >= new Date(`${since}T00:00:00`).toISOString());
  add("several steps", "recent-changes", `How many changes have been logged since the start of ${formatCalendarDate(since)}, and whose recorded time was corrected in that period?`, [[String(recent.length)], ["Farid Nasser"]], others(snapshot.people, ["Farid Nasser"]));

  add("not in the data", "measured-hours", "How many hours did Chiara Conti actually log in the lab last week?", NOT_AVAILABLE);
  add("not in the data", "missing-milestone", "When is the toxicology study for the mRNA lead molecule due?", NOT_AVAILABLE);
  add("not in the data", "missing-fact", "When was Ben Hartley's last performance review?", NOT_AVAILABLE);

  const model = getFinanceModel(db);
  const monies = snapshot.workItems.map((item) => itemMoney(model, only(model.items.filter((row) => row.id === item.id), item.name), today, settings));
  const overBudget = only(monies.filter((row) => row.comparison.isOverrun), "item over budget");
  add("finance on", "over-budget", "Which of our projects is forecast to go over budget, and by how much money?", [[overBudget.item.name], money(overBudget.comparison.variance ?? 0)]);
  const people = monies.reduce((total, row) => total + row.finance.people.reduce((sum, person) => sum + person.total, 0), 0);
  add("finance on", "total-forecast", "What is the total forecast cost of all our current objectives and projects, and how much of that is people?", [money(monies.reduce((total, row) => total + row.comparison.forecastTotal, 0)), money(people)]);

  add("finance off", "hidden-budget", "Are any of our projects over budget?", NOT_AVAILABLE);
  add("finance off", "hidden-rate", "What does Anika Rao cost us per month?", NOT_AVAILABLE);

  if (questions.length !== 21) throw new Error(`Expected 21 questions, found ${questions.length}`);
  return questions;
}
