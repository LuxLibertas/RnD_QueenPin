// A call the user has stopped changes nothing, whichever way the tool saves.
import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import type { ExtensionConfig } from "../src/config.mts";
import { Previews } from "../src/previews.mts";
import { inTurn } from "../src/queue.mts";
import { revisionOf } from "../src/revision.mts";
import type { Person } from "../src/tools/change-tool.mts";
import { changeToolsFor } from "../src/tools/index.mts";
import { direct, fingerprint, workspace, type Answer } from "./helpers.mts";

const NOBODY: Person = { canBeAsked: false, replyTo: () => null };

it("a stopped call saves nothing and writes no file, and a stopped confirmation can be given again", async () => {
  const { location, file, folder } = workspace();
  const config = { databasePath: file, includeFinance: true, allowChanges: true, askBeforePermanent: false } satisfies ExtensionConfig;
  const context = { config, location, log: () => undefined, previews: new Previews() };
  const act = async (name: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<Answer> => {
    const tool = changeToolsFor(config).find((candidate) => candidate.name === name);
    if (tool === undefined) throw new Error(`No tool is called ${name}`);
    return tool.run({ ...context, signal }, input, NOBODY);
  };
  const id = direct(file).prepare<[], string>("SELECT id FROM work_item WHERE kind = 'objective' AND archived_at IS NULL LIMIT 1").pluck().get();
  const seen = { id, revision: revisionOf(direct(file), "objective", id ?? "") };
  const { confirmation } = await act("preview_record", { action: "revise_objective", ...seen, rationale: "New" });

  const before = fingerprint(folder);
  const stopped = AbortSignal.abort();
  for (const [name, input] of [
    ["create_work_item", { type: "objective", name: "Too late" }],
    ["preview_record", { action: "revise_objective", ...seen, rationale: "Newer" }],
    ["confirm_change", { confirmation }],
    ["workspace_action", { action: "back_up" }],
    ["workspace_action", { action: "export_json" }],
    ["workspace_action", { action: "take_snapshot" }],
  ] as const) {
    await expect(act(name, input, stopped), name).rejects.toThrow(/stopped before it was made, so nothing was changed/);
  }
  expect(fingerprint(folder)).toEqual(before);
  expect(fs.existsSync(path.join(folder, "backups"))).toBe(false);

  expect(await act("confirm_change", { confirmation })).toMatchObject({ saved: true });
});

it("a stop that arrives while the call before holds everything up is read in time", async () => {
  const stop = new AbortController();
  // SQLite blocks the process, so by the end of the first call the message is there but nothing has read it yet.
  const first = inTurn(async () => {
    setImmediate(() => stop.abort());
    return "first";
  });
  const second = inTurn(async () => "second", stop.signal);
  expect(await first).toBe("first");
  await expect(second).rejects.toThrow(/stopped before it was made/);
});
