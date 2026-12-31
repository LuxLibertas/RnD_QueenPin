import { z } from "zod";
import { completeMilestoneAction, createMilestoneAction, moveMilestoneForecastAction, setMilestoneStatusAction, updateMilestoneAction } from "@/app/milestones/actions";
import { getMilestoneDetail } from "@/server/queries/details";
import { ChangeRefused } from "../changes.mts";
import { checkOwner, edit, findRecord, merged, recordToChange, refuseArchived, stateOf, toForm } from "../records.mts";
import { revisionOf } from "../revision.mts";
import { changeTool, optionalDate, refuseBoth, REVISION, savedEdit, saveNow, type ChangeContext } from "./change-tool.mts";
import { ALLOW_DUPLICATE, createOnce, notGiven } from "./creating.mts";
import { ToolInputError } from "./shared.mts";

const input = z.strictObject({
  id: z.string().optional().describe("The milestone to change. Leave it out to add a new one"),
  revision: REVISION.optional(),
  workItemId: z.string().optional().describe("For a new one: the objective or project it belongs to"),
  name: z.string().optional(),
  description: z.string().optional(),
  ownerId: z.string().min(1).optional().describe("A person's id, from find_items"),
  isCritical: z.boolean().optional(),
  forecastDate: optionalDate("When it's now expected"),
  status: z.enum(["not_started", "in_progress", "blocked"]).optional().describe('For finished, send completedOn. "Delayed" is worked out from the dates'),
  completedOn: optionalDate("The day it was finished, which completes it"),
  reason: z.string().optional().describe("Needed to move the forecast or change the status: why, as the user put it. If they gave no reason, ask"),
  clear: z.array(z.enum(["ownerId"])).default([]).describe("Fields to leave empty"),
  allowDuplicate: ALLOW_DUPLICATE,
});
type Request = z.output<typeof input>;

const NEW = ["ownerId", "isCritical", "forecastDate"] as const;

function create(context: ChangeContext, { workItemId, name, ...request }: Request) {
  if (workItemId === undefined || name === undefined) throw new ToolInputError("A new milestone needs workItemId and name. To change one that exists, send its id and revision.");
  const extra = (["revision", "status", "completedOn", "reason"] as const).find((field) => request[field] !== undefined);
  if (extra !== undefined || request.clear.length > 0) throw new ToolInputError(`${extra ?? "clear"} is only for a milestone that exists, so nothing was saved. Add the milestone first, then change it.`);
  const values = { workItemId, name, description: request.description ?? "", ownerId: request.ownerId ?? null, forecastDate: request.forecastDate ?? null, isCritical: request.isCritical ?? false };
  return createOnce(context, {
    entityType: "milestone",
    noun: "a milestone on this work",
    request: values,
    allowDuplicate: request.allowDuplicate,
    others: ({ sqlite }) => sqlite.prepare<unknown[], { id: string; name: string }>("SELECT id, name FROM milestone WHERE work_item_id = ? AND archived_at IS NULL").all(workItemId),
    name,
    create: async (change) => {
      refuseArchived(findRecord(change, ["objective", "project"], workItemId));
      if (values.ownerId !== null) checkOwner(change.db, values.ownerId);
      await change.run(createMilestoneAction, toForm(values));
    },
    view: ({ db, sqlite }, id) => ({ id, type: "milestone", ...stateOf({ db }, "milestone", id).view, revision: revisionOf(sqlite, "milestone", id) }),
    leftOut: notGiven(request, NEW),
  });
}

async function change(context: ChangeContext, id: string, { revision, workItemId, name, description, ownerId, isCritical, forecastDate, status, completedOn, reason, clear, allowDuplicate }: Request) {
  if (revision === undefined) throw new ToolInputError("To change a milestone, send its revision too. It comes from get_milestone_or_gate.");
  if (workItemId !== undefined || allowDuplicate) throw new ToolInputError("workItemId and allowDuplicate are only for a new milestone, so nothing was saved. QueenPin has no way to move a milestone to other work.");
  if (status !== undefined && completedOn !== undefined) throw new ToolInputError("completedOn completes the milestone, so it can't have another status as well. Nothing was saved.");
  refuseBoth(clear, { ownerId });
  const done = await saveNow(context, async (open) => {
    const before = recordToChange(open, ["milestone"], id, revision);
    refuseArchived(before);
    const now = getMilestoneDetail(open.db, id);
    if (now === null) throw new Error(`No milestone has the id ${id}`);
    const isFinished = status === undefined && now.status === "completed";
    const isMoving = forecastDate !== undefined && forecastDate !== now.forecastDate;
    if (isFinished && (isMoving || completedOn !== undefined)) throw new ChangeRefused(`"${now.name}" was completed on ${now.actualDate}, so its dates are on record. If it isn't finished after all, change its status first.`);
    const why = reason ?? "";
    return edit(open, before, async () => {
      if (status !== undefined && status !== now.status) await open.run(setMilestoneStatusAction, toForm({ id, status, why }));
      if (isMoving) await open.run(moveMilestoneForecastAction, toForm({ id, forecastDate, why }));
      const current = { name: now.name, description: now.description, ownerId: now.ownerId, isCritical: now.isCritical };
      const wanted = merged(current, { name, description, ownerId, isCritical }, clear);
      if (JSON.stringify(wanted) !== JSON.stringify(current)) {
        if (wanted.ownerId !== null && wanted.ownerId !== now.ownerId) checkOwner(open.db, wanted.ownerId);
        await open.run(updateMilestoneAction, toForm({ id, ...wanted }));
      }
      if (completedOn !== undefined) await open.run(completeMilestoneAction, toForm({ id, actualDate: completedOn }));
    });
  });
  // Completing changes the status too, but the app asks for no reason there.
  const usedReason = done.result.changed.some(({ field }) => field === "forecastDate" || (field === "status" && completedOn === undefined));
  return savedEdit(id, done, reason === undefined || usedReason ? {} : { note: "QueenPin keeps a reason only for a moved forecast or a changed status, so this one wasn't saved." });
}

export const saveMilestone = changeTool({
  name: "save_milestone",
  title: "Add or change a milestone",
  description:
    "Adds a milestone (a deliverable or event) to an objective or project, or changes one: its name, description, owner, critical mark, forecast date, status, or completion. Send only what changes. Slippage moves the forecast, with a reason, and the baseline stays as the committed plan. QueenPin never moves anything else in step: to see what a new date affects, use analyse_dependencies. Not for decision gates.",
  input,
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  run: (context, request) => (request.id === undefined ? create(context, request) : change(context, request.id, request)),
});
