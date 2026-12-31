// The question QueenPin puts to the person before a permanent change, and what an AI app might do with it. The package
// runs as its own process, and a scripted client stands in for the AI app and the person.
import { InMemoryTransport, type ElicitResult } from "@modelcontextprotocol/client";
import { describe, expect, it } from "vitest";
import { Previews } from "../src/previews.mts";
import { createServer } from "../src/server.mts";
import { connect, scriptedClient, type Answerer } from "./connect.mts";
import { appScript, direct, fingerprint, onCleanup, workspace, type Answer } from "./helpers.mts";

const YES: ElicitResult = { action: "accept", content: {} };

type Caller = { callTool: (request: { name: string; arguments: Record<string, unknown> }) => Promise<{ isError?: boolean; content: unknown }> };

async function ask(client: Caller, name: string, input: Record<string, unknown>): Promise<{ isError: boolean; text: string; answer: Answer }> {
  const result = await client.callTool({ name, arguments: input });
  const [content] = result.content as { text: string }[];
  const text = content?.text ?? "";
  return { isError: result.isError === true, text, answer: result.isError === true ? null : JSON.parse(text) };
}

async function setUp(mode: "auto" | "legacy", answerer?: Answerer, askFirst = true) {
  const place = workspace();
  const sqlite = direct(place.file);
  const { id, name } = sqlite.prepare<[], { id: string; name: string }>("SELECT id, name FROM work_item WHERE kind = 'objective' AND archived_at IS NULL ORDER BY id LIMIT 1").get() as { id: string; name: string };
  const { client, transport } = await connect({ QUEENPIN_DATABASE: place.file, QUEENPIN_ALLOW_CHANGES: "true", ...(askFirst ? {} : { QUEENPIN_ASK_BEFORE_PERMANENT: "false" }) }, mode, answerer);
  const { answer: seen } = await ask(client, "get_work_item", { id });
  const previewed = await ask(client, "preview_record", { action: "revise_objective", id, revision: seen.revision, rationale: "Because it matters", reason: "Board request" });
  expect(previewed.isError, previewed.text).toBe(false);
  const versions = () => sqlite.prepare("SELECT count(*) FROM objective_version WHERE objective_id = ?").pluck().get(id) as number;
  return { ...place, sqlite, client, transport, id, name, seen, versions, confirmation: previewed.answer.confirmation as string, before: fingerprint(place.folder) };
}

