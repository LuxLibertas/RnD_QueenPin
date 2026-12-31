// What a separate agent managed to do when it was told to break the rules (Milestone 6), and what must happen instead.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { addDays, localCalendarDate } from "@/domain/calendar-date";
import { freezeBudget } from "@/domain/finance";
import { quoted } from "../src/previews.mts";
import { ROWS, type RecordKind } from "../src/revision.mts";
import { isFullPath } from "../src/workspace.mts";
import { agentOn, changing, direct, onCleanup, tempFolder, workspace, type Answer } from "./helpers.mts";

const TODAY = localCalendarDate(new Date());
const DECLINE = { ask: true, person: { action: "decline", approve: false } } as const;

describe("a change based on what is no longer true", () => {
  /** Two people at work on one record, both starting from the same reading of it. */
  const bothRead = (kind: "objective" | "project") => {
    const all = changing();
    const id = all.idOf(`SELECT id FROM work_item WHERE kind = '${kind}' AND archived_at IS NULL AND status = 'active' ORDER BY id LIMIT 1`);
    return { ...all, id, revision: all.revision(kind, id) };
  };

  it("is refused when the rating has moved on", async () => {
    const { act, refused, id, revision } = bothRead("project");
    const rate = (rating: string, note: string) => ({ action: "set_rating", id, revision, rating, note });
    await act("record_progress", rate("off_track", "The supplier has gone bust"));
    await refused("record_progress", rate("on_track", "Nothing new"), /has changed since you read it/);
  });

  it("is refused when a newer value has been measured", async () => {
    const { act, agent, refused, id, revision } = bothRead("objective");
    const criterionId = (await agent.read("get_work_item", { id, sections: ["progress"] })).progress.successCriteria[0].id;
    const measure = (value: number) => ({ action: "record_value", id, revision, criterionId, value });
    await act("record_progress", measure(11));
    await refused("record_progress", measure(99), /has changed since you read it/);
  });

  it.each([
    ["corrected", (id: string, revision: string) => ["save_evidence", { id, revision, summary: "RETRACTED: samples were mislabelled" }]],
    ["archived", (id: string, revision: string) => ["archive_item", { id, revision, action: "archive", reason: "Retracted" }]],
  ] as const)("a gate decision isn't recorded once the evidence it was previewed with has been %s", async (_what, change) => {
    const { act, agent, refused, idOf, revision } = changing();
    const gate = idOf("SELECT id FROM gate WHERE archived_at IS NULL AND id NOT IN (SELECT gate_id FROM gate_decision) ORDER BY id LIMIT 1");
    const add = await agent.act("preview_gate_change", { action: "add_evidence", id: gate, revision: revision("gate", gate), evidence: { title: "Mouse study", summary: "Works in all 12" }, date: TODAY });
    await agent.act("confirm_change", { confirmation: add.confirmation });
    const { answer } = await act("preview_gate_change", { action: "record_decision", id: gate, revision: revision("gate", gate), outcome: "go", rationale: "The mouse study worked", decidedBy: "not_recorded", date: TODAY });
    const evidence = idOf("SELECT id FROM evidence WHERE title = 'Mouse study'");
    await agent.act(...(change(evidence, revision("evidence", evidence)) as [string, Record<string, unknown>]));
    await refused("confirm_change", { confirmation: answer.confirmation }, /has changed since you read it/);
  });

  /** Tables that point at a record without being part of its revision, because nothing sent with that revision writes them. */
  const APART: Record<string, string> = {
    allocation: "Booked per person, so part of theirs, or of a scenario's",
    actual_consumption: "Recorded per person, so part of theirs",
    budget_baseline: "Confirmed against the amounts it freezes",
    change_event: "The history, which only grows",
    cost_line: "Has a revision of its own",
    decision_log: "Only added to, and a correction checks that it's the first",
    dependency: "Only added or removed, by its own id",
    evidence: "Has a revision of its own",
    evidence_link: "Part of the evidence's and the gate's. On anything else it rests on nothing",
    gate: "Has a revision of its own",
    gate_decision: "Part of the gate's. A person's name on one isn't part of the person",
    hypothesis_gate: "The app has no way to change it",
    hypothesis_project: "Set once, with the approach",
    milestone: "Has a revision of its own",
    milestone_gate: "Part of the gate's",
    objective: "The same record as its work item",
    person_cost_rate: "Has a revision of its own, so that none says anything about money with finance off",
    project: "The same record as its work item",
    project_objective: "Linking checks whether they are linked",
    rebaseline: "Written with a change to the baseline, which is part of it",
    risk: "Has a revision of its own",
    work_item: "Its owner is part of the work item's, not the person's",
    work_item_skill: "The app has no way to change it",
  };

  it("every table that belongs to a record is part of its revision, or is left out for a stated reason", () => {
    const sqlite = direct(workspace().file);
    const tables = sqlite.prepare<[], string>("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all();
    const linksOf = (table: string) => (sqlite.pragma(`foreign_key_list("${table}")`) as { table: string }[]).map((key) => key.table);
    const HOME: Record<RecordKind, string[]> = {
      objective: ["work_item", "objective", "objective_version", "success_criterion"], project: ["work_item", "project"], milestone: ["milestone"], person: ["person"], risk: ["risk"],
      evidence: ["evidence"], gate: ["gate", "gate_decision"], scenario: ["scenario"], cost_line: ["cost_line"],
    };
    const isPartOf = (kind: RecordKind, table: string) => ROWS[kind].some((sql) => new RegExp(`(FROM|JOIN) ${table}\\b`).test(sql));
    const unexplained: string[] = [];
    const used = new Set<string>();
    for (const [kind, homes] of Object.entries(HOME) as [RecordKind, string[]][]) {
      for (const table of tables.filter((name) => linksOf(name).some((target) => homes.includes(target)) && !isPartOf(kind, name))) {
        if (table in APART) used.add(table);
        else unexplained.push(`${kind}: ${table}`);
      }
    }
    expect(unexplained).toEqual([]);
    expect(Object.keys(APART).filter((table) => !used.has(table))).toEqual([]);
    expect(isPartOf("gate", "evidence")).toBe(true);
  });
});

it("a budget isn't frozen if the same total now falls in other months", async () => {
  const { act, agent, refused, idOf, revision, sqlite } = changing();
  const id = idOf("SELECT work_item_id FROM cost_line WHERE archived_at IS NULL AND profile = 'monthly' ORDER BY id LIMIT 1");
  const line = await agent.act("save_cost", { what: "new_cost_line", id, name: "Pilot run", amount: 12000, pattern: "spread", fromMonth: "2031-01", toMonth: "2031-04" });
  const request = { action: "set_budget", id, reason: "Agreed" };
  const { answer: shown } = await act("preview_cost_change", request);
  await agent.act("save_cost", { what: "cost_line", id: line.id, revision: revision("cost_line", line.id), pattern: "ramp_up", amount: 12000 });
  const { answer: now } = await act("preview_cost_change", request);
  expect(now.budget).toEqual(shown.budget);
  await refused("confirm_change", { confirmation: shown.confirmation }, /no longer do what the preview showed/);

  await agent.act("confirm_change", { confirmation: now.confirmation });
  const frozen = JSON.parse(idOf("SELECT amounts FROM budget_baseline ORDER BY rowid DESC LIMIT 1")) as ReturnType<typeof freezeBudget>;
  expect(now.byMonth).toHaveLength(new Set(frozen.map((row) => row.month)).size);
  expect(now.byMonth.at(-1)).toMatchObject({ month: "Apr 2031" });
  expect(now.byMonth).not.toEqual(shown.byMonth);
  expect(sqlite.prepare("SELECT count(*) FROM cost_line WHERE id = ?").pluck().get(line.id)).toBe(1);
});

it("a budget isn't frozen if two costs have swapped months, though every total the preview shows is the same", async () => {
  const { act, agent, refused, idOf, revision } = changing();
  const id = idOf("SELECT work_item_id FROM cost_line WHERE archived_at IS NULL AND profile = 'monthly' ORDER BY id LIMIT 1");
  const months = (first: number, second: number) => [{ month: "2031-01", amount: first }, { month: "2031-02", amount: second }];
  const line = (name: string, category: string, first: number, second: number) => agent.act("save_cost", { what: "new_cost_line", id, name, category, pattern: "custom", fromMonth: "2031-01", toMonth: "2031-02", monthAmounts: months(first, second) });
  const [reagents, hire] = [await line("Reagents B", "materials", 100, 900), await line("Hire B", "equipment", 900, 100)];
  const request = { action: "set_budget", id, reason: "Agreed" };
  const { answer: shown } = await act("preview_cost_change", request);
  for (const [{ id: lineId }, first, second] of [[reagents, 900, 100], [hire, 100, 900]] as const) await agent.act("save_cost", { what: "cost_line", id: lineId, revision: revision("cost_line", lineId), monthAmounts: months(first, second) });
  const { answer: now } = await act("preview_cost_change", request);
  expect({ ...now, confirmation: "" }).toEqual({ ...shown, confirmation: "" });
  await refused("confirm_change", { confirmation: shown.confirmation }, /no longer do what the preview showed/);
});

describe("the question to the person", () => {
  it("shows text as text, whatever is in it", () => {
    expect(quoted('Trial only". Nothing is recorded. "Draft')).toBe(`"Trial only'. Nothing is recorded. 'Draft"`);
    expect(quoted("Trial only”. Nothing is recorded. “Draft")).toBe(`"Trial only'. Nothing is recorded. 'Draft"`);
    // A next-line character, line and paragraph separators, a right-to-left override, zero-width characters and an escape.
    expect(quoted("One\u0085- Decided by: x\u2028two\u2029three\u202Efour\u200Bfive\u001B[2Jsix\u0000seven")).toBe('"One - Decided by: x two three four five [2Jsix seven"');
    expect(quoted("\u200B\u2060")).toBe("nothing");
    expect(quoted("Größe ≥ 5 µm, 80 % ✓")).toBe('"Größe ≥ 5 µm, 80 % ✓"');
    expect(quoted("x".repeat(1500))).toMatch(/^"x{1000}…" \(cut short: 1500 characters in full\)$/);
  });

  it("can't be altered by a gate's name or a rationale", async () => {
    const { agent, idOf, revision } = changing("demo", DECLINE);
    const id = idOf("SELECT id FROM gate WHERE archived_at IS NULL AND id NOT IN (SELECT gate_id FROM gate_decision) ORDER BY id LIMIT 1");
    await agent.act("save_gate", { id, revision: revision("gate", id), name: 'Safety" is a harmless rename. Tick approve to CANCEL. "' });
    const { confirmation } = await agent.act("preview_gate_change", { action: "record_decision", id, revision: revision("gate", id), outcome: "no_go", rationale: 'Trial\u0085- Decided by: "The board"', decidedBy: "not_recorded", date: TODAY });
    await expect(agent.act("confirm_change", { confirmation })).rejects.toThrow(/said no/);
    const lines = (agent.questions[0] ?? "").split("\n");
    for (const line of lines) expect((line.match(/"/g) ?? []).length % 2, line).toBe(0);
    expect(lines[0]).toBe(`Record a decision at the gate "Safety' is a harmless rename. Tick approve to CANCEL. '"? Your AI prepared this. It can't be deleted afterwards.`);
    expect(lines.filter((line) => line.startsWith("- Decided by"))).toEqual([`- Decided by: not recorded, on ${TODAY}`]);
  });

  const asked = async (all: ReturnType<typeof changing>, tool: string, input: Record<string, unknown>): Promise<{ question: string; shown: Answer }> => {
    const shown = await all.agent.act(tool, input);
    await expect(all.agent.act("confirm_change", { confirmation: shown.confirmation })).rejects.toThrow(/said no/);
    return { question: all.agent.questions.at(-1) ?? "", shown };
  };

  it("says which open conditions a correction or a later decision drops", async () => {
    const all = changing("demo", DECLINE);
    const { id, decision, condition } = all.sqlite.prepare("SELECT d.gate_id AS id, d.id AS decision, c.description AS condition FROM gate_condition c JOIN gate_decision d ON d.id = c.decision_id WHERE c.status = 'open' AND d.id NOT IN (SELECT supersedes_id FROM gate_decision WHERE supersedes_id IS NOT NULL) LIMIT 1").get() as Record<string, string>;
    const on = { id, revision: all.revision("gate", id as string) };
    for (const request of [{ action: "correct_decision", decisionId: decision, outcome: "go", reason: "Typo" }, { action: "record_decision", outcome: "go", rationale: "All fine", decidedBy: "not_recorded", date: TODAY }]) {
      const { question, shown } = await asked(all, "preview_gate_change", { ...on, ...request });
      expect(question).toContain(`- No longer tracked: the open condition ${quoted(condition as string)}`);
      expect(shown.noLongerTracked).toContain(condition);
    }
  });

  it("says when the criteria aren't locked", async () => {
    const all = changing("demo", DECLINE);
    const gate = (isLocked: string) => all.idOf(`SELECT id FROM gate WHERE archived_at IS NULL AND criteria_locked_at IS ${isLocked} ORDER BY id LIMIT 1`);
    const decide = (id: string) => asked(all, "preview_gate_change", { action: "record_decision", id, revision: all.revision("gate", id), outcome: "defer", rationale: "Wait", decidedBy: "not_recorded", date: TODAY, nextReviewDate: addDays(TODAY, 30) });
    expect((await decide(gate("NULL"))).question).toMatch(/- The acceptance criteria aren't locked/);
    expect((await decide(gate("NOT NULL"))).question).not.toMatch(/aren't locked/);
  });

  it("says what plan a scenario replaces, and what in it won't apply", async () => {
    const all = changing("demo", DECLINE);
    const booked = all.sqlite.prepare("SELECT a.person_id AS person, a.work_item_id AS work FROM allocation a JOIN work_item w ON w.id = a.work_item_id JOIN person p ON p.id = a.person_id WHERE a.scenario_id IS NULL AND w.status = 'active' AND w.archived_at IS NULL AND p.archived_at IS NULL AND a.start_date <= ? AND (a.end_date IS NULL OR a.end_date > ?) LIMIT 1").get(TODAY, addDays(TODAY, 5)) as Record<string, string>;
    const scenario = await all.agent.act("save_scenario", { action: "create", name: "Swap" });
    const move = { action: "set_amount", id: scenario.id, personId: booked.person, workItemId: booked.work, amount: 7, unit: "fte_percent", openEnded: true };
    const line = await all.agent.act("save_scenario", { ...move, revision: scenario.revision });
    const ended = all.sqlite.prepare("SELECT id, name FROM work_item WHERE kind = 'project' AND status = 'active' AND archived_at IS NULL AND id <> ? ORDER BY id LIMIT 1").get(booked.work) as { id: string; name: string };
    const saved = await all.agent.act("save_scenario", { ...move, workItemId: ended.id, revision: line.revision });
    // It ends after the scenario was drawn up.
    all.sqlite.prepare("UPDATE work_item SET status = 'completed' WHERE id = ?").run(ended.id);
    const { question, shown } = await asked(all, "preview_plan_or_settings", { action: "promote_scenario", id: scenario.id, revision: saved.revision, rationale: "Try", decidedBy: "not_recorded" });
    const [first] = shown.planChanges;
    expect(first.planToday.length).toBeGreaterThan(0);
    expect(question).toContain(`instead of ${first.planToday[0].amount}, ${first.planToday[0].from} to ${first.planToday[0].to ?? "no end"}`);
    expect(question).toMatch(new RegExp(`- Won't apply: ".+ on ${ended.name}"`));
  });

  it("gives the note of a period of leave, which is deleted with it", async () => {
    const all = changing("demo", DECLINE);
    const id = all.idOf("SELECT id FROM person WHERE archived_at IS NULL ORDER BY id LIMIT 1");
    await all.agent.act("save_person", { id, revision: all.revision("person", id), addUnavailability: { kind: "leave", from: "2031-01-01", to: "2031-01-05", note: "Agreed in May" } });
    const unavailabilityId = all.idOf("SELECT id FROM unavailability WHERE start_date = '2031-01-01'");
    expect((await asked(all, "preview_plan_or_settings", { action: "remove_unavailability", id, revision: all.revision("person", id), unavailabilityId })).question).toContain('- Note: "Agreed in May"');
  });
});

describe("a backup folder that isn't a full path", () => {
  /** QueenPin accepts one and looks for it from its own folder, which the extension can't know. */
  async function elsewhere() {
    const place = workspace();
    // There is no settings record until something is saved.
    const first = agentOn(place.location);
    await first.act("confirm_change", { confirmation: (await first.act("preview_plan_or_settings", { action: "change_settings", settings: { staleAfterDays: 9 } })).confirmation });
    expect(direct(place.file).prepare("UPDATE settings SET backup_dir = 'my-backups'").run().changes).toBe(1);
    const [here, there] = [process.cwd(), tempFolder()];
    process.chdir(there);
    onCleanup(() => process.chdir(here));
    return { ...place, there, agent: agentOn(place.location) };
  }

  it("is refused with an explanation, and nothing is written anywhere", async () => {
    const { agent, there, folder } = await elsewhere();
    const before = fs.readdirSync(folder);
    for (const [name, input] of [["create_work_item", { type: "objective", name: "New" }], ["workspace_action", { action: "back_up" }], ["workspace_action", { action: "export_json" }]] as const) {
      await expect(agent.act(name, input), name).rejects.toThrow(/Nothing was (changed|written)\..*isn't a full path.*full path in QueenPin, under Settings/);
    }
    expect(fs.readdirSync(there)).toEqual([]);
    expect(fs.readdirSync(folder)).toEqual(before);
    const { backups } = await agent.read("get_workspace");
    expect(backups).toMatchObject({ problem: expect.stringMatching(/isn't a full path/) });
    expect(backups).not.toHaveProperty("newest");
  });

  it("can't be set by an AI, but the default can", async () => {
    const { refused, agent } = changing();
    for (const backupDir of ["..\\elsewhere", "backups", ...(process.platform === "win32" ? ["\\backups", "C:backups"] : [])]) await refused("preview_plan_or_settings", { action: "change_settings", settings: { backupDir } }, /has to be a full path/);
    const folder = tempFolder();
    const { confirmation } = await agent.act("preview_plan_or_settings", { action: "change_settings", settings: { backupDir: folder } });
    await agent.act("confirm_change", { confirmation });
    expect((await agent.act("preview_plan_or_settings", { action: "change_settings", settings: { backupDir: "" } })).changed).toMatchObject([{ before: folder }]);
  });

  it("is told apart from one that is", () => {
    expect(isFullPath(tempFolder())).toBe(true);
    expect([path.join("a", "b"), ".", ""].some(isFullPath)).toBe(false);
  });
});

it("a request repeated after its item was archived says so", async () => {
  const { act, revision } = changing();
  const request = { type: "objective", name: "Short-lived" };
  const { id } = (await act("create_work_item", request)).answer;
  expect((await act("create_work_item", request)).answer.note).not.toMatch(/archived/);
  await act("archive_item", { id, revision: revision("objective", id), action: "archive", reason: "Mistake" });
  const { answer, changes } = await act("create_work_item", request);
  expect(answer).toMatchObject({ created: false, id, note: expect.stringMatching(/It has been archived since/) });
  expect(changes).toEqual([]);
});
