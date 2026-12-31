import { z } from "zod";
import { createObjectiveAction } from "@/app/objectives/actions";
import { createProjectAction } from "@/app/projects/actions";
import { OBJECTIVE_STATUSES, PRIORITIES, PROJECT_STATUSES, STRATEGIC_IMPORTANCE, type ObjectiveStatus } from "@/domain/vocabulary";
import { ChangeRefused, type Change } from "../changes.mts";
import { formOf, readObjective, type ObjectiveFields } from "../objectives.mts";
import { checkOwner, findRecord, refuseArchived, stateOf, toForm } from "../records.mts";
import { revisionOf, type RecordKind } from "../revision.mts";
import { changeTool, optionalDate as date, type ChangeContext } from "./change-tool.mts";
import { ALLOW_DUPLICATE, createOnce, notGiven } from "./creating.mts";
import { ToolInputError } from "./shared.mts";

/** What the app's own forms start with. The tests check that they still do. */
export const NEW_OBJECTIVE = { ownerId: null, status: "active", priority: "medium", importance: "medium", isCritical: false, targetDate: null, reviewDate: null } as const satisfies Omit<ObjectiveFields, "name">;
export const NEW_PROJECT = { ownerId: null, status: "planned", priority: "medium", importance: "medium", isCritical: false } as const;

const input = z.strictObject({
  type: z.enum(["objective", "project"]).describe("An objective is an outcome sought. A project is defined work with deliverables"),
  name: z.string(),
  description: z.string().optional(),
  ownerId: z.string().min(1).optional().describe("A person's id, from find_items"),
  status: z.enum([...new Set([...OBJECTIVE_STATUSES, ...PROJECT_STATUSES])]).optional().describe(`Objective: ${OBJECTIVE_STATUSES.join(", ")}. Project: ${PROJECT_STATUSES.join(", ")}`),
  priority: z.enum(PRIORITIES).optional().describe("How urgent it is"),
  importance: z.enum(STRATEGIC_IMPORTANCE).optional().describe("How much it matters, which isn't the same as urgency"),
  isCritical: z.boolean().optional(),
  rationale: z.string().optional().describe("Objective: why it's worth pursuing"),
  targetOutcome: z.string().optional().describe("Objective"),
  successCriteria: z
    .array(
      z.strictObject({
        metric: z.string().describe("What is measured, such as Sensitivity"),
        unit: z.string().default("").describe("Such as % or days"),
        baseline: z.number().optional().describe("Where it stands at the start"),
        target: z.number().optional(),
      }),
    )
    .optional()
    .describe("Objective"),
  targetDate: date("Objective: when the outcome is wanted"),
  reviewDate: date("Objective: when to look at it again"),
  deliverables: z.string().optional().describe("Project"),
  objectiveIds: z.array(z.string()).optional().describe("Project: the objectives it serves"),
  allowDuplicate: ALLOW_DUPLICATE,
});
type Request = z.output<typeof input>;

const ONLY = { objective: ["rationale", "targetOutcome", "successCriteria", "targetDate", "reviewDate"], project: ["deliverables", "objectiveIds"] } as const;

/** A field for the other type would otherwise be lost without a word. */
export function refuseFieldsOf(kind: "objective" | "project", fields: readonly string[], given: object): void {
  const wrong = Object.entries(given).find(([field, value]) => value !== undefined && fields.includes(field))?.[0];
  if (wrong !== undefined) throw new ToolInputError(`${wrong} belongs to ${kind === "project" ? "a project, and this is an objective" : "an objective, and this is a project"}, so nothing was saved.`);
}

export function checkStatus(kind: "objective" | "project", status: string | undefined): void {
  const allowed: readonly string[] = kind === "objective" ? OBJECTIVE_STATUSES : PROJECT_STATUSES;
  if (status !== undefined && !allowed.includes(status)) throw new ToolInputError(`${kind === "objective" ? "An objective" : "A project"} can't have the status ${status}, so nothing was saved. It can be ${allowed.join(", ")}.`);
}

