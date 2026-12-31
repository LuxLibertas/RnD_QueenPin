import { z } from "zod";
import { ChangeRefused, changeWorkspace } from "../changes.mts";
import type { Preview } from "../previews.mts";
import { WorkspaceError } from "../workspace.mts";
import { changeTool, fixedBy, Question, savedView, type ChangeContext } from "./change-tool.mts";
import { ToolInputError } from "./shared.mts";

const CANT_ASK =
  "Nothing was changed. The user has to approve a permanent change, and this AI app can't show them QueenPin's question. Tell them they can make this change in QueenPin themselves, or switch off \"Ask me before permanent changes\" in this extension's settings and restart it. Approval given in the conversation doesn't count.";

/** Makes the change again and refuses if it no longer does what the preview showed. */
function perform({ location, signal }: ChangeContext, preview: Preview, save: boolean) {
  return changeWorkspace(location, preview.work, {
    save,
    signal,
    check: (changed) => {
      if (fixedBy(changed) !== preview.shown) throw new ChangeRefused("This would no longer do what the preview showed, because something else has changed, so nothing was saved. Preview it again.");
    },
  });
}

export const confirmChange = changeTool({
  name: "confirm_change",
  title: "Make a previewed permanent change",
  description:
    "The second step of a permanent change: saves exactly what a preview showed. Most of these can't be undone, only followed by another change. QueenPin may ask the user to approve it first. If they decline or don't answer, nothing is saved: don't try again unless they raise it. If the data has changed since the preview, this refuses and you preview again.",
  input: z.strictObject({ confirmation: z.string().describe("From the preview") }),
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  run: async (context, { confirmation }, person) => {
    const { previews, config } = context;
    const entry = previews.get(confirmation);
    if (entry === undefined) throw new ToolInputError("There is no preview with that confirmation, so nothing was changed. It may be from before the extension restarted. Preview the change again.");
    if (entry.state === "saved") return { ...entry.answer, note: "This was already saved, by an earlier call. It has not been done twice." };
    if (entry.state === "declined") throw new ToolInputError("The user turned this change down, so nothing was changed. Don't ask again unless they raise it.");
    if (entry.state === "saving") throw new ToolInputError("This change is already being saved by another call. Read the item to see the result.");
    const { preview } = entry;

    if (config.askBeforePermanent) {
      if (!person.canBeAsked) throw new ToolInputError(CANT_ASK);
      const reply = preview.askedAs === null ? null : person.replyTo(preview.askedAs);
      if (reply === null) {
        // Checked before asking, so nobody is asked to approve something that can't be done any more.
        const { result } = await perform(context, preview, false);
        return new Question(previews.nameQuestion(preview), result.question);
      }
      if (reply.action !== "accept" || !reply.approve) {
        previews.settle(confirmation, { state: "declined" });
        throw new ToolInputError(`Nothing was changed. The user ${reply.action === "cancel" ? "closed the question without approving" : reply.action === "decline" ? "said no" : "sent the answer without ticking the approval"}. Don't ask again unless they raise it.`);
      }
    }

    previews.settle(confirmation, { state: "saving" });
    try {
      const done = await perform(context, preview, true);
      const answer = { saved: true, ...done.result.shown, ...done.result.whenSaved, ...savedView(done) };
      previews.settle(confirmation, { state: "saved", answer });
      return answer;
    } catch (error) {
      // A busy database is worth another try, with the question asked again. A change that no longer fits isn't.
      if (error instanceof WorkspaceError) previews.settle(confirmation, { state: "waiting", preview: { ...preview, askedAs: null } });
      else previews.forget(confirmation);
      throw error;
    }
  },
});
