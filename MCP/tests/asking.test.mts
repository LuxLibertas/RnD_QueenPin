// What a tool does with a question it can't answer, and proof that none of them can write.
import { describe, expect, it } from "vitest";
import { getConnection } from "@/server/db/client";
import { readWorkspace } from "../src/reads.mts";
import { readToolsFor } from "../src/tools/index.mts";
import { call, direct, fingerprint, workspace } from "./helpers.mts";

describe("read-only", () => {
  it("the connection tools use can't write, whatever runs on it", async () => {
    const { location, file, folder } = workspace();
    const before = fingerprint(folder);
    for (const sql of ["UPDATE person SET name = 'x'", "DELETE FROM unavailability", "CREATE TABLE x (y)", "PRAGMA user_version = 5"]) {
      await expect(readWorkspace(location, () => getConnection().sqlite.exec(sql)), sql).rejects.toThrow(/readonly/);
    }
    // Lifting the pragma isn't enough: the file itself is open for reading only.
    await expect(readWorkspace(location, () => getConnection().sqlite.exec("PRAGMA query_only = OFF; UPDATE person SET name = 'x'"))).rejects.toThrow(/readonly/);
    expect(fingerprint(folder)).toEqual(before);
    expect(direct(file).prepare("SELECT count(*) FROM person WHERE name = 'x'").pluck().get()).toBe(0);
  });
});

