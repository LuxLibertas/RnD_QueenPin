import { z } from "zod";
import { createGateAction, moveGateForecastAction, setGateMilestonesAction, updateGateAction } from "@/app/gates/actions";
import { localCalendarDate } from "@/domain/calendar-date";
import { gateState } from "@/domain/gate-status";
import { getGateDetail, type GateDetail } from "@/server/queries/details";
import { ChangeRefused, type Change } from "../changes.mts";
import { checkOwner, edit, findRecord, merged, recordToChange, refuseArchived, stateOf, toForm } from "../records.mts";
import { revisionOf } from "../revision.mts";
import { changeTool, oneToALine, optionalDate, refuseBoth, REVISION, savedEdit, saveNow, type ChangeContext } from "./change-tool.mts";
import { ALLOW_DUPLICATE, createOnce, notGiven } from "./creating.mts";
import { ToolInputError } from "./shared.mts";

const text = z.string().optional();
const input = z.strictObject({
  id: z.string().optional().describe("The gate to change. Leave it out to add a new one"),
  revision: REVISION.optional(),
  workItemId: z.string().optional().describe("For a new one: the objective or project it belongs to"),
  name: text,
  decisionOwnerId: z.string().min(1).optional().describe("Who is to decide: a person's id, from find_items"),
  scientificQuestion: text,
  originalHypothesis: text,
  evidenceRequired: text,
  keyUncertainties: text,
  ownerRecommendation: z.string().optional().describe("Only for a gate that exists"),
  acceptanceCriteria: z.array(z.string()).default([]).describe("Only for a new gate. Afterwards, use preview_gate_change"),
  approachIds: z.array(z.string()).default([]).describe("Only for a new gate on an objective: the approaches it tests"),
  forecastDate: optionalDate("When the decision is now expected. Only for a gate that exists and awaits a decision"),
  reason: z.string().optional().describe("Needed to move forecastDate: why, as the user put it. If they gave no reason, ask"),
  addMilestoneIds: z.array(z.string()).default([]).describe("Milestones of the same work that the decision depends on"),
  removeMilestoneIds: z.array(z.string()).default([]),
  clear: z.array(z.enum(["decisionOwnerId"])).default([]).describe("Fields to leave empty"),
  allowDuplicate: ALLOW_DUPLICATE,
});
type Request = z.output<typeof input>;

const NEW = ["decisionOwnerId", "scientificQuestion", "originalHypothesis", "evidenceRequired", "keyUncertainties", "acceptanceCriteria"] as const;

export function readGate({ db }: Pick<Change, "db">, id: string): GateDetail {
  const gate = getGateDetail(db, id, localCalendarDate(new Date()));
  if (gate === null) throw new Error(`No gate has the id ${id}`);
  return gate;
}

function create(context: ChangeContext, { workItemId, name, acceptanceCriteria, approachIds, ...request }: Request) {
  if (workItemId === undefined || name === undefined) throw new ToolInputError("A new gate needs workItemId and name. To change one that exists, send its id and revision.");
  const extra = (["revision", "ownerRecommendation", "forecastDate", "reason"] as const).find((field) => request[field] !== undefined);
  if (extra !== undefined || request.addMilestoneIds.length + request.removeMilestoneIds.length + request.clear.length > 0) {
    throw new ToolInputError(`${extra ?? "Linking milestones or clearing fields"} is only for a gate that exists, so nothing was saved. Add the gate first, then change it.`);
  }
  const { decisionOwnerId = null, scientificQuestion = "", originalHypothesis = "", evidenceRequired = "", keyUncertainties = "" } = request;
  const values = { workItemId, name, decisionOwnerId, baselineDate: null, scientificQuestion, originalHypothesis, criteria: oneToALine(acceptanceCriteria, "acceptance criterion"), evidenceRequired, keyUncertainties, hypothesisIds: approachIds };
  return createOnce(context, {
    entityType: "gate",
    noun: "a gate on this work",
    request: values,
    allowDuplicate: request.allowDuplicate,
    others: ({ sqlite }) => sqlite.prepare<unknown[], { id: string; name: string }>("SELECT id, name FROM gate WHERE work_item_id = ? AND archived_at IS NULL").all(workItemId),
    name,
    create: async (change) => {
      refuseArchived(findRecord(change, ["objective", "project"], workItemId));
      if (decisionOwnerId !== null) checkOwner(change.db, decisionOwnerId);
      const own = change.sqlite.prepare<unknown[], string>("SELECT id FROM hypothesis WHERE objective_id = ?").pluck().all(workItemId);
      const foreign = approachIds.find((id) => !own.includes(id));
      if (foreign !== undefined) throw new ChangeRefused(`${foreign} isn't an approach of this work, so nothing was saved. A gate can test only the approaches of the objective it belongs to.`);
      await change.run(createGateAction, toForm(values));
    },
    view: (change, id) => ({
      id,
      type: "gate",
      ...stateOf(change, "gate", id).view,
      acceptanceCriteria: readGate(change, id).criteria.map((row) => row.description),
      approachesTested: readGate(change, id).hypotheses.map((row) => row.statement),
      revision: revisionOf(change.sqlite, "gate", id),
      next: "It has no decision date yet. preview_baseline commits it to one.",
    }),
    leftOut: notGiven({ ...request, acceptanceCriteria: acceptanceCriteria.length === 0 ? undefined : acceptanceCriteria }, NEW),
  });
}

