// What every change rests on, below the tools: the app's own action, the label, one transaction, and nothing left
// behind by a refusal.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { createObjectiveAction, updateObjectiveAction } from "@/app/objectives/actions";
import { getConnection, withConnection, type Sqlite } from "@/server/db/client";
import { AI_LABEL } from "../src/ai-label.mts";
import { ChangeRefused, changeWorkspace, type AppAction } from "../src/changes.mts";
import { recordToChange } from "../src/records.mts";
import { revisionOf } from "../src/revision.mts";
import { WorkspaceError, type WorkspaceLocation } from "../src/workspace.mts";
import { createDatabase } from "../../src/server/db/client";
import { direct, fingerprint, onCleanup, REPO, workspace } from "./helpers.mts";

interface ObjectiveRow {
  id: string;
  name: string;
  ownerId: string | null;
  priority: string;
  strategicImportance: string;
  status: string;
  isCritical: number;
  targetDate: string | null;
  reviewDate: string | null;
}

function anObjective(sqlite: Sqlite): ObjectiveRow {
  const row = sqlite
    .prepare<[], ObjectiveRow>(
      `SELECT w.id, w.name, w.owner_id AS ownerId, w.priority, w.strategic_importance AS strategicImportance, w.status, w.is_critical AS isCritical, o.target_date AS targetDate, o.review_date AS reviewDate
       FROM work_item w JOIN objective o ON o.work_item_id = w.id WHERE w.status = 'active' AND w.archived_at IS NULL ORDER BY w.id LIMIT 1`,
    )
    .get();
  if (!row) throw new Error("The demo data has no active objective");
  return row;
}

/** What the app's own form sends for this objective, with some fields changed. */
function formFor(row: ObjectiveRow, changes: Partial<Record<keyof ObjectiveRow, string>> = {}): FormData {
  const form = new FormData();
  const { isCritical, ...rest } = row;
  for (const [key, value] of Object.entries({ ...rest, ...changes })) form.set(key, value === null ? "" : String(value));
  if (isCritical === 1) form.set("isCritical", "on");
  return form;
}

interface ChangeRequest {
  action: AppAction;
  form: FormData;
  expected: { id: string; revision: string } | null;
}

const change = (location: WorkspaceLocation, { action, form, expected }: ChangeRequest) =>
  changeWorkspace(
    location,
    async (open) => {
      if (expected !== null) recordToChange(open, ["objective"], expected.id, expected.revision);
      return open.run(action, form);
    },
    { save: true },
  );

function setUp() {
  const place = workspace();
  const sqlite = direct(place.file);
  const row = anObjective(sqlite);
  const revision = revisionOf(sqlite, "objective", row.id);
  if (revision === null) throw new Error("No revision");
  const request = (form: FormData): ChangeRequest => ({ action: updateObjectiveAction, form, expected: { id: row.id, revision } });
  const history = () => sqlite.prepare<[], { id: string; summary: string }>(`SELECT id, summary FROM change_event ORDER BY rowid`).all();
  return { ...place, sqlite, row, request, history };
}

const CHANGES = { name: "Renamed through the extension", priority: "low", reviewDate: "2031-03-14" };

