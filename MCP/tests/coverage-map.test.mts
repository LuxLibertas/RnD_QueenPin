// Fails when the app gains, loses or renames an action and the coverage map doesn't say so.
import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { changeToolsFor, readToolsFor } from "../src/tools/index.mts";
import { REPO } from "./helpers.mts";

function appActions(): string[] {
  const app = path.join(REPO, "src", "app");
  const files = fs.readdirSync(app, { recursive: true, encoding: "utf8" }).filter((name) => /\.tsx?$/.test(name)).map((name) => fs.readFileSync(path.join(app, name), "utf8"));
  return files
    .filter((code) => /^\s*["']use server["'];/m.test(code))
    .flatMap((code) => [...code.matchAll(/export async function (\w+)/g)].map((match) => String(match[1])))
    .map((name) => name.replace(/Action$/, ""))
    .sort();
}

it("the coverage map lists every action in the app, once", () => {
  const map = fs.readFileSync(path.join(REPO, "MCP", "docs", "coverage-map.md"), "utf8");
  const changes = map.slice(map.indexOf("## What a person can change"), map.indexOf("## What can't be offered"));
  const listed = [...changes.matchAll(/^\| (\w+)(?: £)? \| /gm)].map((match) => String(match[1])).filter((name) => name !== "Action").sort();
  expect(listed).toEqual(appActions());
  expect(listed).toHaveLength(84);
});

it("every screen in the coverage map has a tool that exists, and every tool is in the map and the package", () => {
  const map = fs.readFileSync(path.join(REPO, "MCP", "docs", "coverage-map.md"), "utf8");
  const rows = map.slice(map.indexOf("## What a person can see"), map.indexOf("## What a person can change")).split("\n").filter((line) => line.startsWith("| ")).slice(1);
  const offered = readToolsFor({ includeFinance: true }).map((tool) => tool.name);
  const named = rows.flatMap((row) => {
    const lastCell = row.split(" | ").at(-1) ?? "";
    const tools = [...lastCell.matchAll(/`(\w+)`/g)].map((match) => String(match[1]));
    if (!lastCell.startsWith("Resource:")) expect(tools, row).not.toEqual([]);
    return tools;
  });
  expect(rows.length).toBeGreaterThan(40);
  // The JSON export is a page in the app, and writes a file, so it sits with the tools that change something.
  expect([...new Set(named)].filter((name) => name !== "workspace_action").sort()).toEqual([...offered].sort());

  const manifest = JSON.parse(fs.readFileSync(path.join(REPO, "MCP", "packaging", "manifest.json"), "utf8")) as { tools: { name: string }[] };
  expect(manifest.tools.map((tool) => tool.name)).toEqual([...offered, ...changeToolsFor({ allowChanges: true, includeFinance: true }).map((tool) => tool.name)]);
});

it("every change in the map is done or says why not, and every tool that changes something is in it", () => {
  const map = fs.readFileSync(path.join(REPO, "MCP", "docs", "coverage-map.md"), "utf8");
  const rows = map.slice(map.indexOf("## What a person can change"), map.indexOf("## What can't be offered")).split("\n").filter((line) => line.startsWith("| "));
  const done = rows.filter((row) => /\*\*Done\*\*/.test(row));
  const named = done.flatMap((row) => [...row.matchAll(/`(\w+)`/g)].map((match) => String(match[1])));
  const offered = changeToolsFor({ allowChanges: true, includeFinance: true }).map((tool) => tool.name);
  // Every two-step change is finished by the same tool, so the map mentions it once, above the tables.
  expect(offered.filter((name) => name !== "confirm_change" && !named.includes(name))).toEqual([]);
  expect(named.filter((name) => name.includes("_") && !offered.includes(name))).toEqual([]);
  const statusless = rows.filter((row) => !done.includes(row) && !/\*\*Not offered\*\*|Not a separate tool/.test(row) && !/^\| (Action|---)/.test(row) && !row.startsWith("|---"));
  expect(statusless.map((row) => row.split(" | ")[0]?.slice(2).replace(" £", "")).sort()).toEqual([]);
});
