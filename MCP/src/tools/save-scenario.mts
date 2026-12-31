import { z } from "zod";
import { addScenarioMoveAction, createScenarioAction, removeScenarioRowAction, setScenarioPeriodAction } from "@/app/people/scenarios/actions";
import { listPeopleOptions } from "@/server/queries/details";
import { getScenario, listScenarios } from "@/server/queries/scenarios";
import { ChangeRefused, type Change } from "../changes.mts";
import { capacityField, checkPerson, edit, findRecord, isUnderWay, recordToChange, refuseArchived, stateOf, toForm, toMfte, type RecordState } from "../records.mts";
import { revisionOf } from "../revision.mts";
import { CAPACITY_UNIT, changeTool, checkFields, optionalDate, REVISION, savedEdit, saveNow, type ChangeContext, type FieldsByAction } from "./change-tool.mts";
import { ALLOW_DUPLICATE, createOnce, notGiven } from "./creating.mts";
import { openSession, ToolInputError } from "./shared.mts";

const input = z.strictObject({
  action: z.enum(["create", "move", "set_amount", "remove_line"]),
  id: z.string().optional().describe("The scenario. Not for create"),
  revision: REVISION.optional(),
  name: z.string().optional().describe("create: what it tries"),
  description: z.string().optional().describe("create: why"),
  personId: z.string().optional().describe("move, set_amount"),
  fromWorkItemId: z.string().optional().describe("move: the work that loses the time"),
  toWorkItemId: z.string().optional().describe("move: the work that gains it"),
  workItemId: z.string().optional().describe("set_amount"),
  amount: z.number().min(0).optional().describe("move: how much moves. set_amount: the new level, where 0 takes them off the work"),
  unit: CAPACITY_UNIT.optional(),
  from: optionalDate("move, set_amount: the first day. Default: today"),
  to: optionalDate("move, set_amount: the last day"),
  openEnded: z.boolean().default(false).describe("move, set_amount: true, instead of to, if it has no end"),
  lineId: z.string().optional().describe("remove_line: from get_scenario"),
  allowDuplicate: ALLOW_DUPLICATE,
});
type Request = z.output<typeof input>;

const PERIOD = ["from", "to", "openEnded"] as const;
const FIELDS: FieldsByAction<Request["action"], keyof Request> = {
  create: { needs: ["name"], allows: ["description", "allowDuplicate"] },
  move: { needs: ["id", "revision", "personId", "fromWorkItemId", "toWorkItemId", "amount", "unit"], allows: [...PERIOD] },
  set_amount: { needs: ["id", "revision", "personId", "workItemId", "amount", "unit"], allows: [...PERIOD] },
  remove_line: { needs: ["id", "revision", "lineId"], allows: [] },
};

/** A settled scenario is a record of what was proposed. */
export function openScenario(change: Change, id: string, revision: string): RecordState {
  const found = recordToChange(change, ["scenario"], id, revision);
  if (getScenario(change.db, id)?.status !== "open") throw new ChangeRefused(`"${found.name}" is already ${String(found.view.status).toLowerCase()}, and a settled scenario can't be changed. Nothing was saved.`);
  return found;
}

function create(context: ChangeContext, { name = "", description, allowDuplicate }: Request) {
  const values = { name, description: description ?? "" };
  return createOnce(context, {
    entityType: "scenario",
    noun: "an open scenario",
    request: values,
    allowDuplicate,
    others: ({ db }) => listScenarios(db).filter((row) => row.status === "open"),
    name,
    create: async (change) => {
      if (listPeopleOptions(change.db).length === 0) throw new ChangeRefused("There are no people yet, so there is no plan to try changes on. Nothing was saved.");
      await change.run(createScenarioAction, toForm(values));
    },
    view: (change, id) => ({ id, type: "scenario", ...stateOf(change, "scenario", id).view, revision: revisionOf(change.sqlite, "scenario", id) }),
    leftOut: notGiven({ description }, ["description"]),
    toReverse: "Discard it with preview_plan_or_settings. It stays on record.",
  });
}

/** The app offers only people who are current and work that's under way. */
function checkPlannable(change: Change, context: ChangeContext, personId: string, workItemIds: readonly string[]): void {
  checkPerson(change.db, personId, "their time can't be planned");
  const { snapshot } = openSession(context.config);
  for (const id of workItemIds) {
    const work = findRecord(change, ["objective", "project"], id);
    refuseArchived(work);
    if (!isUnderWay(snapshot, id)) throw new ChangeRefused(`"${work.name}" is stopped or finished, so no time is planned on it and nothing was saved.`);
  }
}

async function change(context: ChangeContext, request: Request) {
  const { action, id = "", revision = "", personId = "", fromWorkItemId = "", toWorkItemId = "", workItemId = "", amount = 0, unit = "fte_percent", from, to, openEnded, lineId = "" } = request;
  if (action !== "remove_line" && (to === undefined) !== openEnded) throw new ToolInputError(openEnded ? "to and openEnded can't both be given, so nothing was saved." : "This needs its last day too, or openEnded true if it has none. Nothing was saved. If the user gave no end, ask.");
  const done = await saveNow(context, async (open) => {
    const before = openScenario(open, id, revision);
    const { settings, today } = openSession(context.config);
    const period = { startDate: from ?? today, endDate: to ?? null };
    return edit(open, before, async () => {
      if (action === "remove_line") {
        if (!getScenario(open.db, id)?.lines.some((line) => line.id === lineId)) throw new ChangeRefused("This scenario has no line with that id, so nothing was saved. Read it again with get_scenario.");
        await open.run(removeScenarioRowAction, toForm({ scenarioId: id, rowId: lineId }));
        return;
      }
      const value = capacityField(toMfte(amount, unit, settings), settings);
      checkPlannable(open, context, personId, action === "move" ? [fromWorkItemId, toWorkItemId] : [workItemId]);
      if (action === "move") await open.run(addScenarioMoveAction, toForm({ scenarioId: id, personId, fromWorkItemId, toWorkItemId, ...period, value }));
      else await open.run(setScenarioPeriodAction, toForm({ scenarioId: id, personId, workItemId, ...period, value }));
    });
  });
  return { ...savedEdit(id, done), next: "The real plan hasn't changed. get_scenario shows what this would do to load, staffing and flags." };
}

export const saveScenario = changeTool({
  name: "save_scenario",
  title: "Try out a change of plan",
  description:
    'Builds a what-if scenario on top of the real plan, which stays as it is. create: starts one. move: takes some of a person\'s time from one item and gives it to another. set_amount: sets exactly how much time someone has on an item, replacing what the plan or the scenario says for those dates. remove_line: takes one change out again. Use this when the user asks "what if". Promoting or discarding it goes through preview_plan_or_settings.',
  input,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  run: (context, request) => {
    checkFields(FIELDS, request.action, { ...request, openEnded: request.openEnded || undefined, allowDuplicate: request.allowDuplicate || undefined });
    return request.action === "create" ? create(context, request) : change(context, request);
  },
});
