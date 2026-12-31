import { z } from "zod";
import { updateObjectiveAction } from "@/app/objectives/actions";
import { updateProjectAction } from "@/app/projects/actions";
import { OBJECTIVE_STATUSES, PRIORITIES, PROJECT_STATUSES, STRATEGIC_IMPORTANCE } from "@/domain/vocabulary";
import { getProjectDetail } from "@/server/queries/details";
import type { Change } from "../changes.mts";
import { fieldsOf, formOf, readObjective, type ObjectiveFields } from "../objectives.mts";
import { checkOwner, edit, merged, recordToChange, refuseArchived, toForm } from "../records.mts";
import { changeTool, optionalDate as date, refuseBoth, REVISION, savedEdit, saveNow } from "./change-tool.mts";
import { checkStatus, refuseFieldsOf } from "./create-work-item.mts";

const DATES = { objective: ["targetDate", "reviewDate"], project: ["forecastStartDate", "forecastEndDate", "actualStartDate", "actualEndDate"] } as const;
const ONLY = { objective: DATES.objective, project: [...DATES.project, "description", "deliverables"] } as const;

function projectFields({ db }: Change, id: string) {
  const detail = getProjectDetail(db, id);
  if (detail === null) throw new Error(`No project has the id ${id}`);
  const { ownerId, priority, isCritical, description, deliverables, forecastStartDate, forecastEndDate, actualStartDate, actualEndDate } = detail;
  return { name: detail.ref.name, ownerId, status: detail.ref.status, priority, importance: detail.strategicImportance, isCritical, description, deliverables, forecastStartDate, forecastEndDate, actualStartDate, actualEndDate };
}

export const editWorkItem = changeTool({
  name: "edit_work_item",
  title: "Edit an objective's or a project's details",
  description:
    "Changes the name, owner, status, priority, importance, critical mark or dates of an objective or a project, and a project's description and deliverables. Send only the fields to change: the rest stay as they are. Takes effect at once and is recorded in the history. When work slips, move a project's forecast dates: its baseline is the committed plan and isn't changed here. For an objective's description, rationale, target outcome or success criteria, use preview_record, because those make a new version.",
  input: z.strictObject({
    id: z.string(),
    revision: REVISION,
    name: z.string().optional(),
    ownerId: z.string().min(1).optional().describe("A person's id, from find_items"),
    status: z.enum([...new Set([...OBJECTIVE_STATUSES, ...PROJECT_STATUSES])]).optional().describe(`Objective: ${OBJECTIVE_STATUSES.join(", ")}. Project: ${PROJECT_STATUSES.join(", ")}`),
    priority: z.enum(PRIORITIES).optional(),
    importance: z.enum(STRATEGIC_IMPORTANCE).optional(),
    isCritical: z.boolean().optional(),
    targetDate: date("Objective"),
    reviewDate: date("Objective"),
    description: z.string().optional().describe("Project: the whole new text"),
    deliverables: z.string().optional().describe("Project: the whole new text"),
    forecastStartDate: date("Project: when it's now expected to start"),
    forecastEndDate: date("Project: when it's now expected to finish"),
    actualStartDate: date("Project: when it did start"),
    actualEndDate: date("Project: when it did finish"),
    // A list, because some AI apps reject a tool with a field that can be text or null.
    clear: z.array(z.enum(["ownerId", ...DATES.objective, ...DATES.project])).default([]).describe("Fields to leave empty"),
  }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  run: async (context, { id, revision, clear, ...edits }) => {
    refuseBoth(clear, edits);
    const done = await saveNow(context, async (change) => {
      const before = recordToChange(change, ["objective", "project"], id, revision);
      const isObjective = before.kind === "objective";
      const cleared = Object.fromEntries(clear.map((field) => [field, null]));
      refuseFieldsOf(isObjective ? "project" : "objective", isObjective ? ONLY.project : ONLY.objective, { ...edits, ...cleared });
      checkStatus(isObjective ? "objective" : "project", edits.status);
      refuseArchived(before);
      const current = isObjective ? fieldsOf(readObjective(change.db, id)) : projectFields(change, id);
      // Someone archived since stays the owner until another is chosen.
      if (edits.ownerId !== undefined && edits.ownerId !== current.ownerId) checkOwner(change.db, edits.ownerId);
      const wanted = merged<object>(current, edits, clear);
      return edit(change, before, async () => {
        if (isObjective) await change.run(updateObjectiveAction, formOf({ id, fields: wanted as ObjectiveFields }));
        else {
          const { importance, ...rest } = wanted as ReturnType<typeof projectFields>;
          await change.run(updateProjectAction, toForm({ id, ...rest, strategicImportance: importance }));
        }
      });
    });
    return savedEdit(id, done);
  },
});
