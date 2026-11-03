import { and, eq } from "drizzle-orm";
import { paintPeriod, type PlannedRow } from "@/domain/allocation-change";
import { formatFte } from "@/domain/capacity";
import { formatCalendarDate as day } from "@/domain/calendar-date";
import { applyScenarioOverlay, isApplicable, moveShare, planPromotion } from "@/domain/scenario";
import { allocation, scenario, person, workItem } from "@/server/db/schema";
import { getPortfolioSnapshot } from "@/server/queries/portfolio";
import { loadScenarioRows } from "@/server/queries/scenarios";
import { DomainError, inTransaction, logChange, type ServiceContext } from "./context";
import { recordDecision } from "./register";
import { applyAllocationChanges, periodWords, requireFromToday, setAllocationPeriod } from "./resources";

function requireOpenScenario(ctx: ServiceContext, scenarioId: string): { id: string; name: string } {
  const row = ctx.db.select().from(scenario).where(eq(scenario.id, scenarioId)).get();
  if (!row) throw new DomainError(`Scenario ${scenarioId} not found`);
  if (row.status !== "open") throw new DomainError(`"${row.name}" has been ${row.status}, so it can no longer change.`);
  return { id: row.id, name: row.name };
}

function nameOf(ctx: ServiceContext, personId: string, workItemId: string): { who: string; what: string } {
  const who = ctx.db.select({ name: person.name }).from(person).where(eq(person.id, personId)).get();
  const what = ctx.db.select({ name: workItem.name }).from(workItem).where(eq(workItem.id, workItemId)).get();
  if (!who) throw new DomainError(`Person ${personId} not found`);
  if (!what) throw new DomainError(`Work item ${workItemId} not found`);
  return { who: who.name, what: what.name };
}

interface ScenarioPeriod {
  personId: string;
  workItemId: string;
  startDate: string;
  endDate: string | null;
  mfte: number;
}

function writeScenarioPeriod(ctx: ServiceContext, scenarioId: string, period: ScenarioPeriod): void {
  const rows = ctx.db
    .select()
    .from(allocation)
    .where(and(eq(allocation.scenarioId, scenarioId), eq(allocation.personId, period.personId), eq(allocation.workItemId, period.workItemId)))
    .all();
  applyAllocationChanges(ctx, paintPeriod(rows, period, { keepZero: true }), rows, { personId: period.personId, workItemId: period.workItemId, scenarioId });
}

function logScenarioEdit(ctx: ServiceContext, target: { id: string; name: string }, workItemId: string, action: string, summary: string): void {
  // Not significant: thinking about a change isn't an update to the work.
  logChange(ctx, { entityType: "scenario", entityId: target.id, workItemId, action, summary: `In scenario "${target.name}": ${summary}`, isSignificant: false });
}

export function setScenarioPeriod(ctx: ServiceContext, input: ScenarioPeriod & { scenarioId: string; today: string }): void {
  inTransaction(ctx, (tx) => {
    const target = requireOpenScenario(tx, input.scenarioId);
    requireFromToday(input.startDate, input.endDate, input.today);
    const { who, what } = nameOf(tx, input.personId, input.workItemId);
    const snapshot = getPortfolioSnapshot(tx.db);
    if (!isApplicable(snapshot, input)) throw new DomainError(`${who} on "${what}" can't be planned: one of them is archived or the work has stopped.`);
    writeScenarioPeriod(tx, input.scenarioId, input);
    logScenarioEdit(tx, target, input.workItemId, "changed", `${who} on "${what}" set to ${formatFte(input.mfte)} ${periodWords(input.startDate, input.endDate)}`);
  });
}

export interface ScenarioMove {
  scenarioId: string;
  personId: string;
  fromWorkItemId: string;
  toWorkItemId: string;
  startDate: string;
  endDate: string | null;
  mfte: number;
  today: string;
}

