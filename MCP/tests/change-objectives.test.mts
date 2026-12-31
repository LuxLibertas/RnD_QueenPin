// The tools that change objectives: what they save, what they refuse, and that a refusal leaves nothing behind.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AI_LABEL } from "../src/ai-label.mts";
import { agentOn, appScript, direct, fingerprint, workspace, type Answer } from "./helpers.mts";
import type { Template } from "./global-setup.mts";

const NAME = "Validate sepsis biomarker panel";

function setUp(template: Template = "demo") {
  const place = workspace(template);
  const sqlite = direct(place.file);
  const agent = agentOn(place.location);
  const history = () => sqlite.prepare<[], { id: string; summary: string; entity_id: string }>("SELECT * FROM change_event ORDER BY rowid").all();
  const idOf = (sql: string) => sqlite.prepare<[], string>(sql).pluck().get() as string;
  /** The objective with the most criteria, and the revision an agent would have read. */
  const anObjective = async () => {
    const id = idOf(`SELECT w.id FROM work_item w JOIN objective_version v ON v.objective_id = w.id JOIN criterion_version c ON c.objective_version_id = v.id WHERE w.archived_at IS NULL AND w.owner_id IS NOT NULL GROUP BY w.id ORDER BY count(DISTINCT c.criterion_id) DESC, w.id LIMIT 1`);
    return { id, seen: await agent.read("get_work_item", { id, sections: ["progress"] }) };
  };
  /** Runs something that must be refused, and shows that no file changed. */
  const refused = async (work: () => Promise<unknown>, message: RegExp) => {
    const before = fingerprint(place.folder);
    await expect(work()).rejects.toThrow(message);
    expect(fingerprint(place.folder)).toEqual(before);
  };
  return { ...place, ...agent, sqlite, history, idOf, anObjective, refused };
}

describe("create, find, edit, archive and bring back", () => {
  it("works from start to finish, and every step is in the app's history as made by AI", async () => {
    const { act, read, sqlite, history, idOf } = setUp();
    const before = history();
    const ownerId = idOf("SELECT id FROM person WHERE archived_at IS NULL LIMIT 1");
    const created = await act("create_work_item", {
      type: "objective",
      name: NAME,
      targetOutcome: "A panel ready for clinical testing",
      successCriteria: [{ metric: "Sensitivity", unit: "%", baseline: 71.5, target: 90 }, { metric: "Turnaround", unit: "h", target: 4 }],
      ownerId,
      targetDate: "2031-06-30",
    });
    expect(created).toMatchObject({ created: true, name: NAME, owner: { id: ownerId }, status: "Active", priority: "Medium", targetDate: "2031-06-30", reviewDate: null });
    expect(created.startingValuesUsedFor).toEqual(["status", "priority", "importance", "isCritical", "reviewDate"]);
    expect(sqlite.prepare("SELECT metric, unit, baseline_value, target_value FROM criterion_version WHERE objective_version_id = (SELECT id FROM objective_version WHERE objective_id = ?) ORDER BY metric").all(created.id)).toEqual([
      { metric: "Sensitivity", unit: "%", baseline_value: 71.5, target_value: 90 },
      { metric: "Turnaround", unit: "h", baseline_value: null, target_value: 4 },
    ]);

    const found = await read("find_items", { query: NAME });
    expect(found.items).toMatchObject([{ id: created.id }]);
    const seen = await read("get_work_item", { id: created.id });
    expect(seen.revision).toBe(created.revision);

    const edited = await act("edit_work_item", { id: created.id, revision: seen.revision, priority: "high", status: "on_hold", clear: ["targetDate"] });
    expect(edited.changed).toEqual([
      { field: "status", before: "Active", after: "On hold" },
      { field: "priority", before: "Medium", after: "High" },
      { field: "targetDate", before: "2031-06-30", after: null },
    ]);
    const archived = await act("archive_item", { id: created.id, revision: edited.revision, action: "archive", reason: "Merged into another" });
    expect((await read("find_items", { query: NAME, state: "current" })).total).toBe(0);
    const back = await act("archive_item", { id: created.id, revision: archived.revision, action: "bring_back" });
    expect(back.changed).toEqual([{ field: "isArchived", before: true, after: false }]);
    expect((await read("find_items", { query: NAME, state: "current" })).total).toBe(1);

    const added = history().slice(before.length);
    expect(added.map((entry) => entry.summary)).toEqual([
      `[AI] Created objective "${NAME}"`,
      "[AI] Priority changed from Medium to High",
      "[AI] Status changed from Active to On hold",
      "[AI] Target date not set, review date not set",
      "[AI] Archived: Merged into another",
      "[AI] Brought back from the archive",
    ]);
    expect(added.every((entry) => entry.entity_id === created.id)).toBe(true);
    expect(history().slice(0, before.length)).toEqual(before);
    expect((await read("get_changes", { since: "2020-01-01", itemId: created.id })).items.every((entry: Answer) => entry.by === "AI")).toBe(true);
  });

  it("the app still exports and imports the workspace without loss", async () => {
    const { act, anObjective, file, folder } = setUp();
    const { id, seen } = await anObjective();
    await act("create_work_item", { type: "objective", name: NAME });
    const { confirmation } = await act("preview_record", { action: "revise_objective", id, revision: seen.revision, targetOutcome: "Something else" });
    await act("confirm_change", { confirmation });

    const [first, second] = [path.join(folder, "first.json"), path.join(folder, "second.json")];
    const copy = workspace("empty").file;
    appScript("export", first, file);
    appScript("import", first, copy);
    appScript("export", second, copy);
    const tables = (exported: string) => JSON.stringify(JSON.parse(fs.readFileSync(exported, "utf8")).tables);
    expect(tables(second)).toBe(tables(first));
    expect(tables(first)).toContain(`${AI_LABEL}Objective revised`);
  });

  it("works on an empty workspace, which has nothing to back up", async () => {
    const { act, folder } = setUp("empty");
    expect(await act("create_work_item", { type: "objective", name: NAME })).toMatchObject({ created: true, name: NAME });
    expect(fs.readdirSync(folder)).toEqual(["rnd.sqlite"]);
  });
});

