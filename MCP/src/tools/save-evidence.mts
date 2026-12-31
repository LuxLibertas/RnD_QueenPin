import { z } from "zod";
import { addEvidenceAction } from "@/app/gates/actions";
import { updateEvidenceAction } from "@/app/risks-decisions/actions";
import { localCalendarDate } from "@/domain/calendar-date";
import { EVIDENCE_KINDS } from "@/domain/vocabulary";
import { listEvidence } from "@/server/queries/evidence";
import { ChangeRefused, type Change } from "../changes.mts";
import { edit, findRecord, merged, recordToChange, refuseArchived, stateOf, toForm } from "../records.mts";
import { kindOf, revisionOf } from "../revision.mts";
import { changeTool, optionalDate, refuseBoth, REVISION, savedEdit, saveNow, type ChangeContext } from "./change-tool.mts";
import { ALLOW_DUPLICATE, createOnce, notGiven } from "./creating.mts";
import { ToolInputError } from "./shared.mts";

const input = z.strictObject({
  id: z.string().optional().describe("The evidence to correct. Leave it out to add new evidence"),
  revision: REVISION.optional(),
  supportsId: z.string().optional().describe("For new evidence: the objective, project, milestone or approach it supports"),
  title: z.string().optional(),
  kind: z.enum(EVIDENCE_KINDS).optional().describe("link: a web address. file: a file location. summary: the finding in words"),
  location: z.string().min(1).optional().describe("The web address or file location"),
  summary: z.string().optional().describe("What this shows, in a sentence or two"),
  recordedOn: optionalDate("When it was found. Default for new evidence: today"),
  clear: z.array(z.enum(["location"])).default([]).describe("Fields to leave empty"),
  allowDuplicate: ALLOW_DUPLICATE,
});
type Request = z.output<typeof input>;

interface Target {
  targetKind: "workItemId" | "milestoneId" | "hypothesisId" | "gateId";
  targetId: string;
}

/** What the evidence can support. The app offers this on live items only, and on an approach while its objective is live. */
export function evidenceTarget(change: Change, id: string): Target {
  const { sqlite } = change;
  const kind = kindOf(sqlite, id);
  if (kind === "objective" || kind === "project" || kind === "milestone" || kind === "gate") {
    refuseArchived(findRecord(change, [kind], id));
    return { targetKind: kind === "milestone" ? "milestoneId" : kind === "gate" ? "gateId" : "workItemId", targetId: id };
  }
  const approach = sqlite.prepare<unknown[], { objectiveId: string; isArchived: number }>("SELECT objective_id AS objectiveId, archived_at IS NOT NULL AS isArchived FROM hypothesis WHERE id = ?").get(id);
  if (approach !== undefined) {
    if (approach.isArchived === 1) throw new ChangeRefused("That approach is archived, so nothing was saved.");
    refuseArchived(findRecord(change, ["objective"], approach.objectiveId));
    return { targetKind: "hypothesisId", targetId: id };
  }
  findRecord(change, ["objective", "project", "milestone", "gate"], id);
  throw new Error(`No evidence target for ${id}`);
}

function create(context: ChangeContext, { supportsId, title, ...request }: Request) {
  if (supportsId === undefined || title === undefined) throw new ToolInputError("New evidence needs supportsId and title. To correct evidence that exists, send its id and revision.");
  if (request.revision !== undefined || request.clear.length > 0) throw new ToolInputError("revision and clear are only for evidence that exists, so nothing was saved.");
  const values = { title, kind: request.kind ?? "summary", uri: request.location ?? "", summary: request.summary ?? "", recordedOn: request.recordedOn ?? localCalendarDate(new Date()) };
  return createOnce(context, {
    entityType: "evidence",
    noun: "evidence on this item",
    request: { supportsId, ...values },
    allowDuplicate: request.allowDuplicate,
    others: ({ db }) => listEvidence(db).filter((row) => !row.isArchived && row.supports.some((support) => support.id === supportsId)).map((row) => ({ id: row.id, name: row.title })),
    name: title,
    create: async (change) => {
      const target = evidenceTarget(change, supportsId);
      if (target.targetKind === "gateId") throw new ChangeRefused("A gate's first evidence locks its acceptance criteria for good, so evidence is added to a gate with preview_gate_change. Nothing was saved.");
      return change.run(addEvidenceAction, toForm({ ...target, ...values }));
    },
    view: ({ db, sqlite }, id) => ({ id, type: "evidence", ...stateOf({ db }, "evidence", id).view, revision: revisionOf(sqlite, "evidence", id) }),
    leftOut: notGiven(request, ["kind", "location", "summary", "recordedOn"]),
  });
}

async function change(context: ChangeContext, id: string, { revision, supportsId, title, kind, location, summary, recordedOn, clear, allowDuplicate }: Request) {
  if (revision === undefined) throw new ToolInputError("To correct evidence, send its revision too. It comes from get_register.");
  if (supportsId !== undefined || allowDuplicate) throw new ToolInputError("supportsId and allowDuplicate are only for new evidence, so nothing was saved. preview_record links evidence to something else.");
  refuseBoth(clear, { location });
  const done = await saveNow(context, async (open) => {
    const before = recordToChange(open, ["evidence"], id, revision);
    refuseArchived(before);
    const now = listEvidence(open.db).find((row) => row.id === id);
    if (now === undefined) throw new Error(`No evidence has the id ${id}`);
    const wanted = merged({ title: now.title, kind: now.kind, uri: now.uri, summary: now.summary, recordedOn: now.recordedOn }, { title, kind, uri: location, summary, recordedOn }, clear.map(() => "uri"));
    return edit(open, before, async () => void (await open.run(updateEvidenceAction, toForm({ id, ...wanted }))));
  });
  return savedEdit(id, done);
}

export const saveEvidence = changeTool({
  name: "save_evidence",
  title: "Add or correct evidence",
  description: "Records a finding against an objective, project, milestone or approach, or corrects a record already there. For a gate, use preview_gate_change instead. Evidence keeps the objective version it was gathered against. A new finding belongs in a new record, so that the old one still says what was known then.",
  input,
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  run: (context, request) => (request.id === undefined ? create(context, request) : change(context, request.id, request)),
});
