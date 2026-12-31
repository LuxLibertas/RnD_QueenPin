import { z } from "zod";
import { addHypothesisAction, recordConfidenceAction, recordMeasurementAction, setHypothesisStatusAction } from "@/app/objectives/actions";
import { recordHealthAction } from "@/app/projects/actions";
import { localCalendarDate } from "@/domain/calendar-date";
import { objectiveProgress } from "@/domain/objective-progress";
import { CONFIDENCE_RATINGS, HEALTH_RATINGS, HYPOTHESIS_STATUSES } from "@/domain/vocabulary";
import { getObjectiveDetail, getProjectDetail } from "@/server/queries/details";
import { loadCurrentCriteria } from "@/server/queries/portfolio";
import { formatMeasure } from "@/ui/format";
import { HYPOTHESIS_LABELS } from "@/ui/labels";
import { ChangeRefused, type Change } from "../changes.mts";
import { readObjective } from "../objectives.mts";
import { recordToChange, refuseArchived, toForm } from "../records.mts";
import { revisionOf } from "../revision.mts";
import { changeTool, checkFields, optionalDate, REVISION, savedView, saveNow, type FieldsByAction } from "./change-tool.mts";
import { ToolInputError } from "./shared.mts";
import { ratingView } from "./views.mts";

const input = z.strictObject({
  action: z.enum(["set_rating", "record_value", "add_approach", "set_approach_status"]),
  id: z.string().describe("The objective or project"),
  revision: REVISION,
  rating: z.enum([...HEALTH_RATINGS, ...CONFIDENCE_RATINGS]).optional().describe(`set_rating. Project health: ${HEALTH_RATINGS.join(", ")}. Objective confidence: ${CONFIDENCE_RATINGS.join(", ")}`),
  note: z.string().optional().describe("set_rating: one line on why, as the user put it, always needed. record_value: optional"),
  criterionId: z.string().optional().describe('record_value: the success criterion, from get_work_item, section "progress"'),
  value: z.number().optional().describe("record_value: the measured value, in the criterion's own unit"),
  on: optionalDate("set_rating, record_value: the day it applies to. Default: today"),
  statement: z.string().optional().describe("add_approach: the line of attack, in a sentence"),
  projectIds: z.array(z.string()).optional().describe("add_approach: projects already linked to this objective that test it"),
  approachId: z.string().optional().describe('set_approach_status: from get_work_item, section "approaches"'),
  status: z.enum(HYPOTHESIS_STATUSES).optional().describe("set_approach_status"),
  reason: z.string().optional().describe("set_approach_status: why, always needed. If the user gave no reason, ask"),
});
type Request = z.output<typeof input>;
type Action = Request["action"];

const FIELDS: FieldsByAction<Action, keyof Request> = {
  set_rating: { needs: ["rating", "note"], allows: ["on"] },
  record_value: { needs: ["criterionId", "value"], allows: ["on", "note"] },
  add_approach: { needs: ["statement"], allows: ["projectIds"] },
  set_approach_status: { needs: ["approachId", "status", "reason"], allows: [] },
};

type Recorded = Record<string, unknown>;

async function setRating({ db, run }: Change, kind: "objective" | "project", { id, rating, note, on }: Request, today: string): Promise<Recorded> {
  const allowed: readonly string[] = kind === "project" ? HEALTH_RATINGS : CONFIDENCE_RATINGS;
  if (rating === undefined || !allowed.includes(rating)) throw new ToolInputError(`${kind === "project" ? "A project's health" : "An objective's confidence"} is one of ${allowed.join(", ")}, so nothing was saved.`);
  const latest = () => (kind === "project" ? getProjectDetail(db, id) : getObjectiveDetail(db, id))?.signals[0] ?? null;
  const before = latest();
  const signalOn = on ?? today;
  if (before?.rating === rating && before.note === note?.trim() && before.signalOn === signalOn) throw new ChangeRefused("This is already the latest rating, with the same note and date, so nothing was saved.");
  await run(kind === "project" ? recordHealthAction : recordConfidenceAction, toForm({ id, rating, note, signalOn }));
  const after = latest();
  return {
    [kind === "project" ? "health" : "confidence"]: { before: ratingView(kind, before), after: ratingView(kind, after) },
    ...(after?.signalOn === signalOn && after.rating === rating ? {} : { note: "An existing rating has a later date, so that one still counts as the latest. Yours is on record." }),
  };
}

