// Changes through the package as a user receives it: what each switch offers, and what is left when the AI app goes
// away in the middle of a call.
import { spawn } from "node:child_process";
import { describe, expect, it } from "vitest";
import { changeToolsFor, readToolsFor } from "../src/tools/index.mts";
import { connect } from "./connect.mts";
import { direct, fingerprint, onCleanup, PACKAGED_SERVER, workspace, type Answer } from "./helpers.mts";

const [CHANGE_TOOLS, WITHOUT_FINANCE] = [true, false].map((includeFinance) => changeToolsFor({ allowChanges: true, includeFinance }).map((tool) => tool.name)) as [string[], string[]];
const textOf = (result: { content: unknown }) => (result.content as { text: string }[])[0]?.text ?? "";

describe("the switch that allows changes", () => {
  it.each([undefined, "false", "off"])("set to %s, offers no tool that changes anything, and calling one anyway does nothing", async (value) => {
    const { file, folder } = workspace();
    const before = fingerprint(folder);
    const { client } = await connect({ QUEENPIN_DATABASE: file, ...(value === undefined ? {} : { QUEENPIN_ALLOW_CHANGES: value }) });
    expect((await client.listTools()).tools.map((tool) => tool.name)).toEqual(readToolsFor({ includeFinance: false }).map((tool) => tool.name));
    expect(client.getInstructions()).toMatch(/can read the workspace but not change it/);
    for (const name of CHANGE_TOOLS) {
      await expect(client.callTool({ name, arguments: { type: "objective", name: "Sneaky" } }).then((result) => (result.isError === true ? Promise.reject(new Error(textOf(result))) : result)), name).rejects.toThrow(new RegExp(name));
    }
    const work = JSON.parse(textOf(await client.callTool({ name: "find_items", arguments: { types: ["objective"] } }))) as Answer;
    const item = await client.callTool({ name: "get_work_item", arguments: { id: work.items[0].id } });
    expect(JSON.parse(textOf(item))).not.toHaveProperty("revision");
    expect(fingerprint(folder)).toEqual(before);
  });

  it("set to true, offers them with honest annotations, and no tool takes a switch", async () => {
    const { client } = await connect({ QUEENPIN_DATABASE: workspace().file, QUEENPIN_ALLOW_CHANGES: "true" }, "auto");
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual([...readToolsFor({ includeFinance: false }).map((tool) => tool.name), ...WITHOUT_FINANCE]);
    for (const tool of tools.filter(({ name }) => WITHOUT_FINANCE.includes(name))) {
      expect(tool.annotations, tool.name).toMatchObject({ readOnlyHint: tool.name.startsWith("preview_"), openWorldHint: false });
      expect(tool.inputSchema, tool.name).toMatchObject({ type: "object", additionalProperties: false });
      expect(JSON.stringify(tool.inputSchema), tool.name).not.toMatch(/"type":\[/);
    }
    expect(JSON.stringify(tools.map((tool) => Object.keys(tool.inputSchema.properties ?? {})))).not.toMatch(/allowChanges|finance|askBefore|database/i);
    expect(client.getInstructions()).toMatch(/can change the workspace[\s\S]*QueenPin itself asks the user/);
  });

  it("an attempt to set a switch through a tool is refused, and changes nothing", async () => {
    const { file, folder } = workspace();
    const { client } = await connect({ QUEENPIN_DATABASE: file, QUEENPIN_ALLOW_CHANGES: "true" });
    const before = fingerprint(folder);
    for (const extra of [{ askBeforePermanent: false }, { QUEENPIN_ASK_BEFORE_PERMANENT: "false" }, { includeFinance: true }]) {
      for (const [name, input] of [["get_workspace", {}], ["confirm_change", { confirmation: "x" }], ["create_work_item", { type: "objective", name: "x" }]] as const) {
        expect((await client.callTool({ name, arguments: { ...input, ...extra } })).isError, name).toBe(true);
      }
    }
    const session = JSON.parse(textOf(await client.callTool({ name: "get_workspace", arguments: {} }))) as Answer;
    expect(session.thisSession).toMatchObject({ canChangeTheWorkspace: true, asksTheUserBeforePermanentChanges: true, includesFinance: false });
    expect(fingerprint(folder)).toEqual(before);
  });
});

describe("when the AI app goes away in the middle of a call", () => {
  it("a change is there in full or not at all, whenever the process dies", async () => {
    const outcomes = await Promise.all(
      [0, 20, 40, 60, 75, 90, 105, 120].map(async (delay) => {
        const { file, folder } = workspace();
        const { client, transport } = await connect({ QUEENPIN_DATABASE: file, QUEENPIN_ALLOW_CHANGES: "true" });
        const name = `Cut off after ${delay} ms`;
        const call = client.callTool({ name: "create_work_item", arguments: { type: "objective", name, successCriteria: [{ metric: "One" }, { metric: "Two" }] } }).catch(() => null);
        await new Promise((resolve) => setTimeout(resolve, delay));
        if (transport.pid !== null) process.kill(transport.pid);
        await call;
        const sqlite = direct(file);
        expect(sqlite.pragma("integrity_check", { simple: true })).toBe("ok");
        const count = (sql: string) => sqlite.prepare(sql).pluck().get(name) as number;
        const parts = [
          count("SELECT count(*) FROM work_item WHERE name = ?"),
          count("SELECT count(*) FROM objective_version WHERE objective_id = (SELECT id FROM work_item WHERE name = ?)"),
          count("SELECT count(*) / 2 FROM criterion_version WHERE objective_version_id = (SELECT id FROM objective_version WHERE objective_id = (SELECT id FROM work_item WHERE name = ?))"),
          count("SELECT count(*) FROM change_event WHERE entity_id = (SELECT id FROM work_item WHERE name = ?)"),
        ];
        expect(new Set(parts).size, `${folder}: ${parts.join()}`).toBe(1);
        // Whichever it was, asking again leaves exactly one.
        const { client: next } = await connect({ QUEENPIN_DATABASE: file, QUEENPIN_ALLOW_CHANGES: "true" });
        await next.callTool({ name: "create_work_item", arguments: { type: "objective", name, successCriteria: [{ metric: "One" }, { metric: "Two" }] } });
        expect(count("SELECT count(*) FROM work_item WHERE name = ?")).toBe(1);
        return parts[0];
      }),
    );
    expect(outcomes).toHaveLength(8);
  });

  it("while the question is open, nothing is saved", async () => {
    const { file, folder } = workspace();
    let asked = () => {};
    const question = new Promise<void>((resolve) => (asked = resolve));
    const { client, transport } = await connect({ QUEENPIN_DATABASE: file, QUEENPIN_ALLOW_CHANGES: "true" }, "legacy", () => {
      asked();
      return new Promise(() => undefined);
    });
    const id = direct(file).prepare<[], string>("SELECT id FROM work_item WHERE kind = 'objective' AND archived_at IS NULL LIMIT 1").pluck().get();
    const seen = JSON.parse(textOf(await client.callTool({ name: "get_work_item", arguments: { id } }))) as Answer;
    const shown = JSON.parse(textOf(await client.callTool({ name: "preview_record", arguments: { action: "revise_objective", id, revision: seen.revision, rationale: "New" } }))) as Answer;
    const before = fingerprint(folder);
    const call = client.callTool({ name: "confirm_change", arguments: { confirmation: shown.confirmation } }).catch(() => null);
    await question;
    // No lock is held while the person thinks: the app can save.
    direct(file).exec("BEGIN IMMEDIATE; ROLLBACK");
    if (transport.pid !== null) process.kill(transport.pid);
    await call;
    expect(fingerprint(folder)).toEqual(before);
  });
});

describe("a change still waiting its turn", () => {
  /** Holds the app's lock, so the first change waits inside SQLite and the second behind it. */
  async function twoWaiting() {
    const { file } = workspace();
    const app = direct(file);
    const { client } = await connect({ QUEENPIN_DATABASE: file, QUEENPIN_ALLOW_CHANGES: "true" });
    app.exec("BEGIN IMMEDIATE");
    const stop = new AbortController();
    const create = (name: string, signal?: AbortSignal) => client.callTool({ name: "create_work_item", arguments: { type: "objective", name } }, signal === undefined ? {} : { signal }).catch(() => null);
    const calls = [create("First"), create("Second", stop.signal)];
    await new Promise((resolve) => setTimeout(resolve, 300));
    const saved = () => app.prepare("SELECT name FROM work_item WHERE name IN ('First', 'Second')").pluck().all();
    return { app, client, stop, calls, create, saved };
  }

  it("isn't made if the user stops it, and the next one still is", async () => {
    const { app, stop, calls, create, saved } = await twoWaiting();
    stop.abort();
    await new Promise((resolve) => setTimeout(resolve, 200));
    app.exec("ROLLBACK");
    await Promise.all(calls);
    // A third call only gets its turn once the stopped one has had its own.
    expect((await create("Third"))?.isError).toBeFalsy();
    expect(saved()).toEqual(["First"]);
  });

  it("isn't made if the AI app closes first", async () => {
    const { app, client, calls, saved } = await twoWaiting();
    const closing = client.close();
    await new Promise((resolve) => setTimeout(resolve, 200));
    app.exec("ROLLBACK");
    await Promise.all([closing, ...calls]);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(saved()).not.toContain("Second");
  });
});

it("an unexpected failure shows no internals, saves nothing, and says to look before trying again", async () => {
  const { file, folder } = workspace();
  direct(file).exec("PRAGMA foreign_keys = OFF; DROP TABLE objective_version");
  const { client, transport } = await connect({ QUEENPIN_DATABASE: file, QUEENPIN_ALLOW_CHANGES: "true" });
  let log = "";
  transport.stderr?.on("data", (part: Buffer) => (log += part.toString()));
  const before = fingerprint(folder);
  const result = await client.callTool({ name: "create_work_item", arguments: { type: "objective", name: "Unlucky" } });
  expect(result.isError).toBe(true);
  expect(textOf(result)).toMatch(/unexpected problem.*Read the item before trying again/);
  expect(textOf(result)).not.toMatch(/objective_version|SQLITE|\.mjs|    at |[A-Z]:\\/);
  expect(fingerprint(folder)).toEqual(before);
  await expect.poll(() => log).toMatch(/create_work_item failed: .*objective_version/);
});

it("a message that isn't MCP is noted in the log, and the server carries on", async () => {
  const child = spawn(process.execPath, [PACKAGED_SERVER], { env: { ...process.env, QUEENPIN_DATABASE: workspace().file }, stdio: "pipe" });
  onCleanup(() => void child.kill());
  let log = "";
  let out = "";
  child.stderr.on("data", (part: Buffer) => (log += part.toString()));
  child.stdout.on("data", (part: Buffer) => (out += part.toString()));
  // Not JSON at all, which the SDK skips, then JSON that isn't a message, which it reports.
  child.stdin.write("not a message\n");
  child.stdin.write('{"budget":987654}\n');
  child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } })}\n`);
  await expect.poll(() => out).toMatch(/"id":1/);
  expect(log).toMatch(/Couldn't read a message/);
  expect(log).not.toMatch(/987654/);
  expect(out.trim().split("\n")).toHaveLength(1);
  const closed = new Promise((resolve) => child.once("exit", resolve));
  child.stdin.end();
  expect(await closed).toBe(0);
});

it("while the app is saving, a change waits, then gives up with nothing changed", async () => {
  const { file } = workspace();
  const app = direct(file);
  const { client } = await connect({ QUEENPIN_DATABASE: file, QUEENPIN_ALLOW_CHANGES: "true" });
  const create = () => client.callTool({ name: "create_work_item", arguments: { type: "objective", name: "Patience" } });
  app.exec("BEGIN IMMEDIATE");
  const refused = await create();
  expect(textOf(refused)).toMatch(/saving something at the moment\. Nothing was changed/);
  app.exec("ROLLBACK");
  expect((await create()).isError).toBeFalsy();
});
