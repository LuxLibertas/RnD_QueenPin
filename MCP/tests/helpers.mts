import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, expect, inject } from "vitest";
import type { Sqlite } from "@/server/db/client";
import type { ExtensionConfig } from "../src/config.mts";
import { Previews } from "../src/previews.mts";
import { readWorkspace } from "../src/reads.mts";
import { revisionOf, type RecordKind } from "../src/revision.mts";
import { Question, type Person, type PersonsReply } from "../src/tools/change-tool.mts";
import { changeToolsFor, readToolsFor } from "../src/tools/index.mts";
import { runTool } from "../src/tools/shared.mts";
import type { WorkspaceLocation } from "../src/workspace.mts";
import type { Template } from "./global-setup.mts";
import { changesSince, everyRow } from "./rows.mts";

export const REPO = path.resolve(import.meta.dirname, "../..");
export const MIGRATIONS = path.join(REPO, "migrations");
/** What a user receives, made by npm run package. */
export const PACKAGED_SERVER = path.join(REPO, "MCP", "release", "rnd-queenpin-mcp", "server", "index.mjs");

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()?.();
});

export function onCleanup(work: () => void | Promise<void>): void {
  cleanups.push(work);
}

export function tempFolder(): string {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "queenpin-mcp-"));
  onCleanup(() => fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return folder;
}

export interface TestWorkspace {
  folder: string;
  file: string;
  location: WorkspaceLocation;
}

export function workspace(template: Template = "demo"): TestWorkspace {
  const folder = tempFolder();
  const file = path.join(folder, "rnd.sqlite");
  fs.copyFileSync(inject("templates")[template], file);
  return { folder, file, location: { databasePath: file, migrationsDir: MIGRATIONS } };
}

/** A plain connection for setting up and checking, never used by the extension's own code. */
export function direct(file: string): Sqlite {
  if (path.resolve(file).startsWith(path.join(REPO, "data"))) throw new Error("Tests never open the real data folder");
  const sqlite = new Database(file);
  onCleanup(() => {
    if (sqlite.open) sqlite.close();
  });
  return sqlite;
}

/** Runs one of the app's own command-line scripts on a test database, such as export or restore. */
export function appScript(name: "export" | "import" | "restore", argument: string, databasePath: string): void {
  if (path.resolve(databasePath).startsWith(path.join(REPO, "data"))) throw new Error("Tests never open the real data folder");
  execFileSync(process.execPath, [path.join(REPO, "node_modules", "tsx", "dist", "cli.mjs"), path.join("scripts", `${name}.ts`), argument], { cwd: REPO, env: { ...process.env, RND_DB_PATH: databasePath }, stdio: "pipe" });
}

/** Every file in a folder with its contents' hash, to show that nothing was created or changed. */
export function fingerprint(folder: string): Record<string, string> {
  const files = fs.readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((name) => fs.statSync(path.join(folder, name)).isFile());
  return Object.fromEntries(files.sort().map((name) => [name, createHash("sha256").update(fs.readFileSync(path.join(folder, name))).digest("hex")]));
}

/** Results are loosely typed, as an agent sees them. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Answer = any;

export interface Agent {
  read: (name: string, input?: Record<string, unknown>) => Promise<Answer>;
  /** Calls a tool that changes something. If it asks the person, they answer as told, and the tool is called again. */
  act: (name: string, input: Record<string, unknown>) => Promise<Answer>;
  /** Every question put to the person. */
  questions: string[];
}

/** An agent in a session that allows changes. `person` is how the user answers, or null for an AI app that can't ask. */
export function agentOn(location: WorkspaceLocation, { ask = false, person = null, includeFinance = true }: { ask?: boolean; person?: PersonsReply | null; includeFinance?: boolean } = {}): Agent {
  const config = { databasePath: location.databasePath, includeFinance, allowChanges: true, askBeforePermanent: ask } satisfies ExtensionConfig;
  const context = { config, location, log: () => undefined, previews: new Previews() };
  const questions: string[] = [];
  return {
    questions,
    read: async (name, input = {}) => {
      const tool = readToolsFor(config).find((candidate) => candidate.name === name);
      if (tool === undefined) throw new Error(`No tool is called ${name}`);
      return JSON.parse(JSON.stringify(await readWorkspace(location, () => runTool(tool, config, input))));
    },
    act: async (name, input) => {
      const tool = changeToolsFor(config).find((candidate) => candidate.name === name);
      if (tool === undefined) throw new Error(`No tool is called ${name}`);
      const answered: Record<string, PersonsReply> = {};
      const reachable: Person = { canBeAsked: person !== null, replyTo: (question) => answered[question] ?? null };
      let answer = await tool.run(context, input, reachable);
      if (answer instanceof Question) {
        questions.push(answer.text);
        if (person !== null) answered[answer.name] = person;
        answer = await tool.run(context, input, reachable);
      }
      return JSON.parse(JSON.stringify(answer));
    },
  };
}

/** Calls a tool the way the server does, without the protocol around it. Results are loosely typed, as an agent sees them. */
export async function call<Result = Record<string, unknown>>(location: WorkspaceLocation, name: string, input: Record<string, unknown> = {}, includeFinance = true): Promise<Result & { asOf: string; withheld?: string }> {
  const config = { includeFinance, allowChanges: false, askBeforePermanent: true };
  const tool = readToolsFor(config).find((candidate) => candidate.name === name);
  if (tool === undefined) throw new Error(`No tool is called ${name}`);
  const answer = await readWorkspace(location, () => runTool(tool, config, input));
  return JSON.parse(JSON.stringify(answer)) as Result & { asOf: string; withheld?: string };
}

/** A workspace, an agent that may change it, and the ways to look at what it did. */
export function changing(template: Template = "demo", options: Parameters<typeof agentOn>[1] = {}) {
  const place = workspace(template);
  const sqlite = direct(place.file);
  const agent = agentOn(place.location, options);
  const idOf = (sql: string) => sqlite.prepare<[], string>(sql).pluck().get() as string;
  const revision = (kind: RecordKind, id: string) => revisionOf(sqlite, kind, id) as string;
  /** The history entries added since the workspace was made. */
  const start = sqlite.prepare("SELECT max(rowid) FROM change_event").pluck().get() ?? 0;
  const added = () => sqlite.prepare<unknown[], string>("SELECT summary FROM change_event WHERE rowid > ? ORDER BY rowid").pluck().all(start);
  /** Who made them. */
  const madeBy = () => sqlite.prepare<unknown[], string>("SELECT DISTINCT origin FROM change_event WHERE rowid > ?").pluck().all(start);
  /** Makes a change and gives the answer with the records it touched. */
  const act = async (name: string, input: Record<string, unknown>): Promise<{ answer: Answer; changes: Record<string, unknown>[] }> => {
    const before = everyRow(sqlite);
    const answer = await agent.act(name, input);
    return { answer, changes: changesSince(before, sqlite) };
  };
  /** Runs something that must be refused, and shows that no file changed. */
  const refused = async (name: string, input: Record<string, unknown>, message: RegExp) => {
    const before = fingerprint(place.folder);
    await expect(agent.act(name, input), JSON.stringify(input)).rejects.toThrow(message);
    expect(fingerprint(place.folder)).toEqual(before);
  };
  return { ...place, sqlite, agent, idOf, revision, added, madeBy, act, refused };
}