async function recordValue({ db, run }: Change, { id, criterionId, value = 0, on, note = "" }: Request, today: string): Promise<Recorded> {
  const find = () => objectiveProgress(loadCurrentCriteria(db)[id] ?? []).criteria.find((row) => row.id === criterionId);
  const criterion = find();
  if (criterion === undefined) throw new ChangeRefused(`This objective has no current success criterion with id ${criterionId}, so nothing was saved. Read them with get_work_item, section "progress".`);
  const measuredOn = on ?? today;
  if (criterion.history.some((row) => row.value === value && row.measuredOn === measuredOn)) throw new ChangeRefused(`${criterion.metric} already has the value ${formatMeasure(value, criterion.unit)} on ${measuredOn}, so nothing was saved.`);
  await run(recordMeasurementAction, toForm({ id, criterionId, value, measuredOn, note }));
  const show = (row: typeof criterion | undefined) => (row === undefined || row.currentValue === null ? null : { value: formatMeasure(row.currentValue, row.unit), on: row.measuredOn });
  return { criterion: { id: criterion.id, metric: criterion.metric }, latestValue: { before: show(criterion), after: show(find()) } };
}

async function addApproach({ db, run }: Change, { id, statement = "", projectIds = [] }: Request): Promise<Recorded> {
  const { hypotheses, projects } = readObjective(db, id);
  const same = hypotheses.find((row) => row.statement.trim().toLowerCase() === statement.trim().toLowerCase());
  if (same !== undefined) throw new ChangeRefused(`This objective already has that approach (id ${same.id}), so nothing was saved.`);
  const stranger = projectIds.find((projectId) => !projects.some((project) => project.id === projectId));
  if (stranger !== undefined) throw new ChangeRefused(`The project with id ${stranger} isn't linked to this objective, so nothing was saved. Link it first with link_items.`);
  await run(addHypothesisAction, toForm({ id, statement, projectIds: [...new Set(projectIds)] }));
  const added = readObjective(db, id).hypotheses.find((row) => !hypotheses.some((known) => known.id === row.id));
  if (added === undefined) throw new Error("The app added no approach");
  return { approach: { id: added.id, statement: added.statement, status: HYPOTHESIS_LABELS[added.status], testedByProjects: added.projects } };
}

async function setApproachStatus({ db, run }: Change, { id, approachId = "", status, reason }: Request): Promise<Recorded> {
  const find = () => readObjective(db, id).hypotheses.find((row) => row.id === approachId);
  const before = find();
  if (before === undefined || status === undefined) throw new ChangeRefused(`This objective has no approach with id ${approachId}, so nothing was saved. Read them with get_work_item, section "approaches".`);
  if (before.status === status && before.statusReason === reason?.trim()) throw new ChangeRefused("The approach already has this status, for this reason, so nothing was saved.");
  await run(setHypothesisStatusAction, toForm({ hypothesisId: approachId, status, reason }));
  const after = find();
  const show = (row: typeof before | undefined) => (row === undefined ? null : { status: HYPOTHESIS_LABELS[row.status], reason: row.statusReason });
  return { approach: { id: approachId, statement: before.statement }, status: { before: show(before), after: show(after) } };
}

export const recordProgress = changeTool({
  name: "record_progress",
  title: "Record how work is going",
  description:
    "Records how an objective or project is going. set_rating: a project's health or an objective's confidence. record_value: a measured value for one of an objective's success criteria. add_approach: a new line of attack on an objective. set_approach_status: whether an approach is open, supported, refuted or abandoned, and why. These are people's judgements and measurements: record only what the user told you. Each is added to the record, and earlier ones stay.",
  input,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  run: async (context, request) => {
    const { action, id, revision } = request;
    checkFields(FIELDS, action, request, ["id", "revision"]);
    const today = localCalendarDate(new Date());
    const done = await saveNow(context, async (change) => {
      const item = recordToChange(change, ["objective", "project"], id, revision);
      refuseArchived(item);
      if (item.kind === "project" && action !== "set_rating") throw new ChangeRefused(`"${item.name}" is a project, and only objectives have success criteria and approaches. Nothing was saved.`);
      const recorded = await {
        set_rating: () => setRating(change, item.kind === "project" ? "project" : "objective", request, today),
        record_value: () => recordValue(change, request, today),
        add_approach: () => addApproach(change, request),
        set_approach_status: () => setApproachStatus(change, request),
      }[action]();
      return { id, type: item.kind, name: item.name, ...recorded, revision: revisionOf(change.sqlite, item.kind, id) };
    });
    return { saved: true, ...done.result, ...savedView(done), toReverse: action === "add_approach" ? "Set its status to abandoned. QueenPin has no way to remove an approach." : "Record it again with the right one. Both stay on record, and the latest counts." };
  },
});
