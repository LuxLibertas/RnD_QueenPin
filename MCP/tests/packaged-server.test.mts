// The package as a user receives it, started as its own process by the official client, from an unrelated folder.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Client } from "@modelcontextprotocol/client";
import { describe, expect, it } from "vitest";
import { REFERENCE, REFERENCE_URI } from "../src/reference.mts";
import { connect } from "./connect.mts";
import { direct, PACKAGED_SERVER, REPO, tempFolder, workspace } from "./helpers.mts";

const callOverview = (client: Client) => client.callTool({ name: "portfolio_overview", arguments: {} });

describe("the packaged server", () => {
  it("says how to use it, and offers the reference", async () => {
    const { client } = await connect({ QUEENPIN_DATABASE: workspace().file });
    expect(client.getInstructions()).toMatch(/Start with portfolio_overview[\s\S]*Finance is off/);
    expect((await client.listResources()).resources.map((resource) => resource.uri)).toEqual([REFERENCE_URI]);
    expect((await client.readResource({ uri: REFERENCE_URI })).contents).toEqual([expect.objectContaining({ text: REFERENCE })]);
  });

  it("refuses a wrong question with advice, and no internals", async () => {
    const { client } = await connect({ QUEENPIN_DATABASE: workspace().file });
    const wrong = async (name: string, input: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: input });
      expect(result.isError).toBe(true);
      const text = JSON.stringify(result.content);
      expect(text).not.toMatch(/\.mjs|\.mts|node_modules|    at |[A-Z]:\\/);
      return text;
    };
    expect(await wrong("get_work_item", { id: "nope" })).toMatch(/Use find_items/);
    expect(await wrong("get_changes", { since: "yesterday" })).toMatch(/must be a date/);
    expect(await wrong("list_attention", { nonsense: true })).toMatch(/nonsense/);
    expect(await wrong("get_resources", { view: "everything" })).toMatch(/people_ahead/);
    // With finance off, asking for the finance tool anyway gets nowhere.
    await expect(client.callTool({ name: "get_finance", arguments: {} }).then((result) => (result.isError === true ? Promise.reject(new Error(JSON.stringify(result.content))) : result))).rejects.toThrow(/get_finance/);
  });

  it("works while another program has the database open", async () => {
    const { file } = workspace();
    const app = direct(file);
    app.prepare("SELECT count(*) FROM work_item").get();
    const { client } = await connect({ QUEENPIN_DATABASE: file });
    expect((await callOverview(client)).isError).toBeFalsy();
  });

  it("starts with a wrong path, explains it to the agent, and creates nothing", async () => {
    const folder = tempFolder();
    const { client } = await connect({ QUEENPIN_DATABASE: path.join(folder, "rnd.sqlite") });
    const result = await callOverview(client);
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toMatch(/no database at the configured path/);
    expect(JSON.stringify(result.content)).not.toContain(path.basename(folder));
    expect(fs.readdirSync(folder)).toEqual([]);
  });

  it("refuses to start when a switch is misspelt", () => {
    const run = () => execFileSync(process.execPath, [PACKAGED_SERVER], { env: { ...process.env, QUEENPIN_INCLUDE_FINANCE: "yes" }, stdio: "pipe", encoding: "utf8" });
    expect(run).toThrow(/QUEENPIN_INCLUDE_FINANCE must be/);
  });

  it("comes with its instructions, and the licence of everything built into it", () => {
    const inPackage = (name: string) => fs.readFileSync(path.join(PACKAGED_SERVER, "..", "..", name), "utf8");
    expect(inPackage("README.md")).toBe(fs.readFileSync(path.join(REPO, "MCP", "README.md"), "utf8"));
    expect(inPackage("LICENSE")).toMatch(/MIT/);
    expect(inPackage("node_modules/better-sqlite3/LICENSE")).toMatch(/MIT/);
    const notices = inPackage("THIRD-PARTY-LICENCES.txt");
    const named = [...notices.matchAll(/^={80}\n(\S+)@\d\S*\n={80}\n\n\S/gm)].map(([, name]) => name);
    const direct = Object.keys((JSON.parse(fs.readFileSync(path.join(REPO, "MCP", "package.json"), "utf8")) as { dependencies: object }).dependencies).filter((name) => name !== "better-sqlite3");
    expect(named).toEqual(expect.arrayContaining([...direct, "ajv", "ajv-formats", "content-type", "fast-deep-equal", "fast-uri", "json-schema-traverse"]));
  });

  it("contains no way to reach the network", () => {
    const code = fs.readFileSync(PACKAGED_SERVER, "utf8");
    expect(code).not.toMatch(/(from|require\(|import\()\s*["'](node:)?(https?|http2|net|tls|dgram|dns)["']/);
    expect(code).not.toMatch(/\bfetch\(|new WebSocket|XMLHttpRequest/);
  });
});
