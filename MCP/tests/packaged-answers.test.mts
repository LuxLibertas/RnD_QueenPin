// Every call, made to the packaged server by the official client, against the same call made to the source.
import fs from "node:fs";
import { expect, it } from "vitest";
import { readToolsFor } from "../src/tools/index.mts";
import { connect } from "./connect.mts";
import { everyCall } from "./every-call.mts";
import { call, direct, fingerprint, workspace } from "./helpers.mts";

it.each([
  ["legacy", false],
  ["auto", true],
] as const)("the packaged server offers its tools and answers every call as the source does (%s protocol, finance %s)", async (mode, withFinance) => {
  const { file, location, folder } = workspace("awkward");
  const before = fingerprint(folder);
  const { client, cwd } = await connect({ QUEENPIN_DATABASE: file, QUEENPIN_INCLUDE_FINANCE: String(withFinance) }, mode);

  const { tools } = await client.listTools();
  expect(tools.map((tool) => tool.name)).toEqual(readToolsFor({ includeFinance: withFinance }).map((tool) => tool.name));
  for (const tool of tools) {
    expect(tool.annotations, tool.name).toMatchObject({ readOnlyHint: true, openWorldHint: false });
    expect(tool.inputSchema, tool.name).toMatchObject({ type: "object", additionalProperties: false });
    expect(tool.description?.length, tool.name).toBeGreaterThan(60);
    // Some AI apps reject a tool whose schema gives one field several types.
    expect(JSON.stringify([tool.inputSchema, tool.outputSchema]), tool.name).not.toMatch(/"type":\[/);
  }

  const called = new Set<string>();
  for (const { name, input } of everyCall(direct(file), { withFinance })) {
    const result = await client.callTool({ name, arguments: input });
    const label = `${name} ${JSON.stringify(input)}`;
    expect(result.isError, label).toBeFalsy();
    const [content] = result.content;
    const answer: unknown = JSON.parse(content?.type === "text" ? content.text : "null");
    expect(answer, label).toEqual(await call(location, name, input, withFinance));
    expect(result.structuredContent, label).toEqual(answer);
    called.add(name);
  }
  expect([...called].sort()).toEqual(tools.map((tool) => tool.name).sort());

  await client.close();
  expect(fingerprint(folder)).toEqual(before);
  expect(fs.readdirSync(cwd)).toEqual([]);
});
