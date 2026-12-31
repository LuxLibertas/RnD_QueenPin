import { z } from "zod";
import { takeSnapshotAction } from "@/app/trends/actions";
import { formatCalendarDate, localCalendarDate } from "@/domain/calendar-date";
import { backUpNow, writeExport } from "../backups.mts";
import { toForm } from "../records.mts";
import { changeTool, saveNow } from "./change-tool.mts";
import { ToolInputError } from "./shared.mts";

const WHERE = 'The backup folder, which get_workspace names under "Backup folder".';

export const workspaceAction = changeTool({
  name: "workspace_action",
  title: "Back up, export or take a snapshot",
  description:
    "Looks after the workspace, on request. back_up: copies the whole database to QueenPin's backup folder. export_json: writes everything, finance included, to a JSON file there, so finance has to be on. take_snapshot: freezes today's figures for the trends page, once a day at most. QueenPin already does the first and last by itself. Restoring a backup and importing an export are done in QueenPin.",
  input: z.strictObject({ action: z.enum(["back_up", "export_json", "take_snapshot"]) }),
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  run: async (context, { action }) => {
    if (action === "take_snapshot") {
      await saveNow(context, async (change) => change.run(takeSnapshotAction, toForm({})));
      return { saved: true, snapshotFor: localCalendarDate(new Date()), note: "QueenPin keeps no history entry for a snapshot, so this one can't be marked as made by AI. It can't be changed or deleted." };
    }
    if (action === "back_up") return { saved: true, file: await backUpNow(context.location, context.signal), folder: WHERE, note: "It's listed in QueenPin under Settings, Backups, where it can be restored. QueenPin never deletes it." };
    if (!context.config.includeFinance) throw new ToolInputError("An export holds everything in the workspace, finance included, and finance is switched off for this session. Nothing was written. The user can export it in QueenPin, under Settings, or switch finance on for this extension.");
    return { saved: true, file: await writeExport(context.location, context.signal), folder: WHERE, note: `Everything as it stood on ${formatCalendarDate(localCalendarDate(new Date()))}. It isn't encrypted. QueenPin can import it into an empty workspace, under Settings.` };
  },
});
