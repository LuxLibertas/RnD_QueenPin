// People and their time, archiving any kind of record, and what holds for every change tool at once.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { addDays, addMonths, localCalendarDate, startOfMonth } from "@/domain/calendar-date";
import { DEFAULT_SETTINGS } from "@/domain/settings";
import { saveSettings } from "@/server/services/settings";
import { createDatabase } from "../../src/server/db/client";
import { RECORD_KINDS, type RecordKind } from "../src/revision.mts";
import { archivableKinds } from "../src/tools/archive-item.mts";
import { changeToolsFor } from "../src/tools/index.mts";
import { PLANTED_AMOUNTS, PLANTED_LINES, TYPED_AMOUNT } from "./awkward.mts";
import { appScript, changing, workspace } from "./helpers.mts";

const TODAY = localCalendarDate(new Date());
const day = (offset: number) => addDays(TODAY, offset);

describe("people", () => {
  it("are added and changed, with one spelling for each skill and capacity in the unit given", async () => {
    // This workspace shows hours, at 37.5 a week, so a mix-up of units would show.
    const { act, refused, idOf, sqlite } = changing("awkward");
    const { answer: created, changes } = await act("save_person", { name: "New Starter", role: "Scientist", capacity: 80, capacityUnit: "fte_percent", addSkills: ["rare SKILL", "Pipetting"] });
    expect(changes.filter((change) => change.added === "person")).toMatchObject([{ name: "New Starter", capacity_mfte: 800 }]);
    expect(created.skills).toEqual(["Pipetting", "Rare skill"]);
    expect(created.capacity).toBe("80% FTE (30 h/week)");
    expect(sqlite.prepare("SELECT count(*) FROM skill WHERE lower(name) = 'rare skill'").pluck().get()).toBe(1);

    const edited = await act("save_person", { id: created.id, revision: created.revision, capacity: 18.75, capacityUnit: "hours_per_week", removeSkills: ["pipetting"], addSkills: ["Assays"] });
    expect(edited.changes.filter((change) => change.changed === "person")).toEqual([{ changed: "person", id: created.id, capacity_mfte: 500 }]);
    expect(edited.answer.changed).toEqual([
      { field: "capacity", before: "80% FTE (30 h/week)", after: "50% FTE (18.8 h/week)" },
      { field: "skills", before: ["Pipetting", "Rare skill"], after: ["Assays", "Rare skill"] },
    ]);
    const leave = { kind: "leave", from: "2031-07-01", to: "2031-07-14" };
    const away = await act("save_person", { id: created.id, revision: edited.answer.revision, addUnavailability: leave });
    expect(away.changes).toMatchObject([{ added: "unavailability", person_id: created.id, start_date: "2031-07-01", end_date: "2031-07-14", capacity_lost_permille: 1000 }]);

    const seen = { id: created.id, revision: away.answer.revision };
    await refused("save_person", { ...seen, addUnavailability: leave }, /already has this period/);
    await refused("save_person", { ...seen, addUnavailability: { kind: "leave", from: "2031-08-10", to: "2031-08-01" } }, /Check that dates are in order/);
    await refused("save_person", { ...seen, capacity: 50 }, /go together/);
    await refused("save_person", { ...seen, addSkills: ["Chemistry, Physics"] }, /has a comma/);
    await refused("save_person", { ...seen, removeSkills: ["Juggling"] }, /doesn't have the skill "Juggling"/);
    await refused("save_person", { name: "new starter" }, /already a person called/);
    await refused("save_person", { id: idOf("SELECT id FROM person WHERE archived_at IS NOT NULL LIMIT 1"), revision: "x", role: "y" }, /has changed since|is archived/);
  });
});

describe("time planned, needed and spent", () => {
  function setUp(template: "demo" | "awkward" = "demo") {
    const all = changing(template);
    const work = all.idOf(`SELECT id FROM work_item WHERE kind = 'project' AND archived_at IS NULL AND status = 'active' ORDER BY id LIMIT 1`);
    /** Someone with nothing on this work, so that every row that appears is ours. */
    const person = all.idOf(`SELECT id FROM person p WHERE archived_at IS NULL AND NOT EXISTS (SELECT 1 FROM allocation WHERE person_id = p.id AND work_item_id = '${work}') ORDER BY id LIMIT 1`);
    const rows = (table = "allocation") => all.sqlite.prepare(`SELECT start_date AS s, end_date AS e, mfte FROM ${table} WHERE work_item_id = ? ${table === "allocation" ? `AND person_id = '${person}' AND scenario_id IS NULL` : "AND skill_id IS NULL"} ORDER BY start_date`).all(work);
    const plan = (input: object) => all.act("set_capacity", { what: "allocation", personId: person, workItemId: work, revision: all.revision("person", person), unit: "fte_percent", ...input });
    const refusedPlan = (input: object, message: RegExp) => all.refused("set_capacity", { what: "allocation", personId: person, workItemId: work, revision: all.revision("person", person), unit: "fte_percent", amount: 10, ...input }, message);
    return { ...all, work, person, rows, plan, refusedPlan };
  }

  it("an allocation is set from today, then for a period inside it, and the rest carries on", async () => {
    const { plan, rows, refusedPlan, idOf, refused, revision, person } = setUp();
    const first = await plan({ amount: 40 });
    expect(rows()).toEqual([{ s: TODAY, e: null, mfte: 400 }]);
    expect(first.changes).toHaveLength(1);
    expect(first.answer.plannedFromToday).toEqual({ before: [], after: [{ from: TODAY, to: null, amount: expect.stringMatching(/^40% FTE/) }] });

    await plan({ amount: 90, from: day(30), to: day(60) });
    expect(rows()).toEqual([{ s: TODAY, e: day(29), mfte: 400 }, { s: day(30), e: day(60), mfte: 900 }, { s: day(61), e: null, mfte: 400 }]);
    await refusedPlan({ amount: 90, from: day(30), to: day(60) }, /already on record/);
    const over = await plan({ amount: 300, from: day(70), to: day(130) });
    expect(over.answer.personIsOverCapacityIn.length).toBeGreaterThan(0);
    await plan({ amount: 0, from: day(20), openEnded: true });
    expect(rows()).toEqual([{ s: TODAY, e: day(19), mfte: 400 }]);

    await refusedPlan({ from: day(-1), to: day(5) }, /can't start before today/);
    await refusedPlan({ from: day(9), to: day(5) }, /ends before it starts/);
    await refusedPlan({ from: day(5) }, /needs its last day too/);
    await refusedPlan({ from: day(5), to: day(9), openEnded: true }, /can't both be given/);
    await refusedPlan({ amount: -5 }, /Too small/);
    await refusedPlan({ unit: undefined }, /unit|Invalid/);
    await refusedPlan({ note: "x" }, /doesn't take note/);
    await refusedPlan({ workItemId: idOf("SELECT id FROM milestone LIMIT 1") }, /There is no objective or project/);
    await refused("set_capacity", { what: "allocation", workItemId: "x", revision: revision("person", person), amount: 1, unit: "fte_percent" }, /needs personId/);
  });

  it("hours become the right share of a full week, whichever unit the workspace shows", async () => {
    for (const [template, shows, week] of [["awkward", "hours_per_week", 37.5], ["demo", "fte_percent", 30]] as const) {
      const { plan, rows, sqlite } = setUp(template);
      if (template === "demo") saveSettings({ db: createDatabase(sqlite), now: () => new Date().toISOString(), newId: () => "settings" }, { ...DEFAULT_SETTINGS, capacityDisplay: shows, standardHoursPerWeek: week });
      const [hours, mfte] = [week / 2.5, 400];
      await plan({ amount: hours, unit: "hours_per_week" });
      expect(rows()).toEqual([{ s: TODAY, e: null, mfte }]);
    }
  });

  it("what an item needs, on its own revision, and only while it's under way", async () => {
    const { act, refused, revision, rows, work, idOf } = setUp("awkward");
    const need = (input: object) => ({ what: "requirement", workItemId: work, revision: revision("project", work), amount: 250, unit: "fte_percent", ...input });
    await act("set_capacity", need({}));
    expect(rows("requirement").at(-1)).toMatchObject({ mfte: 2500 });
    const { answer } = await act("set_capacity", need({ amount: 100, from: day(10), openEnded: true }));
    expect(rows("requirement").at(-1)).toEqual({ s: day(10), e: null, mfte: 1000 });
    expect(answer).not.toHaveProperty("person");
    await refused("set_capacity", { ...need({}), personId: "x" }, /doesn't take personId/);
    const stopped = idOf("SELECT id FROM work_item WHERE name = 'Stopped project'");
    await refused("set_capacity", need({ workItemId: stopped, revision: revision("project", stopped), openEnded: true }), /stopped or finished/);
    const archived = idOf("SELECT id FROM work_item WHERE name = 'Archived project'");
    await refused("set_capacity", need({ workItemId: archived, revision: revision("project", archived) }), /is archived/);
  });

  it("what was really spent is recorded beside the plan, and corrected by a later record", async () => {
    const { sqlite, act, refused, revision } = changing();
    const lastMonth = addMonths(startOfMonth(TODAY), -1);
    const pair = sqlite.prepare<unknown[], { p: string; w: string }>("SELECT a.person_id AS p, a.work_item_id AS w FROM allocation a JOIN person p ON p.id = a.person_id WHERE a.scenario_id IS NULL AND p.archived_at IS NULL AND a.start_date <= ? AND (a.end_date IS NULL OR a.end_date >= ?) AND NOT EXISTS (SELECT 1 FROM actual_consumption x WHERE x.person_id = a.person_id) LIMIT 1").get(lastMonth, TODAY);
    if (pair === undefined) throw new Error("The demo has nobody planned last month");
    const spent = (input: object) => ({ what: "actual", personId: pair.p, workItemId: pair.w, revision: revision("person", pair.p), month: lastMonth.slice(0, 7), amount: 15, unit: "fte_percent", ...input });
    const first = await act("set_capacity", spent({ note: "Off sick" }));
    expect(first.changes).toMatchObject([{ added: "actual_consumption", month: lastMonth, mfte: 150, note: "Off sick", supersedes_id: null }]);
    expect(first.answer.reallySpent.before).toBe("As planned");
    const second = await act("set_capacity", spent({ amount: 20 }));
    expect(second.changes).toMatchObject([{ added: "actual_consumption", mfte: 200, supersedes_id: first.changes[0]?.id }]);
    await refused("set_capacity", spent({ amount: 20 }), /already on record/);
    await refused("set_capacity", spent({ month: addMonths(TODAY, 1).slice(0, 7) }), /For time ahead, change the allocation/);
    await refused("set_capacity", spent({ month: "2026-1" }), /YYYY-MM/);
    await refused("set_capacity", spent({ from: TODAY }), /doesn't take from/);
  });
});

it.each(archivableKinds({ includeFinance: true }))("a %s is archived with a reason and brought back, and nothing else changes", async (kind) => {
  const { idOf, act, revision, refused } = changing();
  const table = kind === "objective" || kind === "project" ? "work_item" : kind;
  const id = idOf(`SELECT id FROM ${table} WHERE archived_at IS NULL ${table === "work_item" ? `AND kind = '${kind}'` : ""} LIMIT 1`);
  await refused("archive_item", { id, revision: revision(kind, id), action: "archive" }, /reason is required/i);
  const archived = await act("archive_item", { id, revision: revision(kind, id), action: "archive", reason: "Not needed" });
  expect(archived.answer.type).toBe(kind);
  expect(archived.changes).toEqual([{ changed: table, id, archived_at: expect.any(String) }]);
  const back = await act("archive_item", { id, revision: archived.answer.revision, action: "bring_back" });
  expect(back.changes).toEqual([{ changed: table, id, archived_at: null }]);
});

it("an edit that changes nothing is refused, and so is one made from old data, for every kind of record", async () => {
  const { idOf, revision, refused, sqlite } = changing();
  const edits: Record<RecordKind, [tool: string, table: string, field: string, column: string]> = {
    objective: ["edit_work_item", "work_item WHERE kind = 'objective'", "name", "name"],
    project: ["edit_work_item", "work_item WHERE kind = 'project'", "name", "name"],
    milestone: ["save_milestone", "milestone WHERE 1", "name", "name"],
    person: ["save_person", "person WHERE 1", "role", "role"],
    risk: ["save_risk", "risk WHERE 1", "mitigation", "mitigation"],
    evidence: ["save_evidence", "evidence WHERE 1", "title", "title"],
    gate: ["save_gate", "gate WHERE 1", "keyUncertainties", "key_uncertainties"],
    cost_line: ["save_cost", "cost_line WHERE 1", "note", "note"],
    scenario: ["save_scenario", "scenario WHERE 1", "", ""],
  };
  // A scenario has no fields to edit, only lines, which change-plan.test.mts covers.
  for (const kind of RECORD_KINDS.filter((candidate) => candidate !== "scenario")) {
    const [tool, from, field, column] = edits[kind];
    const id = idOf(`SELECT id FROM ${from} AND archived_at IS NULL LIMIT 1`);
    const now = sqlite.prepare(`SELECT ${column} FROM ${from} AND id = ?`).pluck().get(id);
    const seen = revision(kind, id);
    const what = kind === "cost_line" ? { what: kind } : {};
    await refused(tool, { ...what, id, revision: seen, [field]: now }, /already has these values/);
    sqlite.prepare(`UPDATE ${from.split(" ")[0]} SET created_at = '2020-01-01T00:00:00.000Z' WHERE id = ?`).run(id);
    await refused(tool, { ...what, id, revision: seen, [field]: "Something new" }, /has changed since you read it/);
  }
});

/** One successful call of every change tool, in an order that works on any workspace with work and people in it. */
async function everyTool({ act, idOf, revision, agent }: ReturnType<typeof changing>, { withFinance }: { withFinance: boolean }): Promise<{ used: string[]; text: string }> {
  const used = new Set<string>();
  const texts: string[] = [];
  const call = async (name: string, input: Record<string, unknown>) => {
    used.add(name);
    const { answer } = await act(name, input);
    texts.push(JSON.stringify(answer));
    return answer;
  };
  const undated = idOf("SELECT id FROM work_item WHERE name = 'Undated and unowned' OR kind = 'project' AND status = 'active' AND archived_at IS NULL ORDER BY name = 'Undated and unowned' DESC LIMIT 1");
  const person = idOf("SELECT person_id FROM person_cost_rate r JOIN person p ON p.id = r.person_id WHERE p.archived_at IS NULL ORDER BY monthly_cost = 43219 DESC LIMIT 1");
  const project = await call("create_work_item", { type: "project", name: "Every tool" });
  await call("edit_work_item", { id: undated, revision: revision("project", undated), forecastEndDate: "2031-01-01", priority: "low" });
  await call("record_progress", { action: "set_rating", id: undated, revision: revision("project", undated), rating: "at_risk", note: "Every tool" });
  const milestone = await call("save_milestone", { workItemId: undated, name: "Every tool", forecastDate: "2031-01-01" });
  const risk = await call("save_risk", { workItemId: undated, description: "Every tool" });
  await call("save_evidence", { supportsId: milestone.id, title: "Every tool" });
  await call("save_person", { id: person, revision: revision("person", person), addSkills: ["Every tool"] });
  await call("set_capacity", { what: "allocation", personId: person, workItemId: undated, revision: revision("person", person), amount: 95, unit: "fte_percent", from: TODAY, openEnded: true });
  await call("link_items", { action: "add_dependency", waitingId: milestone.id, waitsForId: project.id });
  await call("archive_item", { id: project.id, revision: revision("project", project.id), action: "archive", reason: "Every tool" });
  const twoSteps = async (name: string, input: Record<string, unknown>) => call("confirm_change", { confirmation: (await call(name, input)).confirmation });
  await twoSteps("preview_record", { action: "close_risk", id: risk.id, revision: risk.revision, reason: "Every tool" });
  await twoSteps("preview_record", { action: "record_decision", title: "Every tool", category: "scope", rationale: "Every tool", decidedBy: person, decidedOn: TODAY });
  const gate = await call("save_gate", { workItemId: undated, name: "Every tool", acceptanceCriteria: ["Every tool"] });
  await twoSteps("preview_baseline", { action: "commit", id: gate.id, revision: gate.revision, date: "2031-01-01" });
  const onGate = (input: object) => twoSteps("preview_gate_change", { id: gate.id, revision: revision("gate", gate.id), ...input });
  await onGate({ action: "add_evidence", evidence: { title: "Every tool" }, date: TODAY });
  await onGate({ action: "record_decision", outcome: "conditional_go", conditions: ["Every tool"], rationale: "Every tool", decidedBy: "not_recorded", date: TODAY });
  await onGate({ action: "record_decision", outcome: "no_go", rationale: "Every tool", decidedBy: person, date: TODAY });
  await onGate({ action: "release_people" });
  const scenario = await call("save_scenario", { action: "create", name: "Every tool" });
  const line = await call("save_scenario", { action: "set_amount", id: scenario.id, revision: scenario.revision, personId: person, workItemId: undated, amount: 10, unit: "fte_percent", openEnded: true });
  await twoSteps("preview_plan_or_settings", { action: "promote_scenario", id: scenario.id, revision: line.revision, rationale: "Every tool", decidedBy: person });
  await twoSteps("preview_plan_or_settings", { action: "change_settings", settings: { staleAfterDays: 17 } });
  await call("workspace_action", { action: "back_up" });
  if (withFinance) {
    const cost = await call("save_cost", { what: "new_cost_line", id: undated, name: "Every tool", pattern: "custom", fromMonth: "2031-01", toMonth: "2031-03", monthAmounts: [{ month: "2031-02", amount: 1234 }] });
    await call("save_cost", { what: "monthly_cost", id: person, revision: (await agent.read("get_finance", { view: "rates", id: person })).items[0].revision, amount: 5000, fromMonth: "2031-01" });
    await twoSteps("preview_cost_change", { action: "set_budget", id: undated, reason: "Every tool" });
    await call("archive_item", { id: cost.id, revision: cost.revision, action: "archive", reason: "Every tool" });
  }
  // And refusals, which are answers too.
  for (const [name, input] of [["edit_work_item", { id: undated, revision: "old", name: "x" }], ["set_capacity", { what: "requirement", workItemId: undated, revision: "old", amount: 1, unit: "fte_percent" }]] as const) {
    texts.push(await agent.act(name, input).then(() => "", (error: Error) => error.message));
  }
  return { used: [...used].sort(), text: texts.join("\n") };
}

it("with finance off, no change tool's answer or refusal carries an amount from a finance record", async () => {
  const place = changing("awkward", { includeFinance: false });
  const { text, used } = await everyTool(place, { withFinance: false });
  expect(used).toEqual(changeToolsFor({ allowChanges: true, includeFinance: false }).map((tool) => tool.name).sort());
  const rest = text.replaceAll(TYPED_AMOUNT, "");
  expect(rest).not.toMatch(/[£$€]\d|budget|currency|cost/i);
  for (const amount of Object.values(PLANTED_AMOUNTS)) for (const spelling of [String(amount), amount.toLocaleString("en-GB")]) expect(rest).not.toContain(spelling);
  for (const name of PLANTED_LINES) expect(rest).not.toContain(name);
});

it("after every change tool has been used, all of it is labelled, sound, and exported and imported without loss", async () => {
  const place = changing();
  const { used } = await everyTool(place, { withFinance: true });
  expect(used).toEqual(changeToolsFor({ allowChanges: true, includeFinance: true }).map((tool) => tool.name).sort());
  expect(place.added().length).toBeGreaterThan(used.length - 2);
  expect(place.added().filter((summary) => !summary.startsWith("[AI] "))).toEqual([]);
  expect(place.sqlite.pragma("integrity_check", { simple: true })).toBe("ok");
  expect(place.sqlite.pragma("foreign_key_check")).toEqual([]);

  const [first, second] = [path.join(place.folder, "first.json"), path.join(place.folder, "second.json")];
  const copy = workspace("empty").file;
  appScript("export", first, place.file);
  appScript("import", first, copy);
  appScript("export", second, copy);
  const tables = (exported: string) => JSON.stringify(JSON.parse(fs.readFileSync(exported, "utf8")).tables);
  expect(tables(second)).toBe(tables(first));
  expect(tables(first)).toContain("Every tool");
});
