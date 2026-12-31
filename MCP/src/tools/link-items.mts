import { z } from "zod";
import { linkProjectAction, unlinkProjectAction } from "@/app/objectives/actions";
import { addDependencyAction, removeDependencyAction } from "@/app/timeline/actions";
import { isCurrentWork, type WorkItemFacts } from "@/domain/portfolio";
import { DEPENDENCY_TYPES } from "@/domain/vocabulary";
import { listDependencyTargets } from "@/server/queries/details";
import { ChangeRefused, type Change } from "../changes.mts";
import { findRecord, refuseArchived, toForm, type RecordState } from "../records.mts";
import { changeTool, checkFields, savedView, saveNow, type FieldsByAction } from "./change-tool.mts";
import { ToolInputError } from "./shared.mts";

const input = z.strictObject({
  action: z.enum(["link_project", "unlink_project", "add_dependency", "remove_dependency"]),
  projectId: z.string().optional().describe("link_project, unlink_project"),
  objectiveId: z.string().optional().describe("link_project, unlink_project"),
  waitingId: z.string().optional().describe("add_dependency: what has to wait. An objective, project or milestone"),
  waitsForId: z.string().optional().describe("add_dependency: what it waits for"),
  until: z.enum(DEPENDENCY_TYPES).optional().describe("add_dependency: whether the other must finish or only start first. Default: requires_completion"),
  note: z.string().optional().describe("add_dependency"),
  dependencyId: z.string().optional().describe("remove_dependency: from analyse_dependencies, or from get_work_item or get_milestone_or_gate"),
});
type Request = z.output<typeof input>;

const FIELDS: FieldsByAction<Request["action"], keyof Request> = {
  link_project: { needs: ["projectId", "objectiveId"], allows: [] },
  unlink_project: { needs: ["projectId", "objectiveId"], allows: [] },
  add_dependency: { needs: ["waitingId", "waitsForId"], allows: ["until", "note"] },
  remove_dependency: { needs: ["dependencyId"], allows: [] },
};

async function linkProject(change: Change, { action, projectId = "", objectiveId = "" }: Request) {
  const project = findRecord(change, ["project"], projectId);
  const objective = findRecord(change, ["objective"], objectiveId);
  const isLinking = action === "link_project";
  const isLinked = change.sqlite.prepare("SELECT 1 FROM project_objective WHERE project_id = ? AND objective_id = ?").get(projectId, objectiveId) !== undefined;
  if (isLinked === isLinking) throw new ChangeRefused(`"${project.name}" ${isLinking ? "is already" : "isn't"} linked to "${objective.name}", so nothing was saved.`);
  // To link, the app offers only live items. It offers to unlink on the page of either one while that one is live.
  if (isLinking || project.isArchived) refuseArchived(objective);
  if (isLinking) refuseArchived(project);
  await change.run(isLinking ? linkProjectAction : unlinkProjectAction, toForm({ projectId, objectiveId }));
  return { project: { id: project.id, name: project.name }, objective: { id: objective.id, name: objective.name }, isLinked: { before: isLinked, after: isLinking } };
}

/**
 * Where the app lets someone work on a dependency: the page of a project or milestone it touches, or the timeline's
 * matrix, which holds only current work. An objective's own page has no place for them.
 */
function isWithinReach({ sqlite }: Change, ends: readonly RecordState[]): boolean {
  const isOnMatrix = ({ id, kind, isArchived }: RecordState) => {
    const status = sqlite.prepare<unknown[], WorkItemFacts["status"]>("SELECT status FROM work_item WHERE id = ?").pluck().get(id);
    return kind !== "milestone" && !isArchived && status !== undefined && isCurrentWork({ status });
  };
  return ends.some((end) => end.kind !== "objective" && !end.isArchived) || ends.every(isOnMatrix);
}

async function addDependency(change: Change, { waitingId = "", waitsForId = "", until = "requires_completion", note = "" }: Request) {
  const [waiting, waitsFor] = [waitingId, waitsForId].map((id) => findRecord(change, ["objective", "project", "milestone"], id));
  if (waiting === undefined || waitsFor === undefined) throw new Error("A dependency has two ends");
  const value = ({ kind, id }: typeof waiting) => `${kind === "milestone" ? "milestone" : "workItem"}:${id}`;
  for (const end of [waiting, waitsFor]) refuseArchived(end);
  // The app's own list of what can be chosen. The item whose page is open needn't be on it, but the other one must.
  const offered = new Set(listDependencyTargets(change.db).map((target) => target.value));
  if (![waiting, waitsFor].some((end) => offered.has(value(end)))) throw new ChangeRefused("Both of these belong to archived work, so nothing was saved. Bring the work back first, with archive_item.");
  if (!isWithinReach(change, [waiting, waitsFor])) throw new ChangeRefused("QueenPin links two objectives only while both are under way, and one of these has ended, so nothing was saved.");
  const isWaitingOnOffer = offered.has(value(waitsFor));
  await change.run(addDependencyAction, toForm({ self: value(isWaitingOnOffer ? waiting : waitsFor), direction: isWaitingOnOffer ? "waits_on" : "holds_up", other: value(isWaitingOnOffer ? waitsFor : waiting), type: until, note }));
  const id = change.sqlite.prepare<[], string>("SELECT id FROM dependency ORDER BY rowid DESC LIMIT 1").pluck().get();
  return { dependencyId: id, waiting: { type: waiting.kind, id: waiting.id, name: waiting.name }, waitsFor: { type: waitsFor.kind, id: waitsFor.id, name: waitsFor.name } };
}

async function removeDependency(change: Change, { dependencyId = "" }: Request) {
  type Row = { archived_at: string | null; ends: string };
  const row = change.sqlite
    .prepare<unknown[], Row>("SELECT archived_at, json_array(coalesce(blocked_work_item_id, blocked_milestone_id), coalesce(blocker_work_item_id, blocker_milestone_id)) AS ends FROM dependency WHERE id = ?")
    .get(dependencyId);
  if (row === undefined) throw new ToolInputError("There is no dependency with that id, so nothing was saved. Look it up with analyse_dependencies.");
  if (row.archived_at !== null) throw new ChangeRefused("That dependency was already removed, so nothing was saved.");
  const ends = (JSON.parse(row.ends) as string[]).map((id) => findRecord(change, ["objective", "project", "milestone"], id));
  if (!isWithinReach(change, ends)) throw new ChangeRefused("QueenPin offers no way to remove a dependency between these while one of them has ended or both are archived, so nothing was saved. Set the work going again first, or bring it back.");
  await change.run(removeDependencyAction, toForm({ id: dependencyId }));
  return { dependencyId, isRemoved: true };
}

const REVERSE: Record<Request["action"], string> = {
  link_project: "Use unlink_project.",
  unlink_project: "Use link_project.",
  add_dependency: "Use remove_dependency with the dependencyId above.",
  remove_dependency: "Add it again with add_dependency.",
};

export const linkItems = changeTool({
  name: "link_items",
  title: "Link or unlink items",
  description:
    "Links records to each other. link_project and unlink_project: which objectives a project serves. add_dependency and remove_dependency: which objective, project or milestone waits for which. A dependency only warns when late work could push what waits for it. It never moves a date.",
  input,
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  run: async (context, request) => {
    checkFields(FIELDS, request.action, request);
    const done = await saveNow<Record<string, unknown>>(context, (change) =>
      request.action === "add_dependency" ? addDependency(change, request) : request.action === "remove_dependency" ? removeDependency(change, request) : linkProject(change, request),
    );
    return { saved: true, ...done.result, ...savedView(done), toReverse: REVERSE[request.action] };
  },
});