const namesOf = (kind: RecordKind) => ({ sqlite }: Change) => sqlite.prepare<unknown[], { id: string; name: string }>(`SELECT id, name FROM work_item WHERE kind = ? AND archived_at IS NULL`).all(kind);

function createObjective(context: ChangeContext, { type: _type, allowDuplicate, name, description = "", rationale = "", targetOutcome = "", successCriteria = [], ...given }: Request) {
  const starting = Object.keys(NEW_OBJECTIVE);
  const chosen = Object.fromEntries(Object.entries(given).filter(([field, value]) => value !== undefined && starting.includes(field)));
  const fields: ObjectiveFields = { name, ...NEW_OBJECTIVE, ...chosen, status: (given.status ?? NEW_OBJECTIVE.status) as ObjectiveStatus };
  const criteria = successCriteria.map((row) => ({ criterionId: null, metric: row.metric, unit: row.unit, baseline: row.baseline ?? null, target: row.target ?? null }));
  return createOnce(context, {
    entityType: "objective",
    noun: "an objective",
    request: { name, description, rationale, targetOutcome, criteria, fields },
    allowDuplicate,
    others: namesOf("objective"),
    name,
    create: async ({ db, run }) => {
      if (fields.ownerId !== null) checkOwner(db, fields.ownerId);
      await run(createObjectiveAction, formOf({ fields, substance: { description, rationale, targetOutcome, criteria } }));
    },
    view: ({ db, sqlite }, id) => ({
      id,
      type: "objective",
      ...stateOf({ db }, "objective", id).view,
      successCriteria: readObjective(db, id).versions.at(-1)?.criteria.map((row) => ({ id: row.criterionId, metric: row.metric })) ?? [],
      revision: revisionOf(sqlite, "objective", id),
    }),
    leftOut: notGiven(given, starting),
  });
}

function createProject(context: ChangeContext, { type: _type, allowDuplicate, name, description = "", deliverables = "", objectiveIds = [], ...given }: Request) {
  const values = { name, description, deliverables, objectiveIds, ownerId: given.ownerId ?? null, status: given.status ?? NEW_PROJECT.status, priority: given.priority ?? NEW_PROJECT.priority, strategicImportance: given.importance ?? NEW_PROJECT.importance, isCritical: given.isCritical ?? NEW_PROJECT.isCritical };
  return createOnce(context, {
    entityType: "project",
    noun: "a project",
    request: values,
    allowDuplicate,
    others: namesOf("project"),
    name,
    create: async (change) => {
      if (values.ownerId !== null) checkOwner(change.db, values.ownerId);
      if (new Set(objectiveIds).size < objectiveIds.length) throw new ChangeRefused("The same objective is named more than once, so nothing was saved.");
      for (const id of objectiveIds) refuseArchived(findRecord(change, ["objective"], id));
      await change.run(createProjectAction, toForm(values));
    },
    view: ({ db, sqlite }, id) => ({ id, type: "project", ...stateOf({ db }, "project", id).view, revision: revisionOf(sqlite, "project", id) }),
    leftOut: notGiven(given, Object.keys(NEW_PROJECT)),
  });
}

export const createWorkItem = changeTool({
  name: "create_work_item",
  title: "Create an objective or a project",
  description:
    "Creates an objective (an outcome the team wants, with success criteria) or a project (defined work with deliverables). Give only what the user told you. Anything left out gets QueenPin's own starting value, and the answer lists those. An objective's aims become version 1, which stays on record. A project starts without dates: set forecast dates with edit_work_item. Sending the same request again within 24 hours returns the first one instead of making another.",
  input,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  run: async (context, request) => {
    refuseFieldsOf(request.type === "objective" ? "project" : "objective", request.type === "objective" ? ONLY.project : ONLY.objective, request);
    checkStatus(request.type, request.status);
    return request.type === "objective" ? createObjective(context, request) : createProject(context, request);
  },
});