/** Which milestones it will depend on. One archived since it was linked keeps its link. */
function milestonesAfter({ name, milestones, siblingMilestones }: GateDetail, { addMilestoneIds, removeMilestoneIds }: Request): string[] {
  const linked = milestones.map((row) => row.id);
  const current = siblingMilestones.filter((row) => !row.isArchived);
  const foreign = addMilestoneIds.find((id) => !current.some((row) => row.id === id));
  if (foreign !== undefined) throw new ChangeRefused(`${foreign} isn't a current milestone of the same work as "${name}", so it can't be linked. Nothing was saved. It can be linked to: ${current.map((row) => `"${row.name}" (${row.id})`).join(", ") || "none yet"}.`);
  const missing = removeMilestoneIds.find((id) => !linked.includes(id));
  if (missing !== undefined) throw new ChangeRefused(`"${name}" isn't linked to a milestone with the id ${missing}, so nothing was saved.`);
  return [...new Set([...linked, ...addMilestoneIds])].filter((id) => !removeMilestoneIds.includes(id));
}

async function change(context: ChangeContext, id: string, request: Request) {
  const { revision, name, decisionOwnerId, scientificQuestion, originalHypothesis, evidenceRequired, keyUncertainties, ownerRecommendation, forecastDate, reason, clear } = request;
  if (revision === undefined) throw new ToolInputError("To change a gate, send its revision too. It comes from get_milestone_or_gate.");
  if (request.workItemId !== undefined || request.allowDuplicate || request.approachIds.length > 0) throw new ToolInputError("workItemId, approachIds and allowDuplicate are only for a new gate, so nothing was saved. QueenPin has no way to change what work a gate belongs to, or which approaches it tests.");
  if (request.acceptanceCriteria.length > 0) throw new ToolInputError("Acceptance criteria are added to an existing gate with preview_gate_change, because they stay on record. Nothing was saved.");
  refuseBoth(clear, { decisionOwnerId });
  const done = await saveNow(context, async (open) => {
    const before = recordToChange(open, ["gate"], id, revision);
    refuseArchived(before);
    const now = readGate(open, id);
    const isMoving = forecastDate !== undefined && forecastDate !== now.forecastDate;
    const state = gateState(now, localCalendarDate(new Date()));
    if (isMoving && !state.isAwaitingDecision) throw new ChangeRefused(`"${now.name}" was decided on ${state.latest?.decidedOn}, so its decision date can't be moved. Nothing was saved.`);
    const linked = now.milestones.map((row) => row.id);
    const wantedMilestones = milestonesAfter(now, request);
    return edit(open, before, async () => {
      if (isMoving) await open.run(moveGateForecastAction, toForm({ id, forecastDate, why: reason ?? "" }));
      const current = { name: now.name, decisionOwnerId: now.decisionOwnerId, scientificQuestion: now.scientificQuestion, originalHypothesis: now.originalHypothesis, evidenceRequired: now.evidenceRequired, keyUncertainties: now.keyUncertainties, ownerRecommendation: now.ownerRecommendation };
      const wanted = merged(current, { name, decisionOwnerId, scientificQuestion, originalHypothesis, evidenceRequired, keyUncertainties, ownerRecommendation }, clear);
      if (JSON.stringify(wanted) !== JSON.stringify(current)) {
        if (wanted.decisionOwnerId !== null && wanted.decisionOwnerId !== now.decisionOwnerId) checkOwner(open.db, wanted.decisionOwnerId);
        await open.run(updateGateAction, toForm({ id, ...wanted }));
      }
      if (JSON.stringify([...wantedMilestones].sort()) !== JSON.stringify([...linked].sort())) await open.run(setGateMilestonesAction, toForm({ id, milestoneIds: wantedMilestones }));
    });
  });
  const isReasonKept = done.result.changed.some(({ field }) => field === "forecastDate");
  return savedEdit(id, done, reason === undefined || isReasonKept ? {} : { note: "QueenPin keeps a reason only for a moved decision date, so this one wasn't saved." });
}

export const saveGate = changeTool({
  name: "save_gate",
  title: "Add or change a decision gate",
  description:
    "Adds a decision gate to an objective or project, or changes one: its name, decision owner, texts, expected date or linked milestones. Send only what changes. A new gate has no date until it's committed to one with preview_baseline. Decisions, acceptance criteria and evidence on a gate are permanent, so they go through preview_gate_change.",
  input,
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  run: (context, request) => (request.id === undefined ? create(context, request) : change(context, request.id, request)),
});