describe("asking wrongly", () => {
  const input = (name: string, given: Record<string, unknown>) => call(workspace().location, name, given);

  it("an unknown id says how to find the right one", async () => {
    await expect(input("get_work_item", { id: "nope" })).rejects.toThrow("There is no objective or project with that id. Use find_items to look up ids by name.");
    await expect(input("get_scenario", { id: "nope" })).rejects.toThrow(/Call get_scenario without an id/);
    await expect(input("analyse_dependencies", { view: "slip" })).rejects.toThrow(/needs itemId/);
  });

  it.each([
    ["get_resources", { personId: "nope" }],
    ["get_resources", { view: "work", workItemId: "nope" }],
    ["get_register", { register: "risks", workItemId: "nope" }],
    ["get_register", { register: "evidence", workItemId: "nope" }],
    ["get_changes", { itemId: "nope" }],
    ["get_trends", { view: "work", workItemId: "nope" }],
    ["list_milestones_and_gates", { workItemId: "nope" }],
    ["list_milestones_and_gates", { ownerId: "nope" }],
    ["analyse_dependencies", { itemId: "nope" }],
    ["analyse_dependencies", { view: "links", itemId: "nope" }],
    ["find_items", { ownerId: "nope" }],
    ["get_finance", { id: "nope" }],
  ])("%s refuses an unknown id in %j, because an empty list would read as \"there are none\"", async (name, given) => {
    await expect(input(name, given)).rejects.toThrow(/There is no .+ with that id/);
  });

  it("a filter on an archived item is refused where archived items never appear, and works where they do", async () => {
    const { location, file } = workspace("awkward");
    const id = direct(file).prepare<[], string>("SELECT id FROM work_item WHERE archived_at IS NOT NULL LIMIT 1").pluck().get();
    await expect(call(location, "list_milestones_and_gates", { filter: "all", workItemId: id })).rejects.toThrow(/is archived, and this covers only what isn't.*get_work_item/);
    await expect(call(location, "get_resources", { view: "work", workItemId: id })).rejects.toThrow(/is archived/);
    expect((await call<{ total: number }>(location, "get_changes", { since: "2020-01-01", itemId: id })).total).toBeGreaterThan(0);
  });

  it("an id alone picks the view it belongs to, and is never ignored", async () => {
    const { location, file } = workspace();
    const work = direct(file).prepare<[], string>("SELECT id FROM work_item WHERE name = 'mRNA lead molecule'").pluck().get();
    const person = direct(file).prepare<[], string>("SELECT id FROM person LIMIT 1").pluck().get();
    expect(await call(location, "get_finance", { id: work })).toEqual(await call(location, "get_finance", { view: "work_item", id: work }));
    expect(await call(location, "get_finance", { id: person })).toEqual(await call(location, "get_finance", { view: "rates", id: person }));
    expect(await call(location, "get_finance")).toMatchObject({ view: "portfolio" });
    expect(await call(location, "get_trends", { workItemId: work })).toEqual(await call(location, "get_trends", { view: "work", workItemId: work }));
    await expect(call(location, "get_finance", { view: "portfolio", id: work })).rejects.toThrow(/covers all current work/);
    await expect(call(location, "get_finance", { view: "work_item" })).rejects.toThrow(/needs id/);
    await expect(call(location, "get_trends", { view: "portfolio", workItemId: work })).rejects.toThrow(/covers the whole portfolio/);
    await expect(call(location, "get_register", { register: "decisions", riskState: "closed" })).rejects.toThrow(/riskState applies only to the risks register/);
  });

  it("work_ahead for a person holds only the work they're on", async () => {
    const { location, file } = workspace();
    const personId = direct(file).prepare<[], string>("SELECT id FROM person WHERE name = 'Farid Nasser'").pluck().get();
    type Rows = { items: { id: string; work: { id: string }[] }[] };
    const own = (await call<Rows>(location, "get_resources", { view: "people_ahead", personId })).items[0]?.work.map((row) => row.id).sort();
    const listed = (await call<Rows>(location, "get_resources", { view: "work_ahead", personId, limit: 100 })).items.map((row) => row.id).sort();
    expect(own?.length).toBeGreaterThan(0);
    expect(listed).toEqual(own);
  });

  it("where decisions pile up says that it covers the whole portfolio, whatever the filter", async () => {
    const { location, file } = workspace();
    const workItemId = direct(file).prepare<[], string>("SELECT id FROM work_item WHERE name = 'mRNA lead molecule'").pluck().get();
    const whole = await call(location, "list_milestones_and_gates");
    expect((await call(location, "list_milestones_and_gates", { workItemId })).decisionCongestion).toEqual(whole.decisionCongestion);
    expect(whole.decisionCongestion).toMatchObject({ covers: expect.stringMatching(/whole portfolio/) });
  });

  it("an id of the wrong kind says what it is and which tool reads it", async () => {
    const { location, file } = workspace();
    const gate = direct(file).prepare<[], { id: string; name: string }>("SELECT id, name FROM gate LIMIT 1").get();
    await expect(call(location, "get_work_item", { id: gate?.id })).rejects.toThrow(`There is no objective or project with that id. It belongs to the gate "${gate?.name}". To read it, use get_milestone_or_gate.`);
  });

  it("a search that finds nothing says what it covered, and only then", async () => {
    const everything = await input("find_items", { query: "zzz" });
    expect(everything).toMatchObject({ total: 0, note: expect.stringMatching(/archived ones included.*get_register/) });
    const filtered = await input("find_items", { query: "zzz", types: ["person"] });
    expect(filtered).toMatchObject({ total: 0, note: expect.stringMatching(/only what your filters allow/) });
    expect(await input("find_items", { query: "gate" })).not.toHaveProperty("note");
  });

  it("a finished item can't be asked to slip", async () => {
    const { location, file } = workspace();
    const id = direct(file).prepare<[], string>("SELECT id FROM milestone WHERE status = 'completed' LIMIT 1").pluck().get();
    await expect(call(location, "analyse_dependencies", { view: "slip", itemId: id })).rejects.toThrow(/has finished, so it can't slip/);
  });

  it.each(["yesterday", "2026-02-30", "30/12/2026", "2026-12-30 25:00"])("%s isn't a date", async (since) => {
    await expect(input("get_changes", { since })).rejects.toThrow(/"since" must be a date/);
  });

  it("arguments a tool doesn't have, and values it can't take, are refused rather than ignored", async () => {
    const { location } = workspace();
    for (const tool of readToolsFor({ includeFinance: true })) {
      expect(tool.input.safeParse({ id: "x", register: "risks", madeUp: 1 }).success, tool.name).toBe(false);
    }
    await expect(call(location, "list_attention", { limit: 5000 })).rejects.toThrow();
    await expect(call(location, "get_resources", { view: "everything" })).rejects.toThrow();
  });
});