describe("creating", () => {
  it("the same request again returns the first objective, even after a restart, and changes nothing", async () => {
    const { act, location, folder } = setUp();
    const request = { type: "objective", name: NAME, priority: "high" };
    const first = await act("create_work_item", request);
    const before = fingerprint(folder);
    const second = await agentOn(location).act("create_work_item", request);
    expect(second).toMatchObject({ created: false, id: first.id, note: expect.stringMatching(/already created this/) });
    expect(fingerprint(folder)).toEqual(before);
  });

  it("two of the same request at once make one objective", async () => {
    const { act, sqlite } = setUp();
    const request = { type: "objective", name: NAME };
    const [one, two] = await Promise.all([act("create_work_item", request), act("create_work_item", request)]);
    expect(one.id).toBe(two.id);
    expect(sqlite.prepare("SELECT count(*) FROM work_item WHERE name = ?").pluck().get(NAME)).toBe(1);
  });

  it("a day later the same request is judged afresh", async () => {
    const { act, sqlite, location } = setUp();
    const request = { type: "objective", name: NAME };
    const { id, revision } = await act("create_work_item", request);
    await act("archive_item", { id, revision, action: "archive", reason: "Done with it" });
    // History can't be edited, so the clock moves instead.
    const now = Date.now;
    Date.now = () => now() + 25 * 60 * 60 * 1000;
    try {
      expect((await agentOn(location).act("create_work_item", request)).id).not.toBe(id);
    } finally {
      Date.now = now;
    }
    expect(sqlite.prepare("SELECT count(*) FROM work_item WHERE name = ?").pluck().get(NAME)).toBe(2);
  });

  it("another objective with the same name needs the user's word", async () => {
    const { act, refused } = setUp();
    const { id } = await act("create_work_item", { type: "objective", name: NAME });
    await refused(() => act("create_work_item", { type: "objective", name: ` ${NAME.toUpperCase()} `, priority: "low" }), /already an objective called.*Ask the user/);
    const second = await act("create_work_item", { type: "objective", name: NAME, allowDuplicate: true });
    expect(second.created).toBe(true);
    expect(second.id).not.toBe(id);
  });

  it.each([
    ["a blank name", { name: "  " }, /A name is required/],
    ["a date that doesn't exist", { name: NAME, targetDate: "2031-02-30" }, /The target date must be a real date/],
    ["a date in words", { name: NAME, reviewDate: "next Friday" }, /The review date must be a real date/],
    ["a criterion without a metric", { name: NAME, successCriteria: [{ metric: " ", target: 5 }] }, /Every success criterion needs a metric/],
    ["an owner who doesn't exist", { name: NAME, ownerId: "nobody" }, /There is no person with that id/],
    ["a status only projects have", { name: NAME, status: "blocked" }, /An objective can't have the status blocked/],
    ["an unknown field", { name: NAME, budget: 5 }, /Unrecognized key/],
    ["a field only projects have", { name: NAME, deliverables: "A report" }, /deliverables belongs to a project/],
    ["another type of record", { name: NAME, type: "gate" }, /expected one of/],
  ])("%s is refused", async (_case, input, message) => {
    const { act, refused } = setUp();
    await refused(() => act("create_work_item", { type: "objective", ...input }), message);
  });
});

describe("editing", () => {
  it("a partial edit leaves every other field alone, for each field in turn", async () => {
    const { act, sqlite, anObjective, idOf } = setUp();
    const row = (id: string) => ({ ...(sqlite.prepare("SELECT * FROM work_item WHERE id = ?").get(id) as object), ...(sqlite.prepare("SELECT target_date, review_date FROM objective WHERE work_item_id = ?").get(id) as object) }) as Record<string, unknown>;
    const { id, seen } = await anObjective();
    let { revision } = seen;
    const otherOwner = idOf(`SELECT id FROM person WHERE archived_at IS NULL AND id <> '${seen.owner.id}' LIMIT 1`);
    const isCritical = seen.isCritical as boolean;
    for (const [edit, column, value] of [
      [{ name: "Another name" }, "name", "Another name"],
      [{ ownerId: otherOwner }, "owner_id", otherOwner],
      [{ status: "on_hold" }, "status", "on_hold"],
      [{ priority: "low" }, "priority", "low"],
      [{ importance: "low" }, "strategic_importance", "low"],
      [{ isCritical: !isCritical }, "is_critical", isCritical ? 0 : 1],
      [{ targetDate: "2032-01-02" }, "target_date", "2032-01-02"],
      [{ reviewDate: "2032-01-03" }, "review_date", "2032-01-03"],
      [{ clear: ["ownerId"] }, "owner_id", null],
      [{ clear: ["targetDate"] }, "target_date", null],
    ] as const) {
      const before = row(id);
      const saved = await act("edit_work_item", { id, revision, ...edit });
      expect(row(id), column).toEqual({ ...before, [column]: value });
      expect(saved.changed).toHaveLength(1);
      revision = saved.revision;
    }
  });

  it("keeps an owner who has since been archived, but won't choose one", async () => {
    const { act, read, sqlite, anObjective, idOf, refused } = setUp();
    const { id, seen } = await anObjective();
    sqlite.prepare("UPDATE person SET archived_at = '2026-01-01T00:00:00.000Z' WHERE id = ?").run(seen.owner.id);
    const saved = await act("edit_work_item", { id, revision: seen.revision, priority: seen.priority === "Low" ? "high" : "low" });
    expect(saved.changed).toHaveLength(1);
    expect((await read("get_work_item", { id })).owner.id).toBe(seen.owner.id);
    const free = idOf("SELECT id FROM person WHERE archived_at IS NULL LIMIT 1");
    const { revision } = await act("edit_work_item", { id, revision: saved.revision, ownerId: free });
    await refused(() => act("edit_work_item", { id, revision, ownerId: seen.owner.id }), /is archived, so can't be made the owner/);
  });

  it("refuses an item someone changed after it was read, even in the same instant, and the same edit twice", async () => {
    const { act, read, sqlite, anObjective, refused } = setUp();
    const { id, seen } = await anObjective();
    sqlite.prepare("UPDATE objective SET review_date = '2033-03-03' WHERE work_item_id = ?").run(id);
    await refused(() => act("edit_work_item", { id, revision: seen.revision, name: "New" }), /has changed since you read it/);
    const { revision } = await read("get_work_item", { id });
    await act("edit_work_item", { id, revision, name: "New" });
    await refused(() => act("edit_work_item", { id, revision, name: "New" }), /has changed since you read it/);
  });

  it("refuses to do nothing, and to touch an archived item or something that isn't there", async () => {
    const { act, anObjective, idOf, refused } = setUp();
    const { id, seen } = await anObjective();
    const { revision } = seen;
    await refused(() => act("edit_work_item", { id, revision, name: seen.name }), /already has these values/);
    await refused(() => act("edit_work_item", { id, revision }), /already has these values/);
    await refused(() => act("edit_work_item", { id, revision, targetDate: "2027-02-30" }), /real date/);
    await refused(() => act("edit_work_item", { id, revision, targetDate: "" }), /Too small/);
    await refused(() => act("edit_work_item", { id, revision, targetDate: "2027-02-28", clear: ["targetDate"] }), /both given and cleared/);
    await refused(() => act("edit_work_item", { id: "nope", revision, name: "x" }), /There is no objective or project with that id/);
    await refused(() => act("edit_work_item", { id: idOf("SELECT id FROM gate LIMIT 1"), revision, name: "x" }), /belongs to the gate/);
    const archived = await act("archive_item", { id, revision, action: "archive", reason: "Why not" });
    await refused(() => act("edit_work_item", { id, revision: archived.revision, name: "x" }), /is archived, so it can't be changed/);
    await refused(() => act("preview_record", { action: "revise_objective", id, revision: archived.revision, rationale: "x" }), /is archived/);
  });
});

describe("archiving", () => {
  it("needs a reason, the latest revision and something to do", async () => {
    const { act, anObjective, refused } = setUp();
    const { id, seen } = await anObjective();
    const { revision } = seen;
    await refused(() => act("archive_item", { id, revision, action: "archive" }), /A reason is required/);
    await refused(() => act("archive_item", { id, revision, action: "archive", reason: "  " }), /A reason is required/);
    await refused(() => act("archive_item", { id, revision: "old", action: "archive", reason: "x" }), /has changed since you read it/);
    await refused(() => act("archive_item", { id, revision, action: "bring_back" }), /isn't archived/);
    await refused(() => act("archive_item", { id, revision, action: "bring_back", reason: "x" }), /keeps no reason/);
    const archived = await act("archive_item", { id, revision, action: "archive", reason: "x" });
    await refused(() => act("archive_item", { id, revision: archived.revision, action: "archive", reason: "x" }), /already archived/);
  });
});

describe("revising", () => {
  it("shows the whole change without making it, then makes exactly that", async () => {
    const { act, read, sqlite, history, anObjective, folder } = setUp();
    const { id, seen } = await anObjective();
    const [changed, removed] = seen.progress.successCriteria as Answer[];
    const versions = () => sqlite.prepare<[string], { version_no: number; reason: string | null; target_outcome: string; rationale: string }>("SELECT * FROM objective_version WHERE objective_id = ? ORDER BY version_no").all(id);
    const criteria = () => sqlite.prepare<[string], { criterion_id: string; metric: string; target_value: number | null; baseline_value: number | null }>("SELECT * FROM criterion_version WHERE objective_version_id = (SELECT id FROM objective_version WHERE objective_id = ? ORDER BY version_no DESC LIMIT 1) ORDER BY rowid").all(id);
    const [before, oldVersions, oldCriteria, oldHistory] = [fingerprint(folder), versions(), criteria(), history()];
    const shown = await act("preview_record", {
      action: "revise_objective",
      id,
      revision: seen.revision,
      targetOutcome: "A narrower outcome",
      changeCriteria: [{ criterionId: changed.id, target: 0.00125 }],
      addCriteria: [{ metric: "Cost per test", unit: "EUR", target: 8 }],
      removeCriteria: [removed.id],
      reason: "The first target was out of reach",
    });
    expect(shown).toMatchObject({ saved: false, objective: seen.name, version: { before: oldVersions.length, after: oldVersions.length + 1 }, reason: "The first target was out of reach" });
    expect(shown.changes.texts).toEqual([{ field: "Target outcome", before: seen.targetOutcome, after: "A narrower outcome" }]);
    expect(shown.changes.criteriaChanged[0].target.after).toContain("0.00125");
    expect(shown.changes.criteriaAdded).toEqual([{ metric: "Cost per test", baseline: "none", target: "8 EUR" }]);
    expect(shown.changes.criteriaRemoved).toMatchObject([{ metric: removed.metric }]);
    expect(shown.willAddToHistory).toEqual([`[AI] Objective revised to version ${oldVersions.length + 1}: The first target was out of reach`]);
    expect(fingerprint(folder)).toEqual(before);

    const saved = await act("confirm_change", { confirmation: shown.confirmation });
    expect(saved).toMatchObject({ saved: true, version: shown.version, changes: shown.changes, addedToHistory: shown.willAddToHistory });
    expect(versions().slice(0, -1)).toEqual(oldVersions);
    expect(versions().at(-1)).toMatchObject({ target_outcome: "A narrower outcome", rationale: oldVersions.at(-1)?.rationale, reason: "The first target was out of reach" });
    // Those that weren't mentioned are still there, untouched and in the same order.
    const kept = oldCriteria.filter((row) => row.criterion_id !== removed.id);
    expect(criteria().map((row) => row.metric)).toEqual([...kept.map((row) => row.metric), "Cost per test"]);
    expect(criteria().find((row) => row.criterion_id === changed.id)).toMatchObject({ target_value: 0.00125, baseline_value: oldCriteria.find((row) => row.criterion_id === changed.id)?.baseline_value });
    expect(history().length).toBe(oldHistory.length + 1);
    expect((await read("get_work_item", { id })).revision).toBe(saved.revision);
  });

  it("names the gates and evidence that keep their earlier version", async () => {
    const { act, read, idOf } = setUp();
    const id = idOf("SELECT work_item_id FROM gate WHERE objective_version_id IS NOT NULL AND archived_at IS NULL LIMIT 1");
    const gate = idOf(`SELECT name FROM gate WHERE work_item_id = '${id}' AND archived_at IS NULL LIMIT 1`);
    const { revision } = await read("get_work_item", { id });
    const shown = await act("preview_record", { action: "revise_objective", id, revision, rationale: "New" });
    expect(shown.keepsItsEarlierVersion.gates).toContain(gate);
    expect(shown.reason).toMatch(/None given/);
  });

  it("a confirmation works once, only as shown, and only with a preview", async () => {
    const { act, sqlite, anObjective, folder, location, refused } = setUp();
    const { id, seen } = await anObjective();
    const revise = (rationale: string, revision = seen.revision) => act("preview_record", { action: "revise_objective", id, revision, rationale });
    const [first, second] = [await revise("One"), await revise("Two")];
    await refused(() => act("confirm_change", { confirmation: "made-up" }), /no preview with that confirmation/);
    await refused(() => agentOn(location).act("confirm_change", { confirmation: first.confirmation }), /no preview with that confirmation/);
    const saved = await act("confirm_change", { confirmation: first.confirmation });
    const before = fingerprint(folder);
    expect(await act("confirm_change", { confirmation: first.confirmation })).toMatchObject({ version: saved.version, note: expect.stringMatching(/not been done twice/) });
    expect(fingerprint(folder)).toEqual(before);
    await refused(() => act("confirm_change", { confirmation: second.confirmation }), /has changed since you read it/);

    // The item is the same, but the preview also named a gate, which someone has renamed.
    const third = await revise("Three", saved.revision);
    sqlite.prepare("INSERT INTO gate (id, work_item_id, name, created_at) VALUES ('g-new', ?, 'Added by hand', '2026-01-01T00:00:00.000Z')").run(id);
    await refused(() => act("confirm_change", { confirmation: third.confirmation }), /no longer do what the preview showed/);
  });

  it("refuses to do nothing, and criteria it can't place", async () => {
    const { act, anObjective, idOf, refused } = setUp();
    const { id, seen } = await anObjective();
    const revise = (input: object) => () => act("preview_record", { action: "revise_objective", id, revision: seen.revision, ...input });
    const own = seen.progress.successCriteria[0].id;
    const foreign = idOf(`SELECT id FROM success_criterion WHERE objective_id <> '${id}' LIMIT 1`);
    await refused(() => act("preview_record", { action: "revise_objective", id: idOf("SELECT id FROM work_item WHERE kind = 'project' LIMIT 1"), revision: seen.revision, rationale: "x" }), /belongs to the project/);
    await refused(revise({}), /nothing to revise/);
    await refused(revise({ rationale: seen.rationale, reason: "Just because" }), /nothing to revise/);
    await refused(revise({ changeCriteria: [{ criterionId: foreign, target: 1 }] }), /no current success criterion with id/);
    await refused(revise({ removeCriteria: [own, own] }), /more than once/);
    await refused(revise({ changeCriteria: [{ criterionId: own, target: 1 }], removeCriteria: [own] }), /more than once/);
    await refused(revise({ changeCriteria: [{ criterionId: own, metric: " " }] }), /needs a metric/);
    await refused(revise({ changeCriteria: [{ criterionId: own, target: 1, clear: ["target"] }] }), /both given and cleared/);
    const cleared = await revise({ changeCriteria: [{ criterionId: own, clear: ["target"] }] })();
    expect(cleared.changes.criteriaChanged[0].target.after).toBe("none");
  });
});

describe("the backup before a change", () => {
  const backups = (folder: string) => (fs.existsSync(path.join(folder, "backups")) ? fs.readdirSync(path.join(folder, "backups")) : []);

  it("is taken once a day, holds the state before the change, and a routine backup by the app counts", async () => {
    const { act, folder, sqlite } = setUp();
    const first = await act("create_work_item", { type: "objective", name: NAME });
    expect(first.backup).toMatch(/backed up first/);
    expect(backups(folder)).toEqual([expect.stringMatching(/^rnd-\d{8}-\d{6}-manual\.sqlite$/)]);
    const copy = path.join(folder, "backups", backups(folder)[0] as string);
    expect(direct(copy).prepare("SELECT count(*) FROM work_item WHERE name = ?").pluck().get(NAME)).toBe(0);
    expect(direct(copy).pragma("integrity_check", { simple: true })).toBe("ok");
    // The objective wasn't made twice on the way.
    expect(sqlite.prepare("SELECT count(*) FROM work_item WHERE name = ?").pluck().get(NAME)).toBe(1);

    expect(await act("edit_work_item", { id: first.id, revision: first.revision, priority: "low" })).not.toHaveProperty("backup");
    const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
    fs.utimesSync(copy, old, old);
    fs.copyFileSync(copy, path.join(folder, "backups", "rnd-20260101-000000-auto.sqlite"));
    fs.utimesSync(path.join(folder, "backups", "rnd-20260101-000000-auto.sqlite"), new Date(), new Date());
    expect(await act("create_work_item", { type: "objective", name: "Second" })).not.toHaveProperty("backup");
    // A safety copy from before a restore holds what was replaced, not what is there now.
    fs.renameSync(path.join(folder, "backups", "rnd-20260101-000000-auto.sqlite"), path.join(folder, "backups", "rnd-20260101-000000-pre-restore.sqlite"));
    expect(await act("create_work_item", { type: "objective", name: "Third" })).toHaveProperty("backup");
  });

  it("isn't taken for a preview or a refusal, and if it fails nothing is changed and no path is shown", async () => {
    const { act, anObjective, folder, history, refused } = setUp();
    const { id, seen } = await anObjective();
    await act("preview_record", { action: "revise_objective", id, revision: seen.revision, rationale: "New" });
    await refused(() => act("edit_work_item", { id, revision: "old", name: "x" }), /has changed/);
    expect(backups(folder)).toEqual([]);

    const before = history();
    fs.writeFileSync(path.join(folder, "backups"), "A file where the folder should be");
    const failure = act("edit_work_item", { id, revision: seen.revision, name: "x" });
    await expect(failure).rejects.toThrow(/Nothing was changed.*backup folder can't be used/);
    await expect(failure).rejects.not.toThrow(path.basename(folder));
    expect(history()).toEqual(before);
  });
});

it("get_workspace says what the session may do, and only a session that can change things sees revisions", async () => {
  const { location, anObjective, read } = setUp();
  expect((await read("get_workspace")).thisSession).toMatchObject({ canChangeTheWorkspace: true, asksTheUserBeforePermanentChanges: false });
  expect((await agentOn(location, { ask: true }).read("get_workspace")).thisSession).toMatchObject({ asksTheUserBeforePermanentChanges: true });
  expect((await anObjective()).seen.revision).toMatch(/^[0-9a-f]{12}$/);
});