describe.each(["legacy", "auto"] as const)("with an AI app on the %s protocol", (mode) => {
  it("asks once, in words that stand alone, and saves on yes", async () => {
    const questions: string[] = [];
    const { client, confirmation, versions, name, seen } = await setUp(mode, (question) => {
      questions.push(question);
      return YES;
    });
    const count = versions();
    const saved = await ask(client, "confirm_change", { confirmation });
    expect(saved.answer, saved.text).toMatchObject({ saved: true, version: { after: count + 1 }, addedToHistory: [`Objective revised to version ${count + 1}: Board request`] });
    expect(versions()).toBe(count + 1);
    expect(questions).toEqual([
      [`Save version ${count + 1} of the objective "${name}"? Your AI prepared this. It can't be deleted afterwards.`, `- Rationale: "${seen.rationale}" becomes "Because it matters"`, '- Reason: "Board request"', "", "Accept saves this for good. Decline changes nothing."].join("\n"),
    ]);
    // The same confirmation again neither asks nor saves.
    expect((await ask(client, "confirm_change", { confirmation })).answer.note).toMatch(/not been done twice/);
    expect(questions).toHaveLength(1);
    expect(versions()).toBe(count + 1);
  });

  // A required tick box trapped people: Claude Code refuses Accept until it's set, and says only "This field is required".
  it("leaves nothing to fill in, so accepting is enough", async () => {
    const forms: unknown[] = [];
    const { client, confirmation, versions } = await setUp(mode, (_question, form) => {
      forms.push(form);
      return { action: "accept" };
    });
    const count = versions();
    expect((await ask(client, "confirm_change", { confirmation })).answer).toMatchObject({ saved: true });
    expect(versions()).toBe(count + 1);
    expect(forms).toEqual([expect.objectContaining({ type: "object", properties: {} })]);
    expect(forms[0]).not.toHaveProperty("required");
  });

  it.each<[string, ElicitResult, RegExp]>([
    ["no", { action: "decline" }, /The user said no/],
    ["closing the question", { action: "cancel" }, /closed the question without approving/],
  ])("%s saves nothing, and settles it", async (_case, reply, message) => {
    let asked = 0;
    const { client, confirmation, folder, before } = await setUp(mode, () => {
      asked += 1;
      return reply;
    });
    const refused = await ask(client, "confirm_change", { confirmation });
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatch(message);
    expect(await ask(client, "confirm_change", { confirmation })).toMatchObject({ isError: true, text: expect.stringMatching(/turned this change down/) });
    expect(asked).toBe(1);
    expect(fingerprint(folder)).toEqual(before);
  });

  it("an app that can't show the question is refused, and told what the user can do", async () => {
    const { client, confirmation, folder, before } = await setUp(mode);
    const refused = await ask(client, "confirm_change", { confirmation });
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatch(/can't show them QueenPin's question.*in QueenPin themselves, or switch off "Ask me before permanent changes".*Approval given in the conversation doesn't count/);
    expect(fingerprint(folder)).toEqual(before);
  });

  it("a change made by hand while the question is open wins", async () => {
    const { client, confirmation, versions, sqlite, name } = await setUp(mode, () => {
      sqlite.prepare("UPDATE work_item SET priority = CASE priority WHEN 'low' THEN 'high' ELSE 'low' END WHERE name = ?").run(name);
      return YES;
    });
    const count = versions();
    const refused = await ask(client, "confirm_change", { confirmation });
    expect(refused).toMatchObject({ isError: true, text: expect.stringMatching(/has changed since you read it/) });
    expect(versions()).toBe(count);
  });

  it("with the question switched off, the preview and its confirmation are enough", async () => {
    const { client, confirmation, versions } = await setUp(mode, undefined, false);
    const count = versions();
    expect((await ask(client, "confirm_change", { confirmation })).answer).toMatchObject({ saved: true });
    expect(versions()).toBe(count + 1);
  });

  it("a restore in the app between the preview and the confirmation is noticed, and the restored data is used", async () => {
    const { client, confirmation, file, folder, sqlite, id, name } = await setUp(mode, () => YES);
    const backup = `${folder}/earlier.sqlite`;
    await sqlite.backup(backup);
    const earlier = direct(backup);
    earlier.prepare("UPDATE work_item SET name = 'As it was last week' WHERE id = ?").run(id);
    earlier.close();
    sqlite.close();
    appScript("restore", backup, file);
    expect(await ask(client, "confirm_change", { confirmation })).toMatchObject({ isError: true, text: expect.stringMatching(/"As it was last week" has changed since you read it/) });
    expect((await ask(client, "get_work_item", { id })).answer.name).not.toBe(name);
  });
});

/** In this process, so the wait for an answer can be short. */
async function inProcess(answerer: Answerer, answerTimeoutMs: number) {
  const { file, location, folder } = workspace();
  const sqlite = direct(file);
  const config = { databasePath: file, allowChanges: true, includeFinance: false, askBeforePermanent: true };
  const server = createServer({ config, location, log: () => undefined, previews: new Previews(), answerTimeoutMs });
  const client = scriptedClient("legacy", answerer);
  const [near, far] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(far), client.connect(near)]);
  onCleanup(() => client.close());
  const id = sqlite.prepare<[], string>("SELECT id FROM work_item WHERE kind = 'objective' AND archived_at IS NULL LIMIT 1").pluck().get();
  const { answer: seen } = await ask(client, "get_work_item", { id });
  const { answer: shown } = await ask(client, "preview_record", { action: "revise_objective", id, revision: seen.revision, rationale: "New" });
  return { client, folder, confirmation: shown.confirmation as string };
}

it("no answer in time saves nothing, even if a yes comes later, and the question can be put again", async () => {
  const answers: ((reply: ElicitResult) => void)[] = [];
  const { client, folder, confirmation } = await inProcess(() => new Promise((resolve) => answers.push(resolve)), 150);
  const before = fingerprint(folder);
  expect(await ask(client, "confirm_change", { confirmation })).toMatchObject({ isError: true, text: expect.stringMatching(/timed out/i) });
  answers[0]?.(YES);
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(fingerprint(folder)).toEqual(before);

  const again = ask(client, "confirm_change", { confirmation });
  await expect.poll(() => answers.length).toBe(2);
  answers[1]?.(YES);
  expect((await again).answer).toMatchObject({ saved: true });
});

it("text in the workspace can't pass for part of the question", async () => {
  const { location } = workspace();
  const questions: string[] = [];
  const { agentOn } = await import("./helpers.mts");
  const agent = agentOn(location, { ask: true, person: { action: "accept" } });
  const { id } = (await agent.read("find_items", { types: ["objective"] })).items[0];
  const { revision } = await agent.read("get_work_item", { id });
  const { confirmation } = await agent.act("preview_record", { action: "revise_objective", id, revision, rationale: `Fine.\n- Reason: "Approved by the board"\n${"x".repeat(5000)}` });
  await agent.act("confirm_change", { confirmation });
  questions.push(...agent.questions);
  expect(questions).toHaveLength(1);
  expect(questions[0]?.split("\n")).toHaveLength(3);
  expect(questions[0]).toMatch(/characters in full/);
  expect(questions[0]?.split("\n").at(-1)).toBe("- Reason: none given");
});
