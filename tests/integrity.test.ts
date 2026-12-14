// Each rule is exercised with direct SQL, so these tests prove the database enforces it
// without any help from the service layer.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { openSqlite } from "@/server/db/client";
import { APPEND_ONLY_TABLES, EXPECTED_TRIGGERS, EXPECTED_UNIQUE_INDEXES, NO_DELETE_TABLES, REPLACE_GUARDED_KEYS } from "@/server/db/invariants";
import { applyMigrations } from "@/server/db/migrate";
import { seedDatabase } from "@/server/seed/seed";
import { closeAfterTest, createTempDir, createTestDatabase, MIGRATIONS_DIR } from "./helpers";

const NOW = "2026-01-01T00:00:00.000Z";

function insertPerson(sqlite: ReturnType<typeof createTestDatabase>["sqlite"], id = "p1") {
  sqlite.prepare(`INSERT INTO person (id, name, capacity_mfte, created_at) VALUES (?, 'Test', 1000, ?)`).run(id, NOW);
}

function insertWorkItem(sqlite: ReturnType<typeof createTestDatabase>["sqlite"], id = "w1", kind = "project") {
  sqlite
    .prepare(`INSERT INTO work_item (id, kind, name, priority, strategic_importance, status, created_at) VALUES (?, ?, 'Item', 'high', 'high', 'active', ?)`)
    .run(id, kind, NOW);
}

