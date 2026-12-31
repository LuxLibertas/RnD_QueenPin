// What-if scenarios: the list, one against the real plan, and what promoting it would do.
import { z } from "zod";
import type { CapacityMix } from "@/domain/capacity-mix";
import { planPromotion, scenarioImpact, type PromotionPlan, type ScenarioImpact } from "@/domain/scenario";
import { PRIORITIES } from "@/domain/vocabulary";
import type { Period } from "@/domain/allocation-change";
import { getScenario as loadScenario, listScenarios, type ScenarioLine } from "@/server/queries/scenarios";
import { formatPercent } from "@/ui/format";
import { PRIORITY_LABELS, SCENARIO_STATUS_LABELS } from "@/ui/labels";
import { page, paging, readTool, revisionFor, ToolInputError, type Session } from "./shared.mts";
import { localTime, refView } from "./views.mts";

const share = ({ capacity }: Session, mfte: number) => (mfte === 0 ? "Nothing" : capacity(mfte));

function lineView(session: Session, line: ScenarioLine) {
  return { person: { id: line.personId, name: line.personName }, workItem: refView({ id: line.workItemId, name: line.workItemName, kind: line.workItemKind }), share: share(session, line.mfte), from: line.startDate, to: line.endDate, ...(line.note === "" ? {} : { note: line.note }) };
}

const FLAG_CHANGES = { raised: "New problem", cleared: "Problem solved", changed: "Problem changed" };

function impactView(session: Session, impact: ScenarioImpact) {
  const { capacity } = session;
  const span = (index: number) => ({ from: impact.windows[index]?.start, to: impact.windows[index]?.end });
  const mixText = (mix: CapacityMix) => Object.fromEntries(PRIORITIES.map((priority) => [PRIORITY_LABELS[priority], capacity(mix.byPriority[priority])]));
  return {
    basis: "Averages over consecutive periods, real plan against the plan with this scenario. Only what differs is listed. It says nothing about dates, because QueenPin doesn't link time to delivery.",
    people: impact.people
      .filter((person) => person.isChanged)
      .map((person) => ({
        id: person.id,
        name: person.name,
        periods: person.periods.flatMap((period, index) =>
          period.plan.allocatedMfte === period.scenario.allocatedMfte
            ? []
            : [
                {
                  ...span(index),
                  plan: { allocated: capacity(period.plan.allocatedMfte), utilisation: formatPercent(period.plan.utilisationPercent), isOverCapacity: period.isPlanOver },
                  scenario: { allocated: capacity(period.scenario.allocatedMfte), utilisation: formatPercent(period.scenario.utilisationPercent), isOverCapacity: period.isScenarioOver },
                },
              ],
        ),
      })),
    work: impact.work
      .filter((item) => item.isChanged)
      .map((item) => ({
        ...refView(item),
        periods: item.periods.flatMap((period, index) =>
          period.plan.allocatedMfte === period.scenario.allocatedMfte && period.plan.peopleCount === period.scenario.peopleCount
            ? []
            : [
                {
                  ...span(index),
                  required: period.plan.requiredMfte === null ? "Not set" : capacity(period.plan.requiredMfte),
                  plan: { allocated: capacity(period.plan.allocatedMfte), people: period.plan.peopleCount, isUnderResourced: period.plan.isUnderResourced },
                  scenario: { allocated: capacity(period.scenario.allocatedMfte), people: period.scenario.peopleCount, isUnderResourced: period.scenario.isUnderResourced },
                },
              ],
        ),
      })),
    flagChanges: impact.flagChanges.map((change) => ({ change: FLAG_CHANGES[change.kind], about: change.title, from: change.from, to: change.to, withThePlan: change.planReasons, withTheScenario: change.scenarioReasons })),
    capacityByPriority: impact.mix.flatMap((mix, index) => (PRIORITIES.every((priority) => mix.plan.byPriority[priority] === mix.scenario.byPriority[priority]) ? [] : [{ ...span(index), plan: mixText(mix.plan), scenario: mixText(mix.scenario) }])),
  };
}

function promotionView(session: Session, plan: PromotionPlan<ScenarioLine>) {
  const periods = (rows: readonly Period[]) => rows.map((row) => ({ share: share(session, row.mfte), from: row.startDate, to: row.endDate }));
  return {
    wouldChange: plan.steps.filter((step) => step.isChange).map((step) => ({ ...lineView(session, step.row), from: step.startDate, planToday: periods(step.current), ...(step.isClipped ? { note: "Started in the past, so only the part from today on would apply" } : {}) })),
    alreadyInThePlan: plan.steps.filter((step) => !step.isChange).map((step) => lineView(session, step.row)),
    tooLate: plan.past.map((row) => lineView(session, row)),
    cannotApply: plan.notApplicable.map((row) => ({ ...lineView(session, row), reason: "The person is archived, or the work has stopped or been archived" })),
  };
}

export const getScenario = readTool({
  name: "get_scenario",
  title: "What-if scenarios",
  description:
    "What-if plans, kept apart from the real plan. Without an id, lists them. With an id, gives its lines and, while it's open, how people's load, staffing and flags would differ from the real plan, and what promoting it would change.",
  input: z.strictObject({ id: z.string().optional().describe("A scenario's id, from the list this tool gives without one"), ...paging(25) }),
  withheld: "any effect on costs and over-budget flags is left out.",
  run: (session, { id, ...paged }) => {
    const { db, snapshot, settings, today } = session;
    const summary = (row: ReturnType<typeof listScenarios>[number]) => ({ id: row.id, name: row.name, description: row.description, status: SCENARIO_STATUS_LABELS[row.status], created: localTime(row.createdAt), resolved: row.resolvedAt === null ? null : localTime(row.resolvedAt), lines: row.lineCount });
    if (id === undefined) return page(listScenarios(db).map(summary), paged);
    const found = loadScenario(db, id);
    if (found === null) throw new ToolInputError("There is no scenario with that id. Call get_scenario without an id to list them.");
    const { lines, ...record } = found;
    const facts = { ...summary({ ...record, lineCount: lines.length }), ...revisionFor(session, "scenario", id) };
    const lineViews = { lines: lines.map((line) => ({ ...(session.config.allowChanges ? { id: line.id } : {}), ...lineView(session, line) })) };
    if (found.status !== "open") return { ...facts, ...lineViews, note: "It's settled, and the plan has moved on since, so there's no comparison. This is the record of what it proposed." };
    return { ...facts, ...lineViews, comparedWithThePlan: impactView(session, scenarioImpact(snapshot, lines, today, settings)), promotingIt: promotionView(session, planPromotion(snapshot, lines, today)) };
  },
});