/** "This person moves this much from one item to another", on top of whatever the scenario already says. */
export function addScenarioMove(ctx: ServiceContext, input: ScenarioMove): void {
  inTransaction(ctx, (tx) => {
    const target = requireOpenScenario(tx, input.scenarioId);
    requireFromToday(input.startDate, input.endDate, input.today);
    if (input.fromWorkItemId === input.toWorkItemId) throw new DomainError("A move needs two different work items.");
    if (input.mfte <= 0) throw new DomainError("A move needs an amount above zero.");
    const from = nameOf(tx, input.personId, input.fromWorkItemId);
    const to = nameOf(tx, input.personId, input.toWorkItemId);

    const snapshot = getPortfolioSnapshot(tx.db);
    for (const workItemId of [input.fromWorkItemId, input.toWorkItemId]) {
      if (!isApplicable(snapshot, { personId: input.personId, workItemId })) throw new DomainError(`${from.who} can't be moved: they're archived, or the work is archived or has stopped.`);
    }
    const seen = applyScenarioOverlay(snapshot, loadScenarioRows(tx.db, input.scenarioId));
    const rowsOf = (workItemId: string): PlannedRow[] =>
      seen.allocations
        .filter((row) => row.personId === input.personId && row.workItemId === workItemId)
        .map((row, index) => ({ id: String(index), startDate: row.start, endDate: row.end, mfte: row.mfte }));

    const result = moveShare(rowsOf(input.fromWorkItemId), rowsOf(input.toWorkItemId), input);
    if (!result.ok) {
      throw new DomainError(`${from.who} has ${formatFte(result.holdsMfte)} on "${from.what}" on ${day(result.shortOn)}, less than the ${formatFte(input.mfte)} to move.`);
    }
    const write = (workItemId: string, period: (typeof result.from)[number]) => writeScenarioPeriod(tx, input.scenarioId, { personId: input.personId, workItemId, ...period });
    for (const period of result.from) write(input.fromWorkItemId, period);
    for (const period of result.to) write(input.toWorkItemId, period);

    const summary = `${from.who} moves ${formatFte(input.mfte)} from "${from.what}" to "${to.what}" ${periodWords(input.startDate, input.endDate)}`;
    logScenarioEdit(tx, target, input.fromWorkItemId, "moved", summary);
    logScenarioEdit(tx, target, input.toWorkItemId, "moved", summary);
  });
}

/** Takes one line out of a scenario, so the real plan applies again on those dates. */
export function removeScenarioRow(ctx: ServiceContext, scenarioId: string, rowId: string): void {
  inTransaction(ctx, (tx) => {
    const target = requireOpenScenario(tx, scenarioId);
    const row = tx.db
      .select()
      .from(allocation)
      .where(and(eq(allocation.id, rowId), eq(allocation.scenarioId, scenarioId)))
      .get();
    if (!row) throw new DomainError("That line is no longer in this scenario.");
    const { who, what } = nameOf(tx, row.personId, row.workItemId);
    tx.db.delete(allocation).where(eq(allocation.id, rowId)).run();
    logScenarioEdit(tx, target, row.workItemId, "removed", `removed ${who} on "${what}" at ${formatFte(row.mfte)} ${periodWords(row.startDate, row.endDate)}`);
  });
}

/**
 * Makes a scenario the plan, from today on, as one action. Its rows stay as the record of what was promoted, and the
 * rationale goes in the decision log. Worked out again here, so it can't act on a preview the plan has since overtaken.
 */
export function promoteScenario(ctx: ServiceContext, input: { scenarioId: string; rationale: string; decidedById: string | null; today: string }): void {
  inTransaction(ctx, (tx) => {
    const target = requireOpenScenario(tx, input.scenarioId);
    const plan = planPromotion(getPortfolioSnapshot(tx.db), loadScenarioRows(tx.db, input.scenarioId), input.today);
    const changing = plan.steps.filter((step) => step.isChange);
    if (changing.length === 0) throw new DomainError("Nothing in this scenario would change the plan from today on. Discard it instead.");

    for (const step of changing) {
      setAllocationPeriod(tx, { personId: step.row.personId, workItemId: step.row.workItemId, startDate: step.startDate, endDate: step.endDate, mfte: step.mfte, today: input.today });
    }
    recordDecision(tx, { category: "resources", title: `Promoted scenario "${target.name}"`, rationale: input.rationale, decidedById: input.decidedById, decidedOn: input.today });
    tx.db.update(scenario).set({ status: "promoted", resolvedAt: tx.now() }).where(eq(scenario.id, input.scenarioId)).run();
    logChange(tx, { entityType: "scenario", entityId: input.scenarioId, workItemId: null, action: "promoted", summary: `Promoted scenario "${target.name}" to the plan` });
  });
}

/** Sets a scenario aside. It stays on record, because what was considered and rejected is worth keeping. */
export function discardScenario(ctx: ServiceContext, input: { scenarioId: string; reason: string | null }): void {
  inTransaction(ctx, (tx) => {
    const target = requireOpenScenario(tx, input.scenarioId);
    tx.db.update(scenario).set({ status: "discarded", resolvedAt: tx.now() }).where(eq(scenario.id, input.scenarioId)).run();
    logChange(tx, { entityType: "scenario", entityId: input.scenarioId, workItemId: null, action: "discarded", summary: `Discarded scenario "${target.name}"${input.reason ? `: ${input.reason}` : ""}` });
  });
}
