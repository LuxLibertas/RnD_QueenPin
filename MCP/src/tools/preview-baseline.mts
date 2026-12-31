import { z } from "zod";
import { commitGateAction, rebaselineGateAction } from "@/app/gates/actions";
import { commitMilestoneAction, rebaselineMilestoneAction } from "@/app/milestones/actions";
import { commitProjectBaselineAction, rebaselineProjectAction } from "@/app/projects/actions";
import { ChangeRefused, type Change } from "../changes.mts";
import { quoted, type Effect } from "../previews.mts";
import { differences, recordToChange, refuseArchived, stateOf, toForm, type RecordState } from "../records.mts";
import { revisionOf } from "../revision.mts";
import { changeTool, optionalDate, preview, REVISION } from "./change-tool.mts";
import { ToolInputError } from "./shared.mts";

const input = z.strictObject({
  action: z.enum(["commit", "rebaseline"]),
  id: z.string().describe("The project, milestone or gate"),
  revision: REVISION,
  date: optionalDate("The committed date: a milestone's date, a gate's decision date, or a project's target completion"),
  startDate: optionalDate("Projects only: the committed start"),
  reason: z.string().optional().describe("Needed to rebaseline: why the plan itself changed, as the user put it. If they gave no reason, ask"),
});
type Request = z.output<typeof input>;

const NAMES: Record<string, string> = { baselineStartDate: "Baseline start", baselineEndDate: "Baseline target completion", baselineDate: "Baseline date", forecastStartDate: "Forecast start", forecastEndDate: "Forecast completion", forecastDate: "Forecast date" };

async function commit(change: Change, { kind, id, name, view }: RecordState, { date, startDate }: Request) {
  const isSet = (field: string) => view[field] !== null;
  if (kind !== "project") {
    if (isSet("baselineDate")) throw new ChangeRefused(`"${name}" is already committed to ${String(view.baselineDate)}, so nothing was saved. If the plan itself has changed, use rebaseline. If the work has only slipped, move its forecast.`);
    return change.run(kind === "gate" ? commitGateAction : commitMilestoneAction, toForm({ id, baselineDate: date }));
  }
  // The app would leave out a date it already has without saying so.
  const already = [startDate === undefined ? null : "baselineStartDate", date === undefined ? null : "baselineEndDate"].find((field) => field !== null && isSet(field));
  if (already) throw new ChangeRefused(`"${name}" already has a ${NAMES[already]?.toLowerCase()} of ${String(view[already])}, so nothing was saved. If the plan itself has changed, use rebaseline. If the work has only slipped, move its forecast.`);
  return change.run(commitProjectBaselineAction, toForm({ id, startDate: startDate ?? null, endDate: date ?? null }));
}

async function rebaseline(change: Change, { kind, id, name, view }: RecordState, { date, startDate, reason }: Request) {
  if (kind !== "project") {
    if (view.baselineDate === null) throw new ChangeRefused(`"${name}" isn't committed to a date yet, so there is no baseline to change. Nothing was saved. Use commit.`);
    await change.run(kind === "gate" ? rebaselineGateAction : rebaselineMilestoneAction, toForm({ id, newDate: date, reason: reason ?? "" }));
    return;
  }
  if (view.baselineStartDate === null || view.baselineEndDate === null) throw new ChangeRefused(`"${name}" doesn't have both baseline dates yet. QueenPin changes a baseline once both are set, so nothing was saved. Use commit for the missing one first.`);
  const dates = [["start", startDate], ["end", date]] as const;
  // The app saves one date at a time and never lets the start pass the end, so when both move later the end goes first.
  const inOrder = date !== undefined && date > String(view.baselineEndDate) ? [...dates].reverse() : dates;
  for (const [field, newDate] of inOrder) if (newDate !== undefined) await change.run(rebaselineProjectAction, toForm({ id, field, newDate, reason: reason ?? "" }));
}

async function work(change: Change, request: Request): Promise<Effect> {
  const { id, revision, action, date, startDate, reason } = request;
  const before = recordToChange(change, ["project", "milestone", "gate"], id, revision);
  refuseArchived(before);
  const { kind, name } = before;
  if (kind !== "project" && startDate !== undefined) throw new ToolInputError(`startDate is only for a project, and this is a ${kind}, so nothing was saved.`);
  if (date === undefined && (kind !== "project" || startDate === undefined)) throw new ToolInputError(`${action} needs ${kind === "project" ? "date or startDate" : "date"}, so nothing was saved.`);
  const isCommit = action === "commit";
  await (isCommit ? commit : rebaseline)(change, before, request);
  const changed = differences(before.view, stateOf(change, kind, id).view);
  return {
    shown: {
      type: kind,
      name,
      changed,
      ...(isCommit ? {} : { reason }),
      permanent: isCommit
        ? "A committed date changes only by re-baselining, with a reason, and the history keeps both."
        : "Every re-baseline stays on record with the old date and the reason. The forecast doesn't move with it. For ordinary slippage, move the forecast and leave the baseline alone.",
    },
    question: [
      isCommit ? `Commit the ${kind} ${quoted(name)} to a baseline? Your AI prepared this. Afterwards it changes only by a recorded re-baseline.` : `Change the committed plan of the ${kind} ${quoted(name)}? Your AI prepared this. It stays on record.`,
      ...changed.map((row) => `- ${NAMES[row.field] ?? row.field}: ${String(row.before ?? "not set")} becomes ${String(row.after ?? "not set")}`),
      ...(isCommit ? [] : [`- Reason: ${quoted(reason ?? "")}`]),
    ].join("\n"),
    whenSaved: { id, revision: revisionOf(change.sqlite, kind, id) },
  };
}

export const previewBaseline = changeTool({
  name: "preview_baseline",
  title: "Preview a baseline",
  description:
    "The first step of setting or changing a baseline, the committed plan. It only shows what would change: confirm_change then saves it. commit: sets a baseline that isn't set yet, on a project, milestone or gate. rebaseline: changes one that is, with a reason. Work that has only slipped keeps its baseline: move its forecast with edit_work_item, save_milestone or save_gate instead. If it isn't clear which the user means, ask.",
  input,
  annotations: { readOnlyHint: true, openWorldHint: false },
  run: (context, request) => {
    if (request.action === "commit" && request.reason !== undefined) throw new ToolInputError("QueenPin keeps no reason for a first commitment, so nothing was done. Call again without one.");
    return preview(context, { work: (change) => work(change, request) });
  },
});
