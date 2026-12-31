// What-if scenarios, the decision log, links between evidence, settings, and looking after the workspace.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { addDays, localCalendarDate } from "@/domain/calendar-date";
import { listBackups } from "@/server/data-transfer/backup";
import { getSettings } from "@/server/queries/settings";
import { createDatabase } from "../../src/server/db/client";
import { appScript, changing, fingerprint, workspace, type Answer } from "./helpers.mts";

const TODAY = localCalendarDate(new Date());
const day = (offset: number) => addDays(TODAY, offset);

function setUp(...options: Parameters<typeof changing>) {
  const all = changing(...options);
  /** Previews a change, shows that nothing was saved yet, then saves it. */
  const twoSteps = async (tool: string, input: Record<string, unknown>): Promise<{ shown: Answer; saved: Answer; changes: Record<string, unknown>[] }> => {
    const { answer: shown, changes: early } = await all.act(tool, input);
    expect(early).toEqual([]);
    const { answer: saved, changes } = await all.act("confirm_change", { confirmation: shown.confirmation });
    return { shown, saved, changes };
  };
  return { ...all, twoSteps };
}

describe("a scenario", () => {
  function onScenario() {
    const all = setUp();
    const { sqlite, act, revision } = all;
    const booked = sqlite
      .prepare<unknown[], { person: string; name: string; work: string; mfte: number }>("SELECT a.person_id AS person, p.name, a.work_item_id AS work, a.mfte FROM allocation a JOIN person p ON p.id = a.person_id JOIN work_item w ON w.id = a.work_item_id WHERE a.scenario_id IS NULL AND p.archived_at IS NULL AND w.archived_at IS NULL AND w.status = 'active' AND a.end_date IS NULL AND a.start_date <= ? AND a.mfte >= 200 ORDER BY a.id LIMIT 1")
      .get(TODAY);
    if (booked === undefined) throw new Error("The demo has nobody booked without an end");
    const other = all.idOf(`SELECT id FROM work_item w WHERE archived_at IS NULL AND status = 'active' AND id <> '${booked.work}' AND NOT EXISTS (SELECT 1 FROM allocation WHERE person_id = '${booked.person}' AND work_item_id = w.id) ORDER BY id LIMIT 1`);
    const make = async () => (await act("save_scenario", { action: "create", name: "What if", description: "To see" })).answer;
    const on = (id: string, input: object) => ({ id, revision: revision("scenario", id), ...input });
    const real = () => sqlite.prepare("SELECT * FROM allocation WHERE scenario_id IS NULL ORDER BY id").all();
    const lines = (id: string) => sqlite.prepare("SELECT person_id AS p, work_item_id AS w, start_date AS s, end_date AS e, mfte FROM allocation WHERE scenario_id = ? ORDER BY mfte").all(id);
    return { ...all, booked, other, make, on, real, lines };
  }

  it("is built line by line while the real plan stays as it is", async () => {
    const { act, agent, refused, booked, other, make, on, real, lines, idOf } = onScenario();
    const plan = real();
    const scenario = await make();
    const { id } = scenario;
    await refused("save_scenario", { action: "create", name: "what IF" }, /already an open scenario called/);
    const move = { action: "move", personId: booked.person, fromWorkItemId: booked.work, toWorkItemId: other, amount: 10, unit: "fte_percent", from: day(5), to: day(40) };
    const moved = await act("save_scenario", on(id, move));
    expect(lines(id)).toEqual([{ p: booked.person, w: other, s: day(5), e: day(40), mfte: 100 }, { p: booked.person, w: booked.work, s: day(5), e: day(40), mfte: booked.mfte - 100 }]);
    expect(moved.answer.changed).toMatchObject([{ field: "lines", before: [], after: [{ person: booked.name }, { person: booked.name }] }]);

    const amount = { action: "set_amount", personId: booked.person, workItemId: other, amount: 0, unit: "hours_per_week", openEnded: true };
    await act("save_scenario", on(id, amount));
    await refused("save_scenario", on(id, amount), /already has these values/);
    const seen = await agent.read("get_scenario", { id });
    expect(seen.lines.every((line: Answer) => typeof line.id === "string")).toBe(true);
    const gone = seen.lines[0];
    const removed = await act("save_scenario", { action: "remove_line", id, revision: seen.revision, lineId: gone.id });
    expect(removed.changes).toMatchObject([{ removed: "allocation", id: gone.id }]);
    expect(real()).toEqual(plan);

    await refused("save_scenario", on(id, { ...move, amount: 900 }), /less than the/);
    await refused("save_scenario", on(id, { ...move, amount: 0 }), /amount above zero/);
    await refused("save_scenario", on(id, { ...move, from: day(-2) }), /can't start before today/);
    await refused("save_scenario", on(id, { ...move, to: undefined }), /needs its last day too/);
    await refused("save_scenario", on(id, { ...move, unit: undefined }), /needs unit/);
    await refused("save_scenario", on(id, { ...move, workItemId: other }), /doesn't take workItemId/);
    await refused("save_scenario", on(id, { action: "remove_line", lineId: idOf("SELECT id FROM allocation WHERE scenario_id IS NULL LIMIT 1") }), /no line with that id/);
    await refused("save_scenario", { ...on(id, move), revision: scenario.revision }, /has changed since/);
  });

  it("is promoted into the plan from today, with a decision on record, or discarded, and then can't change", async () => {
    const { act, twoSteps, refused, booked, other, make, on, real, sqlite, revision, agent } = onScenario();
    const { id } = await make();
    const promote = { action: "promote_scenario", rationale: "It balances the team", decidedBy: "not_recorded" };
    await refused("preview_plan_or_settings", on(id, promote), /Nothing in "What if" would change the plan/);
    await act("save_scenario", on(id, { action: "set_amount", personId: booked.person, workItemId: other, amount: 25, unit: "fte_percent", openEnded: true }));
    await refused("preview_plan_or_settings", on(id, { ...promote, decidedBy: undefined }), /needs decidedBy/);
    await refused("preview_plan_or_settings", on(id, { ...promote, rationale: undefined }), /needs rationale/);

    // Someone changes the plan between the preview and the confirmation, so it would no longer do the same.
    const { answer: stale } = await act("preview_plan_or_settings", on(id, promote));
    await agent.act("set_capacity", { what: "allocation", personId: booked.person, workItemId: other, revision: revision("person", booked.person), amount: 5, unit: "fte_percent", openEnded: true });
    await refused("confirm_change", { confirmation: stale.confirmation }, /no longer do what the preview showed/);

    const before = real();
    const { shown, changes } = await twoSteps("preview_plan_or_settings", on(id, promote));
    expect(shown.planChanges).toMatchObject([{ person: booked.name, amount: expect.stringMatching(/^25% FTE/), from: TODAY, to: null, planToday: [{ amount: expect.stringMatching(/^5% FTE/) }] }]);
    expect(changes).toEqual(expect.arrayContaining([expect.objectContaining({ added: "decision_log", title: 'Promoted scenario "What if"', rationale: "It balances the team", decided_by_id: null, category: "resources" }), { changed: "scenario", id, status: "promoted", resolved_at: expect.any(String) }]));
    expect(real()).not.toEqual(before);
    expect(sqlite.prepare("SELECT mfte FROM allocation WHERE scenario_id IS NULL AND person_id = ? AND work_item_id = ?").pluck().all(booked.person, other)).toEqual([250]);
    await refused("save_scenario", on(id, { action: "remove_line", lineId: "x" }), /already promoted/);
    await refused("preview_plan_or_settings", on(id, promote), /already promoted/);

    // Asked for again, it's the same request, and the answer says what became of it.
    expect(await make()).toMatchObject({ created: false, id, status: "Promoted" });
    const second = (await act("save_scenario", { action: "create", name: "What if", description: "To see", allowDuplicate: true })).answer;
    const plan = real();
    const discarded = await twoSteps("preview_plan_or_settings", on(second.id, { action: "discard_scenario" }));
    expect(discarded.changes).toEqual([{ changed: "scenario", id: second.id, status: "discarded", resolved_at: expect.any(String) }]);
    expect(real()).toEqual(plan);
    await refused("archive_item", { id: second.id, revision: "x", action: "archive", reason: "x" }, /There is no objective/);
  });
});

describe("the decision log", () => {
  const DECISION = { action: "record_decision", title: "Use supplier B", category: "approach", rationale: "Cheaper", decidedBy: "not_recorded", decidedOn: TODAY };

  it("takes a decision, and a correction that leaves the first in place", async () => {
    const { twoSteps, refused, idOf, sqlite } = setUp();
    const work = idOf("SELECT id FROM work_item WHERE archived_at IS NULL LIMIT 1");
    const person = idOf("SELECT id FROM person WHERE archived_at IS NULL LIMIT 1");
    const first = await twoSteps("preview_record", { ...DECISION, workItemId: work });
    expect(first.changes).toMatchObject([{ added: "decision_log", id: first.saved.id, title: "Use supplier B", work_item_id: work, decided_by_id: null, supersedes_id: null }]);
    const { id } = first.saved;
    const { shown, changes, saved } = await twoSteps("preview_record", { action: "correct_decision", id, decidedBy: person, reason: "It was theirs" });
    expect(changes).toMatchObject([{ added: "decision_log", title: "Use supplier B", category: "approach", rationale: "Cheaper", work_item_id: work, decided_by_id: person, decided_on: TODAY, supersedes_id: id, correction_reason: "It was theirs" }]);
    expect(shown.corrects.decidedBy).toBe("Not recorded");
    expect(sqlite.prepare("SELECT count(*) FROM decision_log WHERE id IN (?, ?)").pluck().get(id, saved.id)).toBe(2);

    await refused("preview_record", { action: "correct_decision", id, title: "x", reason: "y" }, /already been corrected/);
    await refused("preview_record", { action: "correct_decision", id: saved.id, reason: "y" }, /Nothing in the correction differs/);
    await refused("preview_record", { action: "correct_decision", id: saved.id, title: "x" }, /needs reason/);
    await refused("preview_record", { action: "correct_decision", id: idOf("SELECT id FROM gate_decision LIMIT 1"), title: "x", reason: "y" }, /preview_gate_change/);
    await refused("preview_record", { action: "correct_decision", id: "nope", title: "x", reason: "y" }, /There is no decision/);
    for (const field of ["title", "category", "rationale", "decidedBy", "decidedOn"]) await refused("preview_record", { ...DECISION, [field]: undefined }, new RegExp(`needs ${field}`));
    await refused("preview_record", { ...DECISION, decidedOn: "2026-02-30" }, /real date/);
    await refused("preview_record", { ...DECISION, revision: "x" }, /doesn't take revision/);
  });

  it("links evidence to something else for good, and says when that locks a gate", async () => {
    const { agent, twoSteps, refused, idOf, revision } = setUp();
    const project = idOf("SELECT id FROM work_item WHERE kind = 'project' AND archived_at IS NULL LIMIT 1");
    const evidence = await agent.act("save_evidence", { supportsId: project, title: "Finding" });
    const gate = await agent.act("save_gate", { workItemId: project, name: "Fresh", acceptanceCriteria: ["It works"] });
    const link = (supportsId: string) => ({ action: "link_evidence", id: evidence.id, revision: revision("evidence", evidence.id), supportsId });
    await refused("preview_record", link(project), /already supports that/);
    const { shown, changes, saved } = await twoSteps("preview_record", link(gate.id));
    expect(shown).toMatchObject({ criteriaLocked: { before: false, after: true }, criteria: ["It works"] });
    expect(changes).toHaveLength(2);
    expect(changes).toEqual(expect.arrayContaining([expect.objectContaining({ added: "evidence_link", evidence_id: evidence.id, gate_id: gate.id }), { changed: "gate", id: gate.id, criteria_locked_at: expect.any(String) }]));
    expect(saved.supports).toHaveLength(2);
    const milestone = idOf("SELECT m.id FROM milestone m JOIN work_item w ON w.id = m.work_item_id WHERE m.archived_at IS NULL AND w.archived_at IS NULL LIMIT 1");
    expect((await twoSteps("preview_record", link(milestone))).shown).not.toHaveProperty("criteriaLocked");
    await refused("preview_record", link("nope"), /There is no/);
  });
});

it("a period of leave is deleted only after a preview", async () => {
  const { agent, twoSteps, refused, idOf, revision, sqlite } = setUp();
  const id = idOf("SELECT id FROM person WHERE archived_at IS NULL ORDER BY id LIMIT 1");
  await agent.act("save_person", { id, revision: revision("person", id), addUnavailability: { kind: "leave", from: "2031-01-01", to: "2031-01-05" } });
  const row = idOf("SELECT id FROM unavailability WHERE start_date = '2031-01-01'");
  const { shown, changes } = await twoSteps("preview_plan_or_settings", { action: "remove_unavailability", id, revision: revision("person", id), unavailabilityId: row });
  expect(shown.removed).toMatchObject({ from: "2031-01-01", to: "2031-01-05", capacityLost: "100%" });
  expect(changes).toMatchObject([{ removed: "unavailability", id: row }]);
  const someoneElses = sqlite.prepare("SELECT id FROM unavailability WHERE person_id <> ? LIMIT 1").pluck().get(id);
  await refused("preview_plan_or_settings", { action: "remove_unavailability", id, revision: revision("person", id), unavailabilityId: someoneElses }, /no such period/);
});

describe("settings", () => {
  it("change one at a time, the rest stay, and the old values are in the answer", async () => {
    const { twoSteps, refused, sqlite, file } = setUp("awkward", { includeFinance: false });
    const before = getSettings(createDatabase(sqlite));
    const { shown, changes } = await twoSteps("preview_plan_or_settings", { action: "change_settings", settings: { staleAfterDays: 45, autoBackupsKept: 3 } });
    expect(changes).toEqual([{ changed: "settings", id: expect.anything(), stale_after_days: 45, auto_backups_kept: 3 }]);
    expect(getSettings(createDatabase(sqlite))).toEqual({ ...before, staleAfterDays: 45, autoBackupsKept: 3 });
    expect(shown.changed).toMatchObject([{ setting: "Stale after", after: "45 days" }, { setting: "Automatic backups" }]);
    expect(shown.warnings).toEqual([expect.stringMatching(/deletes automatic backups/)]);
    expect(JSON.stringify(shown)).not.toMatch(/currency|budget/i);
    await refused("preview_plan_or_settings", { action: "change_settings", settings: { staleAfterDays: 45 } }, /already have these values/);
    await refused("preview_plan_or_settings", { action: "change_settings", settings: {} }, /already have these values/);
    await refused("preview_plan_or_settings", { action: "change_settings", settings: { criticalRiskScore: 40 } }, /between 1 and 25/);
    await refused("preview_plan_or_settings", { action: "change_settings", settings: { currency: "EUR" } }, /currency/);
    await refused("preview_plan_or_settings", { action: "change_settings", settings: { allowChanges: false } }, /allowChanges/);

    const folder = path.join(path.dirname(file), "elsewhere");
    const moved = await twoSteps("preview_plan_or_settings", { action: "change_settings", settings: { backupDir: folder } });
    expect(moved.shown.warnings).toEqual([expect.stringMatching(/Copies of the whole workspace, finance included/)]);
    await twoSteps("preview_plan_or_settings", { action: "change_settings", settings: { backupDir: "" } });
    expect(getSettings(createDatabase(sqlite)).backupDir).toBeNull();
  });
});

describe("the workspace", () => {
  it("is backed up on request to a file the app can restore, and nothing in it changes", async () => {
    const { agent, file, folder, sqlite } = setUp();
    const tables = sqlite.serialize();
    const { file: name } = await agent.act("workspace_action", { action: "back_up" });
    const backups = path.join(folder, "backups");
    expect(listBackups(backups)).toMatchObject([{ fileName: name, label: "manual" }]);
    expect(sqlite.serialize().equals(tables)).toBe(true);
    const copy = workspace("empty").file;
    appScript("restore", path.join(backups, name), copy);
    expect(fs.statSync(copy).size).toBe(fs.statSync(file).size);
    expect(JSON.stringify(await agent.act("workspace_action", { action: "back_up" }))).not.toContain(folder.split(path.sep).at(-1));
    expect(listBackups(backups)).toHaveLength(2);
  });

  it("is exported to a file of its own each time, the same as the app's, and only with finance on", async () => {
    const { agent, folder, file, sqlite } = setUp();
    const written = async () => path.join(folder, "backups", (await agent.act("workspace_action", { action: "export_json" })).file);
    const [first, second] = [await written(), await written()];
    expect(first).not.toBe(second);
    const own = path.join(folder, "own.json");
    appScript("export", own, file);
    const content = (name: string) => ({ ...JSON.parse(fs.readFileSync(name, "utf8")), exportedAt: "" });
    expect(content(first)).toEqual(content(own));
    expect(sqlite.prepare("SELECT count(*) FROM change_event WHERE id LIKE 'ai-%'").pluck().get()).toBe(0);

    const withheld = setUp("awkward", { includeFinance: false });
    const before = fingerprint(withheld.folder);
    await expect(withheld.agent.act("workspace_action", { action: "export_json" })).rejects.toThrow(/finance is switched off/);
    expect(fingerprint(withheld.folder)).toEqual(before);
  });

  it("gets one trend snapshot a day, marked as made by AI", async () => {
    const { act, agent, refused, sqlite } = setUp();
    sqlite.exec("DROP TRIGGER trend_snapshot_no_delete");
    sqlite.prepare("DELETE FROM trend_snapshot WHERE taken_on = ?").run(TODAY);
    const { changes } = await act("workspace_action", { action: "take_snapshot" });
    expect(changes).toMatchObject([{ added: "trend_snapshot", taken_on: TODAY, origin: "ai" }]);
    expect((await agent.read("get_trends")).items.map((item: { takenOn: string; takenBy?: string }) => item.takenBy)[0]).toBe("AI");
    await refused("workspace_action", { action: "take_snapshot" }, /already a snapshot/);
  });

  it("says so in plain words, without the path, when the backup folder can't be used", async () => {
    const { agent, folder } = setUp();
    fs.writeFileSync(path.join(folder, "backups"), "a file where the folder should be");
    for (const action of ["back_up", "export_json"]) {
      const error = await agent.act("workspace_action", { action }).then(() => null, (reason: Error) => reason);
      expect(error?.message).toMatch(/^Nothing was written\. QueenPin's backup folder can't be used/);
      expect(error?.message).not.toContain(path.basename(folder));
    }
  });
});