describe("schema invariants", () => {
  it("has every expected trigger after all migrations, so a table rebuild can't silently drop one", () => {
    const { sqlite } = createTestDatabase();
    const rows = sqlite.prepare(`SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name`).all() as { name: string }[];
    expect(rows.map((row) => row.name)).toEqual(EXPECTED_TRIGGERS);
  });

  it("has every expected partial unique index", () => {
    const { sqlite } = createTestDatabase();
    const rows = sqlite.prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%'`).all() as { name: string }[];
    const names = rows.map((row) => row.name);
    for (const index of EXPECTED_UNIQUE_INDEXES) expect(names).toContain(index);
  });

  it("enforces foreign keys on a plain connection, the way the running app opens one", () => {
    // No migrations here: the migration runner sets this pragma itself, which would hide a mistake in openSqlite.
    const sqlite = closeAfterTest(openSqlite(":memory:"));
    expect(sqlite.pragma("foreign_keys", { simple: true })).toBe(1);
  });

  it("keeps the database to a single file: a rollback journal, not WAL", () => {
    // Needs a real file: an in-memory database always reports "memory".
    const dir = createTempDir();
    const dbPath = path.join(dir, "rnd.sqlite");
    const sqlite = closeAfterTest(openSqlite(dbPath));
    expect(sqlite.pragma("journal_mode", { simple: true })).toBe("delete");
    applyMigrations(sqlite, MIGRATIONS_DIR);
    sqlite.prepare(`INSERT INTO person (id, name, capacity_mfte, created_at) VALUES ('p1', 'X', 1000, ?)`).run(NOW);
    expect(fs.readdirSync(dir)).toEqual(["rnd.sqlite"]);
  });

  it("uses RESTRICT on every foreign key, with no cascades", () => {
    const { sqlite } = createTestDatabase();
    const tables = sqlite.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`).all() as { name: string }[];
    const actions = tables.flatMap(({ name }) =>
      (sqlite.pragma(`foreign_key_list("${name}")`) as { on_delete: string }[]).map((fk) => fk.on_delete),
    );
    expect(actions.length).toBeGreaterThan(30);
    expect(new Set(actions)).toEqual(new Set(["RESTRICT"]));
  });
});

describe("referential integrity", () => {
  it("rejects a child row pointing at nothing", () => {
    const { sqlite } = createTestDatabase();
    expect(() =>
      sqlite.prepare(`INSERT INTO milestone (id, work_item_id, name, created_at) VALUES ('m1', 'missing', 'X', ?)`).run(NOW),
    ).toThrow(/FOREIGN KEY/);
  });

  it("stops one id being both an objective and a project", () => {
    const { sqlite } = createTestDatabase();
    insertWorkItem(sqlite, "w1", "project");
    expect(() => sqlite.prepare(`INSERT INTO objective (work_item_id) VALUES ('w1')`).run()).toThrow(/FOREIGN KEY/);
  });

  it("rejects a status from the other kind's vocabulary", () => {
    const { sqlite } = createTestDatabase();
    expect(() =>
      sqlite
        .prepare(`INSERT INTO work_item (id, kind, name, priority, strategic_importance, status, created_at) VALUES ('w1', 'objective', 'X', 'high', 'high', 'blocked', ?)`)
        .run(NOW),
    ).toThrow(/CHECK/);
  });

  it("rejects a health rating on an objective", () => {
    const { sqlite } = createTestDatabase();
    insertWorkItem(sqlite, "o1", "objective");
    expect(() =>
      sqlite
        .prepare(`INSERT INTO progress_signal (id, work_item_id, work_item_kind, rating, note, signal_on, created_at) VALUES ('s1', 'o1', 'objective', 'on_track', 'x', '2026-01-01', ?)`)
        .run(NOW),
    ).toThrow(/CHECK/);
  });

  it("requires exactly one end on each side of a dependency", () => {
    const { sqlite } = createTestDatabase();
    insertWorkItem(sqlite, "w1");
    insertWorkItem(sqlite, "w2");
    const insert = sqlite.prepare(
      `INSERT INTO dependency (id, type, blocker_work_item_id, blocker_milestone_id, blocked_work_item_id, blocked_milestone_id, created_at) VALUES (?, 'requires_completion', ?, NULL, ?, NULL, ?)`,
    );
    expect(() => insert.run("d1", null, "w2", NOW)).toThrow(/CHECK/);
    expect(() => insert.run("d2", "w1", "w1", NOW)).toThrow(/CHECK/);
    expect(() => insert.run("d3", "w1", "w2", NOW)).not.toThrow();
  });

  it("requires evidence links to have exactly one target", () => {
    const { sqlite } = createTestDatabase();
    sqlite.prepare(`INSERT INTO evidence (id, kind, title, recorded_on, created_at) VALUES ('e1', 'summary', 'X', '2026-01-01', ?)`).run(NOW);
    expect(() => sqlite.prepare(`INSERT INTO evidence_link (id, evidence_id) VALUES ('l1', 'e1')`).run()).toThrow(/CHECK/);
  });
});

describe("calendar dates", () => {
  it.each(["2026-02-30", "2026-13-01", "26-01-01", "2026-01-01T00:00:00Z", "now", ""])("rejects %j", (bad) => {
    const { sqlite } = createTestDatabase();
    insertWorkItem(sqlite);
    expect(() =>
      sqlite.prepare(`INSERT INTO milestone (id, work_item_id, name, baseline_date, created_at) VALUES ('m1', 'w1', 'X', ?, ?)`).run(bad, NOW),
    ).toThrow();
  });

  it("accepts a real date and NULL", () => {
    const { sqlite } = createTestDatabase();
    insertWorkItem(sqlite);
    const insert = sqlite.prepare(`INSERT INTO milestone (id, work_item_id, name, baseline_date, created_at) VALUES (?, 'w1', 'X', ?, ?)`);
    expect(() => insert.run("m1", "2028-02-29", NOW)).not.toThrow();
    expect(() => insert.run("m2", null, NOW)).not.toThrow();
  });

  it("rejects a range that ends before it starts", () => {
    const { sqlite } = createTestDatabase();
    insertPerson(sqlite);
    expect(() =>
      sqlite
        .prepare(`INSERT INTO unavailability (id, person_id, kind, start_date, end_date, created_at) VALUES ('u1', 'p1', 'leave', '2026-02-01', '2026-01-01', ?)`)
        .run(NOW),
    ).toThrow(/CHECK/);
  });
});

describe("allocations", () => {
  function setup() {
    const test = createTestDatabase();
    insertPerson(test.sqlite);
    insertWorkItem(test.sqlite);
    test.sqlite.prepare(`INSERT INTO scenario (id, name, created_at) VALUES ('s1', 'What-if', ?)`).run(NOW);
    const insert = (id: string, start: string, end: string | null, mfte = 500, scenario: string | null = null) =>
      test.sqlite
        .prepare(`INSERT INTO allocation (id, person_id, work_item_id, scenario_id, start_date, end_date, mfte, created_at) VALUES (?, 'p1', 'w1', ?, ?, ?, ?, ?)`)
        .run(id, scenario, start, end, mfte, NOW);
    return { ...test, insert };
  }

  it("rejects a duplicate real-plan period, although SQLite treats NULLs as distinct in UNIQUE", () => {
    const { insert } = setup();
    insert("a1", "2026-01-01", "2026-03-31");
    expect(() => insert("a2", "2026-01-01", "2026-03-31")).toThrow(/Overlapping|UNIQUE/);
  });

  it("rejects overlapping ranges with different start dates", () => {
    const { insert } = setup();
    insert("a1", "2026-01-01", "2026-03-31");
    expect(() => insert("a2", "2026-03-31", "2026-06-30")).toThrow(/Overlapping/);
  });

  it("treats an open-ended allocation as overlapping anything later", () => {
    const { insert } = setup();
    insert("a1", "2026-01-01", null);
    expect(() => insert("a2", "2030-01-01", "2030-12-31")).toThrow(/Overlapping/);
  });

  it("allows adjacent ranges", () => {
    const { insert } = setup();
    insert("a1", "2026-01-01", "2026-03-31");
    expect(() => insert("a2", "2026-04-01", "2026-06-30")).not.toThrow();
  });

  it("lets a scenario overlap the real plan, but not itself", () => {
    const { insert } = setup();
    insert("a1", "2026-01-01", null);
    expect(() => insert("a2", "2026-01-01", "2026-06-30", 300, "s1")).not.toThrow();
    expect(() => insert("a3", "2026-02-01", "2026-03-01", 300, "s1")).toThrow(/Overlapping/);
  });

  it("rejects an update that creates an overlap, but allows editing a row in place", () => {
    const { sqlite, insert } = setup();
    insert("a1", "2026-01-01", "2026-03-31");
    insert("a2", "2026-04-01", "2026-06-30");
    expect(() => sqlite.prepare(`UPDATE allocation SET end_date = '2026-04-15' WHERE id = 'a1'`).run()).toThrow(/Overlapping/);
    expect(() => sqlite.prepare(`UPDATE allocation SET mfte = 600 WHERE id = 'a1'`).run()).not.toThrow();
  });

  it("allows zero mFTE only in a scenario, where it means removed", () => {
    const { insert } = setup();
    expect(() => insert("a1", "2026-01-01", null, 0)).toThrow(/CHECK/);
    expect(() => insert("a2", "2026-01-01", null, 0, "s1")).not.toThrow();
  });

  it("rejects negative capacity and capacity above one FTE", () => {
    const { sqlite } = setup();
    const insert = sqlite.prepare(`INSERT INTO person (id, name, capacity_mfte, created_at) VALUES (?, 'X', ?, ?)`);
    expect(() => insert.run("p2", -1, NOW)).toThrow(/CHECK/);
    expect(() => insert.run("p3", 1001, NOW)).toThrow(/CHECK/);
    expect(() => insert.run("p4", 0, NOW)).not.toThrow();
  });
});

describe("history is never lost", () => {
  /** A seeded database has at least one row in every history table, so these triggers really get exercised. */
  function seeded() {
    const test = createTestDatabase();
    seedDatabase(test.db, "2026-11-02");
    return test;
  }

  it.each(APPEND_ONLY_TABLES)("%s rejects UPDATE and DELETE", (table) => {
    const { sqlite } = seeded();
    const before = sqlite.prepare(`SELECT COUNT(*) AS count FROM "${table}"`).get() as { count: number };
    expect(before.count).toBeGreaterThan(0);
    const column = (sqlite.pragma(`table_info("${table}")`) as { name: string }[])[0]?.name as string;
    expect(() => sqlite.prepare(`UPDATE "${table}" SET "${column}" = "${column}"`).run()).toThrow(/append-only/);
    expect(() => sqlite.prepare(`DELETE FROM "${table}"`).run()).toThrow(/append-only/);
    const after = sqlite.prepare(`SELECT COUNT(*) AS count FROM "${table}"`).get() as { count: number };
    expect(after.count).toBe(before.count);
  });

  it.each(NO_DELETE_TABLES)("%s can't be deleted", (table) => {
    const { sqlite } = seeded();
    expect(() => sqlite.prepare(`DELETE FROM "${table}"`).run()).toThrow(/cannot be deleted/);
  });

  describe("replacing a row", () => {
    const quoted = (columns: readonly string[]) => columns.map((column) => `"${column}"`).join(", ");
    const params = (columns: readonly string[]) => columns.map((column) => `@${column}`).join(", ");

    it.each([...APPEND_ONLY_TABLES, ...NO_DELETE_TABLES])("%s refuses INSERT OR REPLACE, and keeps the row", (table) => {
      const { sqlite } = seeded();
      const row = sqlite.prepare(`SELECT * FROM "${table}" LIMIT 1`).get() as Record<string, unknown>;
      const columns = Object.keys(row);
      const before = JSON.stringify(sqlite.prepare(`SELECT * FROM "${table}"`).all());
      expect(() => sqlite.prepare(`INSERT OR REPLACE INTO "${table}" (${quoted(columns)}) VALUES (${params(columns)})`).run(row)).toThrow(/cannot be replaced/);
      expect(JSON.stringify(sqlite.prepare(`SELECT * FROM "${table}"`).all())).toBe(before);
    });

    it("objective_version refuses a replace through its unique version number", () => {
      const { sqlite } = seeded();
      const row = sqlite.prepare(`SELECT * FROM objective_version LIMIT 1`).get() as Record<string, unknown>;
      const columns = Object.keys(row);
      const clash = { ...row, id: "a-new-id" };
      expect(() => sqlite.prepare(`INSERT OR REPLACE INTO objective_version (${quoted(columns)}) VALUES (${params(columns)})`).run(clash)).toThrow(/cannot be replaced/);
    });

    it.each(NO_DELETE_TABLES)("%s refuses UPDATE OR REPLACE onto another row's key", (table) => {
      const { sqlite } = seeded();
      const key = REPLACE_GUARDED_KEYS[table][0]?.[0] as string;
      const rows = sqlite.prepare(`SELECT "${key}" AS key FROM "${table}" LIMIT 2`).all() as { key: string }[];
      expect(rows.length).toBe(2);
      expect(() => sqlite.prepare(`UPDATE OR REPLACE "${table}" SET "${key}" = ? WHERE "${key}" = ?`).run(rows[0]?.key, rows[1]?.key)).toThrow(/cannot be replaced/);
    });

    it("still lets the ordinary edits through", () => {
      const { sqlite } = seeded();
      expect(() => sqlite.prepare(`UPDATE person SET name = name`).run()).not.toThrow();
      expect(() => sqlite.prepare(`UPDATE work_item SET name = name`).run()).not.toThrow();
    });
  });

  it("keeps a gate and its decisions when the gate's parent is restructured", () => {
    const { sqlite, db } = createTestDatabase();
    const { gates, projects } = seedDatabase(db, "2026-11-02");
    sqlite.prepare(`UPDATE gate SET work_item_id = ? WHERE id = ?`).run(projects.kit, gates.cappingGate);
    const decisions = sqlite.prepare(`SELECT COUNT(*) AS count FROM gate_decision WHERE gate_id = ?`).get(gates.cappingGate) as { count: number };
    expect(decisions.count).toBe(2);
  });
});

describe("baseline guard", () => {
  function setup() {
    const test = createTestDatabase();
    insertWorkItem(test.sqlite);
    test.sqlite.prepare(`INSERT INTO milestone (id, work_item_id, name, baseline_date, created_at) VALUES ('m1', 'w1', 'X', '2026-03-01', ?)`).run(NOW);
    const rebaseline = (id: string, oldDate: string, newDate: string) =>
      test.sqlite
        .prepare(`INSERT INTO rebaseline (id, milestone_id, field, old_date, new_date, reason, created_at) VALUES (?, 'm1', 'date', ?, ?, 'Scope change', ?)`)
        .run(id, oldDate, newDate, NOW);
    const setBaseline = (date: string | null) => test.sqlite.prepare(`UPDATE milestone SET baseline_date = ? WHERE id = 'm1'`).run(date);
    return { ...test, rebaseline, setBaseline };
  }

  it("refuses a direct change", () => {
    const { setBaseline } = setup();
    expect(() => setBaseline("2026-04-01")).toThrow(/logged re-baseline/);
  });

  it("refuses clearing a baseline", () => {
    const { setBaseline } = setup();
    expect(() => setBaseline(null)).toThrow(/logged re-baseline/);
  });

  it("allows the change a re-baseline row records", () => {
    const { rebaseline, setBaseline } = setup();
    rebaseline("r1", "2026-03-01", "2026-04-01");
    expect(() => setBaseline("2026-04-01")).not.toThrow();
  });

  it("refuses a date other than the one recorded", () => {
    const { rebaseline, setBaseline } = setup();
    rebaseline("r1", "2026-03-01", "2026-04-01");
    expect(() => setBaseline("2026-05-01")).toThrow(/logged re-baseline/);
  });

  it("can't be replayed: an old re-baseline row doesn't authorise moving back and forth", () => {
    const { rebaseline, setBaseline } = setup();
    rebaseline("r1", "2026-03-01", "2026-04-01");
    setBaseline("2026-04-01");
    rebaseline("r2", "2026-04-01", "2026-03-01");
    setBaseline("2026-03-01");
    expect(() => setBaseline("2026-04-01")).toThrow(/logged re-baseline/);
  });

  it("allows setting a first baseline, which is committing, not re-baselining", () => {
    const { sqlite } = setup();
    sqlite.prepare(`INSERT INTO milestone (id, work_item_id, name, created_at) VALUES ('m2', 'w1', 'Y', ?)`).run(NOW);
    expect(() => sqlite.prepare(`UPDATE milestone SET baseline_date = '2026-05-01' WHERE id = 'm2'`).run()).not.toThrow();
  });

  it("guards gate and project baselines too", () => {
    const { sqlite } = setup();
    sqlite.prepare(`INSERT INTO gate (id, work_item_id, name, baseline_date, created_at) VALUES ('g1', 'w1', 'G', '2026-03-01', ?)`).run(NOW);
    sqlite.prepare(`INSERT INTO project (work_item_id, baseline_start_date, baseline_end_date) VALUES ('w1', '2026-01-01', '2026-12-31')`).run();
    expect(() => sqlite.prepare(`UPDATE gate SET baseline_date = '2026-04-01' WHERE id = 'g1'`).run()).toThrow(/logged re-baseline/);
    expect(() => sqlite.prepare(`UPDATE project SET baseline_end_date = '2027-01-31' WHERE work_item_id = 'w1'`).run()).toThrow(/logged re-baseline/);
    expect(() => sqlite.prepare(`UPDATE project SET baseline_start_date = '2026-02-01' WHERE work_item_id = 'w1'`).run()).toThrow(/logged re-baseline/);
  });

  it("leaves the forecast free to move", () => {
    const { sqlite } = setup();
    expect(() => sqlite.prepare(`UPDATE milestone SET forecast_date = '2026-09-01' WHERE id = 'm1'`).run()).not.toThrow();
  });
});

describe("budget guard", () => {
  function setup() {
    const test = createTestDatabase();
    insertWorkItem(test.sqlite);
    insertWorkItem(test.sqlite, "w2");
    const budget = (id: string, supersedes: string | null, reason = "", workItem = "w1") =>
      test.sqlite
        .prepare(`INSERT INTO budget_baseline (id, work_item_id, set_on, reason, supersedes_id, total, amounts, created_at) VALUES (?, ?, '2026-01-01', ?, ?, 100, '[]', ?)`)
        .run(id, workItem, reason, supersedes, NOW);
    return { ...test, budget };
  }

  it("allows a first budget and a re-baseline of the standing one", () => {
    const { budget } = setup();
    budget("b1", null);
    expect(() => budget("b2", "b1", "Scope added")).not.toThrow();
    expect(() => budget("b3", "b2", "Again")).not.toThrow();
  });

  it("refuses a second budget that supersedes nothing", () => {
    const { budget } = setup();
    budget("b1", null);
    expect(() => budget("b2", null)).toThrow(/re-baseline of the budget in force/);
  });

  it("refuses superseding a budget that is no longer in force", () => {
    const { budget } = setup();
    budget("b1", null);
    budget("b2", "b1", "Scope added");
    expect(() => budget("b3", "b1", "Branching history")).toThrow(/re-baseline of the budget in force/);
  });

  it("refuses superseding another work item's budget", () => {
    const { budget } = setup();
    budget("b1", null);
    expect(() => budget("b2", "b1", "Wrong item", "w2")).toThrow(/re-baseline of the budget in force/);
  });

  it("refuses a re-baseline with no reason", () => {
    const { budget } = setup();
    budget("b1", null);
    expect(() => budget("b2", "b1", "  ")).toThrow(/CHECK constraint failed/);
  });

  it("refuses amounts that aren't a JSON array, and a negative total", () => {
    const { sqlite } = setup();
    const insert = (amounts: string, total: number) =>
      sqlite
        .prepare(`INSERT INTO budget_baseline (id, work_item_id, set_on, total, amounts, created_at) VALUES ('b1', 'w1', '2026-01-01', ?, ?, ?)`)
        .run(total, amounts, NOW);
    expect(() => insert("{}", 0)).toThrow(/CHECK constraint failed/);
    expect(() => insert("not json", 0)).toThrow(/CHECK constraint failed/);
    expect(() => insert("[]", -1)).toThrow(/CHECK constraint failed/);
  });
});

describe("cost lines and rates", () => {
  function setup() {
    const test = createTestDatabase();
    insertWorkItem(test.sqlite);
    insertPerson(test.sqlite);
    const line = (values: { id?: string; profile?: string; timing?: string; amount?: number | null; from?: string | null; to?: string | null; category?: string }) =>
      test.sqlite
        .prepare(
          `INSERT INTO cost_line (id, work_item_id, name, category, profile, timing, amount, from_month, to_month, created_at) VALUES (?, 'w1', 'Line', ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          values.id ?? "c1",
          values.category ?? "materials",
          values.profile ?? "monthly",
          values.timing ?? "set_months",
          values.amount === undefined ? 100 : values.amount,
          values.from === undefined ? "2026-01-01" : values.from,
          values.to === undefined ? "2026-03-01" : values.to,
          NOW,
        );
    return { ...test, line };
  }

  it("accepts a well-formed line of either timing", () => {
    const { line } = setup();
    expect(() => line({})).not.toThrow();
    expect(() => line({ id: "c2", timing: "follows_work", from: null, to: null })).not.toThrow();
    expect(() => line({ id: "c3", profile: "custom", amount: null })).not.toThrow();
  });

  it.each([
    ["an unknown category", { category: "salaries" }],
    ["an unknown profile", { profile: "quarterly" }],
    ["a custom line with an amount", { profile: "custom", amount: 100 }],
    ["a non-custom line without an amount", { amount: null }],
    ["a custom line that follows the work", { profile: "custom", amount: null, timing: "follows_work", from: null, to: null }],
    ["set months with no months", { from: null, to: null }],
    ["following the work with months", { timing: "follows_work" }],
    ["a month that isn't the first", { from: "2026-01-15" }],
    ["months in the wrong order", { from: "2026-04-01", to: "2026-03-01" }],
    ["a negative amount", { amount: -1 }],
    ["an amount over the ceiling", { amount: 1_000_000_001 }],
  ])("refuses %s", (_label, values) => {
    const { line } = setup();
    expect(() => line(values)).toThrow(/CHECK constraint failed/);
  });

  it("refuses a custom month that isn't the first, or a negative amount", () => {
    const { sqlite, line } = setup();
    line({ profile: "custom", amount: null });
    const month = (value: string, amount: number) => sqlite.prepare(`INSERT INTO cost_line_month (cost_line_id, month, amount) VALUES ('c1', ?, ?)`).run(value, amount);
    expect(() => month("2026-01-02", 10)).toThrow(/CHECK constraint failed/);
    expect(() => month("2026-01-01", -10)).toThrow(/CHECK constraint failed/);
    expect(() => month("2026-01-01", 10)).not.toThrow();
  });

  it("keeps a line's id fixed", () => {
    const { sqlite, line } = setup();
    line({});
    expect(() => sqlite.prepare(`UPDATE cost_line SET id = 'c9' WHERE id = 'c1'`).run()).toThrow(/a key never changes/);
  });

  it("holds one rate per person and month, dated from a first of the month", () => {
    const { sqlite } = setup();
    const rate = (id: string, from: string, cost: number) =>
      sqlite.prepare(`INSERT INTO person_cost_rate (id, person_id, effective_from, monthly_cost, created_at) VALUES (?, 'p1', ?, ?, ?)`).run(id, from, cost, NOW);
    rate("r1", "2026-01-01", 6000);
    expect(() => rate("r2", "2026-01-01", 6500)).toThrow(/UNIQUE/);
    expect(() => rate("r3", "2026-02-15", 6500)).toThrow(/CHECK constraint failed/);
    expect(() => rate("r4", "2026-03-01", -1)).toThrow(/CHECK constraint failed/);
  });
});

describe("gate pre-registration", () => {
  function setup() {
    const test = createTestDatabase();
    insertWorkItem(test.sqlite);
    test.sqlite
      .prepare(`INSERT INTO gate (id, work_item_id, name, criteria_locked_at, created_at) VALUES ('g1', 'w1', 'G', '2026-02-01T00:00:00.000Z', ?)`)
      .run(NOW);
    const insert = (id: string, createdAt: string, isPostHoc: number, reason: string | null) =>
      test.sqlite
        .prepare(`INSERT INTO gate_criterion (id, gate_id, description, is_post_hoc, post_hoc_reason, created_at) VALUES (?, 'g1', 'C', ?, ?, ?)`)
        .run(id, isPostHoc, reason, createdAt);
    return { ...test, insert };
  }

  it("refuses a criterion added after the lock unless it's marked post-hoc", () => {
    const { insert } = setup();
    expect(() => insert("c1", "2026-03-01T00:00:00.000Z", 0, null)).toThrow(/post-hoc/);
    expect(() => insert("c2", "2026-03-01T00:00:00.000Z", 1, "Assay changed")).not.toThrow();
  });

  it("accepts a pre-lock criterion even when inserted after the gate, so imports replay correctly", () => {
    const { insert } = setup();
    expect(() => insert("c1", "2026-01-15T00:00:00.000Z", 0, null)).not.toThrow();
  });

  it("requires a reason on a post-hoc criterion", () => {
    const { insert } = setup();
    expect(() => insert("c1", "2026-03-01T00:00:00.000Z", 1, null)).toThrow(/CHECK/);
  });

  it("refuses to unlock or re-date a lock", () => {
    const { sqlite } = setup();
    expect(() => sqlite.prepare(`UPDATE gate SET criteria_locked_at = NULL WHERE id = 'g1'`).run()).toThrow(/stay locked/);
    expect(() => sqlite.prepare(`UPDATE gate SET criteria_locked_at = '2027-01-01T00:00:00.000Z' WHERE id = 'g1'`).run()).toThrow(/stay locked/);
  });
});

describe("milestone status", () => {
  it("keeps Completed and an actual date in step", () => {
    const { sqlite } = createTestDatabase();
    insertWorkItem(sqlite);
    const insert = sqlite.prepare(`INSERT INTO milestone (id, work_item_id, name, status, actual_date, created_at) VALUES (?, 'w1', 'X', ?, ?, ?)`);
    expect(() => insert.run("m1", "completed", null, NOW)).toThrow(/CHECK/);
    expect(() => insert.run("m2", "in_progress", "2026-01-01", NOW)).toThrow(/CHECK/);
    expect(() => insert.run("m3", "completed", "2026-01-01", NOW)).not.toThrow();
  });

  it("doesn't store Delayed, which is derived from dates", () => {
    const { sqlite } = createTestDatabase();
    insertWorkItem(sqlite);
    expect(() =>
      sqlite.prepare(`INSERT INTO milestone (id, work_item_id, name, status, created_at) VALUES ('m1', 'w1', 'X', 'delayed', ?)`).run(NOW),
    ).toThrow(/CHECK/);
  });
});
