import { z } from "zod";
import { createRiskAction, updateRiskAction } from "@/app/risks-decisions/actions";
import { getRiskRegister } from "@/server/queries/register";
import { checkOwner, edit, findRecord, merged, recordToChange, refuseArchived, stateOf, toForm } from "../records.mts";
import { revisionOf } from "../revision.mts";
import { changeTool, optionalDate, refuseBoth, REVISION, savedEdit, saveNow, type ChangeContext } from "./change-tool.mts";
import { ALLOW_DUPLICATE, createOnce, notGiven } from "./creating.mts";
import { ToolInputError } from "./shared.mts";

const rating = (what: string) => z.int().min(1).max(5).optional().describe(`${what}, from 1 (lowest) to 5 (highest)`);

const input = z.strictObject({
  id: z.string().optional().describe("The risk to change. Leave it out to add a new one"),
  revision: REVISION.optional(),
  workItemId: z.string().optional().describe("For a new one: the objective or project it affects"),
  description: z.string().optional().describe("What could go wrong"),
  probability: rating("How likely it is"),
  impact: rating("How bad it would be"),
  ownerId: z.string().min(1).optional().describe("A person's id, from find_items"),
  mitigation: z.string().optional().describe("What is being done about it"),
  reviewDate: optionalDate("When to look at it again"),
  status: z.enum(["open", "mitigating", "accepted"]).optional().describe("For a risk that exists. To close one, use preview_record. Setting a status reopens a closed one"),
  clear: z.array(z.enum(["ownerId", "reviewDate"])).default([]).describe("Fields to leave empty"),
  allowDuplicate: ALLOW_DUPLICATE,
});
type Request = z.output<typeof input>;

/** What the app's form starts with. */
export const NEW_RISK = { probability: 3, impact: 3, ownerId: null, mitigation: "", reviewDate: null } as const;

function create(context: ChangeContext, { workItemId, description, ...request }: Request) {
  if (workItemId === undefined || description === undefined) throw new ToolInputError("A new risk needs workItemId and description. To change one that exists, send its id and revision.");
  if (request.revision !== undefined || request.status !== undefined || request.clear.length > 0) throw new ToolInputError("revision, status and clear are only for a risk that exists, so nothing was saved. A new risk starts open.");
  const { probability, impact, ownerId, mitigation, reviewDate } = request;
  const values = { workItemId, description, ...merged<object>(NEW_RISK, { probability, impact, ownerId, mitigation, reviewDate } as object) };
  return createOnce(context, {
    entityType: "risk",
    noun: "a risk on this work",
    request: values,
    allowDuplicate: request.allowDuplicate,
    others: ({ sqlite }) => sqlite.prepare<unknown[], { id: string; name: string }>("SELECT id, description AS name FROM risk WHERE work_item_id = ? AND archived_at IS NULL").all(workItemId),
    name: description,
    create: async (change) => {
      refuseArchived(findRecord(change, ["objective", "project"], workItemId));
      if (ownerId !== undefined) checkOwner(change.db, ownerId);
      await change.run(createRiskAction, toForm(values));
    },
    view: ({ db, sqlite }, id) => ({ id, type: "risk", ...stateOf({ db }, "risk", id).view, revision: revisionOf(sqlite, "risk", id) }),
    leftOut: notGiven(request, Object.keys(NEW_RISK)),
  });
}

async function change(context: ChangeContext, id: string, { revision, workItemId, clear, allowDuplicate, id: _id, ...given }: Request) {
  if (revision === undefined) throw new ToolInputError("To change a risk, send its revision too. It comes from get_register.");
  if (workItemId !== undefined || allowDuplicate) throw new ToolInputError("workItemId and allowDuplicate are only for a new risk, so nothing was saved. QueenPin has no way to move a risk to other work.");
  refuseBoth(clear, given);
  const done = await saveNow(context, async (open) => {
    const before = recordToChange(open, ["risk"], id, revision);
    refuseArchived(before);
    const now = getRiskRegister(open.db).find((row) => row.id === id);
    if (now === undefined) throw new Error(`No risk has the id ${id}`);
    const { description, probability, impact, ownerId, mitigation, reviewDate, status } = now;
    const wanted = merged({ description, probability, impact, ownerId, mitigation, reviewDate, status }, given, clear);
    if (wanted.ownerId !== null && wanted.ownerId !== ownerId) checkOwner(open.db, wanted.ownerId);
    return edit(open, before, async () => void (await open.run(updateRiskAction, toForm({ id, ...wanted }))));
  });
  return savedEdit(id, done);
}

export const saveRisk = changeTool({
  name: "save_risk",
  title: "Add or change a risk",
  description: "Adds a risk to an objective or project, or changes one: its wording, probability, impact, owner, mitigation, review date or status. Send only what changes. The score is probability times impact. Closing a risk takes a reason and is done with preview_record.",
  input,
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  run: (context, request) => (request.id === undefined ? create(context, request) : change(context, request.id, request)),
});