describe("one ordinary edit", () => {
  it("saves, and labels every history entry it creates", async () => {
    const { location, sqlite, row, request, history } = setUp();
    const before = history();
    const outcome = await change(location, request(formFor(row, CHANGES)));

    expect(anObjective(sqlite)).toEqual({ ...row, ...CHANGES });
    const added = history().slice(before.length);
    expect(added.length).toBeGreaterThanOrEqual(2);
    expect(added.every((entry) => entry.summary.startsWith(AI_LABEL))).toBe(true);
    expect(outcome.history.map((entry) => entry.id)).toEqual(added.map((entry) => entry.id));
    expect(history().slice(0, before.length)).toEqual(before);
  });

  it("does exactly what the app does with the same form, apart from the label", async () => {
    const byHand = setUp();
    const byAi = setUp();
    await withConnection({ sqlite: byHand.sqlite, db: createDatabase(byHand.sqlite), filePath: byHand.file }, () => updateObjectiveAction({ status: "idle" }, formFor(byHand.row, CHANGES)));
    await change(byAi.location, byAi.request(formFor(byAi.row, CHANGES)));

    const tables = byHand.sqlite.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name <> 'change_event'`).pluck().all() as string[];
    for (const table of tables) {
      const rows = (sqlite: Sqlite) => sqlite.prepare(`SELECT * FROM "${table}"`).all();
      expect(rows(byAi.sqlite), table).toEqual(rows(byHand.sqlite));
    }
    expect(byAi.history().map((entry) => entry.summary.replace(AI_LABEL, ""))).toEqual(byHand.history().map((entry) => entry.summary));
  });

  it("creates too, and gives the new item's address", async () => {
    const { location, sqlite, row } = setUp();
    const form = formFor(row, { name: "A new objective" });
    form.delete("id");
    const outcome = await change(location, { action: createObjectiveAction, form, expected: null });
    const id = outcome.result.redirectTo?.replace("/objectives/", "");
    expect(sqlite.prepare(`SELECT name FROM work_item WHERE id = ?`).pluck().get(id)).toBe("A new objective");
  });
});

describe("what the app refuses is refused in the app's words, and leaves nothing behind", () => {
  it.each([
    ["a blank name", { name: "   " }, /A name is required/],
    ["a date that doesn't exist", { reviewDate: "2027-02-30" }, /The review date must be a real date/],
    ["an unknown priority", { priority: "urgent" }, /Invalid option/],
    ["a status for projects only", { status: "blocked" }, /Invalid option/],
    ["an owner who doesn't exist", { ownerId: "nobody" }, /breaks one of the data rules/],
  ])("%s", async (_case, changes, message) => {
    const { location, folder, row, request } = setUp();
    const before = fingerprint(folder);
    const refused = change(location, request(formFor(row, changes)));
    await expect(refused).rejects.toThrow(ChangeRefused);
    await expect(refused).rejects.toThrow(message);
    expect(fingerprint(folder)).toEqual(before);
  });

  it("an item that doesn't exist", async () => {
    const { location, row } = setUp();
    await expect(change(location, { action: updateObjectiveAction, form: formFor(row), expected: { id: "missing", revision: "x" } })).rejects.toThrow(/There is no objective/);
  });
});

describe("safety around the edit", () => {
  it("refuses when a person changed the item after it was read", async () => {
    const { location, sqlite, folder, row, request } = setUp();
    sqlite.prepare(`UPDATE work_item SET name = 'Changed by hand' WHERE id = ?`).run(row.id);
    const before = fingerprint(folder);
    await expect(change(location, request(formFor(row, CHANGES)))).rejects.toThrow(/has changed since you read it/);
    expect(fingerprint(folder)).toEqual(before);
  });

  it("refuses the same edit sent twice", async () => {
    const { location, row, request } = setUp();
    await change(location, request(formFor(row, CHANGES)));
    await expect(change(location, request(formFor(row, CHANGES)))).rejects.toThrow(/has changed since you read it/);
  });

  it("undoes work already done when a later step fails, even inside the app's own nested transactions", async () => {
    const { location, folder, row, request } = setUp();
    const before = fingerprint(folder);
    const halfway: ChangeRequest["action"] = async (previous, form) => {
      const saved = await updateObjectiveAction(previous, form);
      expect(saved.status).toBe("success");
      throw new Error("The computer lost interest");
    };
    await expect(change(location, { ...request(formFor(row, CHANGES)), action: halfway })).rejects.toThrow(/lost interest/);
    expect(fingerprint(folder)).toEqual(before);
  });

  it("can't write history without the label, because the database refuses it", async () => {
    const { location, folder, row, request } = setUp();
    const before = fingerprint(folder);
    const sneaky: ChangeRequest["action"] = async () => {
      getConnection().sqlite.prepare(`INSERT INTO change_event (id, occurred_at, entity_type, entity_id, action, summary) VALUES ('x', '2026-01-01', 'settings', 's', 'a', 'No label')`).run();
      return { status: "success", message: "" };
    };
    await expect(change(location, { ...request(formFor(row)), action: sneaky })).rejects.toThrow(/must be labelled/);
    expect(fingerprint(folder)).toEqual(before);
  });

  it("leaves no trace of itself in the database, so the app's own entries stay unlabelled", async () => {
    const { location, sqlite, row, request } = setUp();
    const schema = () => sqlite.prepare(`SELECT type, name, sql FROM sqlite_master ORDER BY name`).all();
    const before = schema();
    await change(location, request(formFor(row, CHANGES)));
    expect(schema()).toEqual(before);
    sqlite.prepare(`INSERT INTO change_event (id, occurred_at, entity_type, entity_id, action, summary) VALUES ('by-hand', '2026-01-01', 'settings', 's', 'a', 'By hand')`).run();
  });

  it("explains a file it may read but not write, without the path", async () => {
    const { location, file, row, request } = setUp();
    fs.chmodSync(file, 0o444);
    onCleanup(() => fs.chmodSync(file, 0o666));
    const refused = await change(location, request(formFor(row, CHANGES))).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(WorkspaceError);
    expect(String(refused)).toMatch(/read-only.*Nothing was changed/);
    expect(String(refused)).not.toContain(path.basename(file));
  });

  it.each([
    ["SQLITE_FULL", /disk is full.*Nothing was changed/],
    ["SQLITE_IOERR_WRITE", /drive.*Nothing was changed/],
  ])("explains %s, and leaves the workspace as it was", async (code, message) => {
    const { location, folder } = setUp();
    const before = fingerprint(folder);
    const failing = changeWorkspace(
      location,
      ({ sqlite }) => {
        sqlite.prepare("UPDATE person SET name = 'x'").run();
        return Promise.reject(Object.assign(new Error("internal words"), { code }));
      },
      { save: true },
    );
    await expect(failing).rejects.toThrow(message);
    await expect(failing).rejects.toBeInstanceOf(WorkspaceError);
    expect(fingerprint(folder)).toEqual(before);
  });

  it("isn't saved if it's stopped at any point before the save", async () => {
    const { location, sqlite, row } = setUp();
    const stop = new AbortController();
    const work = changeWorkspace(
      location,
      (open) => {
        stop.abort();
        return open.run(updateObjectiveAction, formFor(row, CHANGES));
      },
      { save: true, signal: stop.signal },
    );
    await expect(work).rejects.toThrow(/stopped before it was made, so nothing was changed/);
    expect(anObjective(sqlite).name).toBe(row.name);
  });

  it("waits for the app, then gives a clear answer if it stays busy", { timeout: 15_000 }, async () => {
    const { location, sqlite, row, request } = setUp();
    sqlite.exec("BEGIN IMMEDIATE");
    await expect(change(location, request(formFor(row, CHANGES)))).rejects.toThrow(WorkspaceError);
    sqlite.exec("ROLLBACK");
    await change(location, request(formFor(row, CHANGES)));
    expect(anObjective(sqlite).name).toBe(CHANGES.name);
  });
});

it("the app and its migrations are exactly those of v0.1.0", () => {
  const diff = execFileSync("git", ["diff", "--name-only", "v0.1.0", "--", "src", "migrations"], { cwd: REPO, encoding: "utf8" });
  const untracked = execFileSync("git", ["ls-files", "--others", "--exclude-standard", "--", "src", "migrations"], { cwd: REPO, encoding: "utf8" });
  expect(diff + untracked).toBe("");
});
