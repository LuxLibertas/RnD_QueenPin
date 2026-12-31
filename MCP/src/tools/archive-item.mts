import { z } from "zod";
import { archiveGateAction, unarchiveGateAction } from "@/app/gates/actions";
import { archiveMilestoneAction, unarchiveMilestoneAction } from "@/app/milestones/actions";
import { archiveWorkItemAction, unarchiveWorkItemAction } from "@/app/objectives/actions";
import { archivePersonAction, unarchivePersonAction } from "@/app/people/actions";
import { archiveEvidenceAction, archiveRiskAction, unarchiveEvidenceAction, unarchiveRiskAction } from "@/app/risks-decisions/actions";
import { archiveCostLineAction, unarchiveCostLineAction } from "@/app/timeline/finance-actions";
import { ChangeRefused, type AppAction } from "../changes.mts";
import { recordToChange, toForm } from "../records.mts";
import { RECORD_KINDS, revisionOf, type RecordKind } from "../revision.mts";
import { changeTool, REVISION, savedView, saveNow } from "./change-tool.mts";
import { ToolInputError } from "./shared.mts";

type Archivable = Exclude<RecordKind, "scenario">;

const ACTIONS: Record<Archivable, { archive: AppAction; bringBack: AppAction }> = {
  objective: { archive: archiveWorkItemAction, bringBack: unarchiveWorkItemAction },
  project: { archive: archiveWorkItemAction, bringBack: unarchiveWorkItemAction },
  milestone: { archive: archiveMilestoneAction, bringBack: unarchiveMilestoneAction },
  person: { archive: archivePersonAction, bringBack: unarchivePersonAction },
  risk: { archive: archiveRiskAction, bringBack: unarchiveRiskAction },
  evidence: { archive: archiveEvidenceAction, bringBack: unarchiveEvidenceAction },
  gate: { archive: archiveGateAction, bringBack: unarchiveGateAction },
  cost_line: { archive: archiveCostLineAction, bringBack: unarchiveCostLineAction },
};

const isArchivable = (kind: RecordKind): kind is Archivable => kind in ACTIONS;

/** With finance off, a cost line's id is an unknown one. A scenario is discarded instead. */
export const archivableKinds = ({ includeFinance }: { includeFinance: boolean }) => RECORD_KINDS.filter(isArchivable).filter((kind) => includeFinance || kind !== "cost_line");

export const archiveItem = changeTool({
  name: "archive_item",
  title: "Archive something or bring it back",
  description:
    "Archives an objective, project, milestone, gate, person, risk or piece of evidence, which takes it out of the lists, flags and everyone's load, or brings an archived one back. This is as near as QueenPin comes to deleting: the history and links stay. To say that work is finished or dropped, change its status instead.",
  input: z.strictObject({
    id: z.string(),
    revision: REVISION,
    action: z.enum(["archive", "bring_back"]),
    reason: z.string().optional().describe("Needed to archive. The user's reason, in their words. If they gave none, ask"),
  }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  run: async (context, { id, revision, action, reason }) => {
    const isArchiving = action === "archive";
    if (!isArchiving && reason !== undefined) throw new ToolInputError("QueenPin keeps no reason for bringing an item back, so nothing was done. Call again without one.");
    const done = await saveNow(context, async (change) => {
      const before = recordToChange(change, archivableKinds(context.config), id, revision);
      if (before.isArchived === isArchiving) throw new ChangeRefused(`"${before.name}" ${isArchiving ? "is already archived" : "isn't archived"}, so nothing was saved.`);
      if (!isArchivable(before.kind)) throw new Error(`Nothing archives a ${before.kind}`);
      const { archive, bringBack } = ACTIONS[before.kind];
      await change.run(isArchiving ? archive : bringBack, toForm({ id, reason: isArchiving ? (reason ?? "") : undefined }));
      return { type: before.kind, name: before.name, revision: revisionOf(change.sqlite, before.kind, id) };
    });
    const { type, name, revision: newRevision } = done.result;
    return {
      saved: true,
      id,
      type,
      name,
      changed: [{ field: "isArchived", before: !isArchiving, after: isArchiving }],
      revision: newRevision,
      ...savedView(done),
      toReverse: isArchiving ? "Bring it back with archive_item." : "Archive it again with archive_item.",
    };
  },
});
