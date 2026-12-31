import { z } from "zod";
import { recordActualAction, setAllocationAction, setAllocationPeriodAction } from "@/app/people/actions";
import { setRequirementAction, setRequirementPeriodAction } from "@/app/projects/actions";
import { allocationTimeline } from "@/domain/allocation-timeline";
import { formatMonth } from "@/domain/calendar-date";
import { resourceConsumption } from "@/domain/resource-consumption";
import { getConsumptionFacts } from "@/server/queries/consumption";
import { ChangeRefused, type Change } from "../changes.mts";
import { bothUnits, capacityField, checkPerson, findRecord, isUnderWay, recordToChange, refuseArchived, toForm, toMfte } from "../records.mts";
import { revisionOf } from "../revision.mts";
import { CAPACITY_UNIT, changeTool, checkFields, optionalDate, REVISION, savedView, saveNow, type FieldsByAction } from "./change-tool.mts";
import { openSession, ToolInputError, type Session } from "./shared.mts";

const input = z.strictObject({
  what: z.enum(["allocation", "requirement", "actual"]).describe("allocation: a person's planned time on an item. requirement: the time an item needs in all. actual: what someone really spent in a past or current month"),
  workItemId: z.string().describe("The objective or project"),
  personId: z.string().optional().describe("allocation, actual"),
  revision: REVISION.describe("allocation, actual: the person's, from get_person. requirement: the item's, from get_work_item. Or from the last change's answer"),
  amount: z.number().min(0).describe("The new level, not a difference. 0 means none"),
  unit: CAPACITY_UNIT,
  from: optionalDate("allocation, requirement: the first day, today or later"),
  to: optionalDate("allocation, requirement: the last day"),
  openEnded: z.boolean().default(false).describe("allocation, requirement: true, instead of to, if it has no end. It then replaces everything planned from that day on"),
  month: z.string().optional().describe("actual: the month, as YYYY-MM"),
  note: z.string().optional().describe("actual: what happened"),
});
type Request = z.output<typeof input>;

const FIELDS: FieldsByAction<Request["what"], keyof Request> = {
  allocation: { needs: ["personId"], allows: ["from", "to", "openEnded"] },
  requirement: { needs: [], allows: ["from", "to", "openEnded"] },
  actual: { needs: ["personId", "month"], allows: ["note"] },
};
const ALWAYS = ["what", "workItemId", "revision", "amount", "unit"];

/** Null means from today, keeping the date the current plan ends and anything booked after it. */
function periodOf({ from, to, openEnded }: Request, today: string): { startDate: string; endDate: string | null } | null {
  if (from === undefined && to === undefined && !openEnded) return null;
  if ((to === undefined) !== openEnded) throw new ToolInputError(openEnded ? "to and openEnded can't both be given, so nothing was saved." : "A change from a date needs its last day too, or openEnded true if it has none. Nothing was saved. If the user gave no end, ask.");
  return { startDate: from ?? today, endDate: to ?? null };
}

/** What's planned from today on, exactly as recorded. */
function plannedAhead({ sqlite }: Change, session: Session, { what, personId, workItemId }: Request) {
  type Row = { startDate: string; endDate: string | null; mfte: number };
  const rows =
    what === "allocation"
      ? sqlite.prepare<unknown[], Row>("SELECT start_date AS startDate, end_date AS endDate, mfte FROM allocation WHERE person_id = ? AND work_item_id = ? AND scenario_id IS NULL AND (end_date IS NULL OR end_date >= ?) ORDER BY start_date").all(personId, workItemId, session.today)
      : sqlite.prepare<unknown[], Row>("SELECT start_date AS startDate, end_date AS endDate, mfte FROM requirement WHERE work_item_id = ? AND skill_id IS NULL AND (end_date IS NULL OR end_date >= ?) ORDER BY start_date").all(workItemId, session.today);
  return rows.map((row) => ({ from: row.startDate, to: row.endDate, amount: bothUnits(row.mfte, session.settings) }));
}

/** The months ahead where this leaves someone with too much, or the work with too few people. Same figures as get_resources. */
function monthsAhead({ snapshot, today, settings }: Session, { what, personId, workItemId }: Request) {
  const { months, people, work } = allocationTimeline(snapshot, today, settings);
  const named = (isWanted: (index: number) => boolean | undefined) => months.filter((_, index) => isWanted(index)).map((month) => formatMonth(month.month));
  const load = people.find((row) => row.id === personId)?.months;
  const staffing = work.find((row) => row.id === workItemId)?.months;
  return {
    ...(what === "allocation" ? { personIsOverCapacityIn: named((index) => load?.[index]?.isOverCapacity) } : {}),
    workIsUnderResourcedIn: named((index) => staffing?.[index]?.isUnderResourced),
    monthsChecked: `${formatMonth(months[0]?.month as string)} to ${formatMonth(months.at(-1)?.month as string)}`,
  };
}

/** The month as the planned and actual page shows it, which offers only recent months, and work and people it lists. */
function actualMonth(change: Change, { settings, today }: Session, { personId, workItemId, month }: Request) {
  const report = resourceConsumption(getConsumptionFacts(change.db), today, settings.planningHorizonMonths);
  const index = report.months.findIndex((row) => row.month === `${month}-01`);
  if (index < 0) {
    const first = report.months[0]?.month.slice(0, 7);
    throw new ChangeRefused(first === undefined ? "There is no month to record yet, so nothing was saved." : `QueenPin takes what was really spent for months from ${first} to ${report.months.at(-1)?.month.slice(0, 7)}, so nothing was saved. For time ahead, change the allocation.`);
  }
  const item = report.work.find((row) => row.id === workItemId);
  if (item === undefined) throw new ChangeRefused("Nobody has been planned on this work in those months, so QueenPin has no place to record time on it. Nothing was saved. Plan the time first, with an allocation.");
  const person = item.people.find((row) => row.personId === personId);
  const found = person?.months[index];
  return { isListed: person !== undefined, planned: bothUnits(Math.round(found?.plannedMfte ?? 0), settings), recorded: found?.isCorrected ? { amount: bothUnits(found.actualMfte, settings), note: found.note } : null };
}

async function setActual(change: Change, session: Session, request: Request, value: number) {
  const { personId = "", workItemId, month = "", note = "" } = request;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ToolInputError("Give the month as YYYY-MM, such as 2026-11. Nothing was saved.");
  const before = actualMonth(change, session, request);
  if (!before.isListed) checkPerson(change.db, personId, "unplanned time can't be added for them");
  await change.run(recordActualAction, toForm({ personId, workItemId, month: `${month}-01`, value, note }));
  const after = actualMonth(change, session, request);
  return { month, planned: after.planned, reallySpent: { before: before.recorded ?? "As planned", after: after.recorded } };
}

async function setPlan(change: Change, session: Session, request: Request, value: number) {
  const { what, personId = "", workItemId } = request;
  const period = periodOf(request, session.today);
  const work = findRecord(change, ["objective", "project"], workItemId);
  refuseArchived(work);
  // A project's own page sets what it needs from today whatever its status. Everything else is offered on current work only.
  if (!isUnderWay(session.snapshot, workItemId) && !(what === "requirement" && period === null && work.kind === "project")) {
    throw new ChangeRefused(`"${work.name}" is stopped or finished, so no time is planned on it and nothing was saved. If it's going again, change its status first.`);
  }
  if (what === "allocation") checkPerson(change.db, personId, "their time can't be planned");
  const before = plannedAhead(change, session, request);
  if (what === "allocation") await change.run(period === null ? setAllocationAction : setAllocationPeriodAction, toForm({ personId, workItemId, value, ...period }));
  else if (period === null) await change.run(setRequirementAction, toForm({ id: workItemId, value }));
  else await change.run(setRequirementPeriodAction, toForm({ workItemId, value, ...period }));
  return { plannedFromToday: { before, after: plannedAhead(change, session, request) }, ...monthsAhead(openSession(session.config), request) };
}

export const setCapacity = changeTool({
  name: "set_capacity",
  title: "Set time planned, needed or spent",
  description:
    "Sets a person's planned time on an objective or project, the time an item needs in all, or what someone really spent in a month that didn't go as planned. The amount is the new level, not a difference. Without dates, a plan changes from today and keeps its current end and any later bookings. With dates, the amount replaces whatever was planned between them, and what comes after carries on. Past plans can't be changed. To move time between items, make two calls. To try it out first, use a scenario.",
  input,
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  run: async (context, request) => {
    checkFields(FIELDS, request.what, { ...request, openEnded: request.openEnded || undefined }, ALWAYS);
    const { what, personId, workItemId, revision, amount, unit } = request;
    const [kinds, id]: [Parameters<typeof recordToChange>[1], string] = what === "requirement" ? [["objective", "project"], workItemId] : [["person"], personId ?? ""];
    const done = await saveNow(context, async (change) => {
      const session = openSession(context.config);
      const owner = recordToChange(change, kinds, id, revision);
      const work = findRecord(change, ["objective", "project"], workItemId);
      const mfte = toMfte(amount, unit, session.settings);
      const value = capacityField(mfte, session.settings);
      const facts = await (what === "actual" ? setActual : setPlan)(change, session, request, value);
      const next = revisionOf(change.sqlite, owner.kind, id);
      if (next === revision) throw new ChangeRefused("This is already on record, so nothing was saved.");
      return { what, ...(what === "requirement" ? {} : { person: { id, name: owner.name } }), workItem: { type: work.kind, id: workItemId, name: work.name }, amount: bothUnits(mfte, session.settings), ...facts, revision: next };
    });
    return {
      saved: true,
      ...done.result,
      ...savedView(done),
      toReverse: what === "actual" ? "Record the month again with the right amount. Both stay on record, and the latest counts." : 'Set the amounts under "before" again, period by period. Both changes stay in the history.',
    };
  },
});
