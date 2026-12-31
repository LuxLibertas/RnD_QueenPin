// The brief's Phase 0 list of what the seed must contain, checked against the data.
import { describe, expect, it } from "vitest";
import { addDays, addMonths, startOfMonth } from "@/domain/calendar-date";
import { seedDatabase } from "@/server/seed/seed";
import { createTestDatabase } from "./helpers";

const ANCHOR = "2026-11-02";

function seeded() {
  const test = createTestDatabase();
  const summary = seedDatabase(test.db, ANCHOR);
  return { ...test, summary };
}

describe("seeding on awkward days", () => {
  it.each(["2026-10-31", "2026-12-31", "2027-01-31", "2028-02-29", "2027-03-01", "2027-03-31", "2028-03-31", "2027-03-02"])("loads on %s", (anchor) => {
    const { sqlite, db } = createTestDatabase();
    seedDatabase(db, anchor);
    const months = sqlite.prepare(`SELECT m.month, m.amount FROM cost_line_month m JOIN cost_line l ON l.id = m.cost_line_id WHERE l.name = 'Sequencing runs' ORDER BY m.month`).all();
    expect(months).toEqual([
      { month: expect.any(String), amount: 4200 },
      { month: addMonths(anchor, -1), amount: 3100 },
      { month: startOfMonth(anchor), amount: 5600 },
    ]);
  });
});

describe("seed dataset", () => {
  it("has about six people, with varied skills and leave", () => {
    const { sqlite } = seeded();
    const people = sqlite.prepare(`SELECT COUNT(*) AS count FROM person`).get() as { count: number };
    expect(people.count).toBeGreaterThanOrEqual(6);
    const skills = sqlite.prepare(`SELECT COUNT(DISTINCT skill_id) AS count FROM person_skill`).get() as { count: number };
    expect(skills.count).toBeGreaterThanOrEqual(6);
    const onLeave = sqlite.prepare(`SELECT COUNT(DISTINCT person_id) AS count FROM unavailability WHERE kind = 'leave'`).get() as { count: number };
    expect(onLeave.count).toBeGreaterThanOrEqual(2);
  });

  it("has two to three objectives: one with no project, one evolved through versions", () => {
    const { sqlite, summary } = seeded();
    const objectives = sqlite.prepare(`SELECT work_item_id AS id FROM objective`).all() as { id: string }[];
    expect(objectives.length).toBeGreaterThanOrEqual(2);
    expect(objectives.length).toBeLessThanOrEqual(3);
    const projectLinks = sqlite.prepare(`SELECT COUNT(*) AS count FROM project_objective WHERE objective_id = ?`).get(summary.objectives.stability) as { count: number };
    expect(projectLinks.count).toBe(0);
    const versions = sqlite.prepare(`SELECT MAX(version_no) AS latest FROM objective_version WHERE objective_id = ?`).get(summary.objectives.dna) as { latest: number };
    expect(versions.latest).toBeGreaterThanOrEqual(2);
  });

  it("shows moved goalposts: a target that differs between versions", () => {
    const { sqlite, summary } = seeded();
    const targets = sqlite
      .prepare(
        `SELECT DISTINCT cv.target_value AS target FROM criterion_version cv
         JOIN objective_version ov ON ov.id = cv.objective_version_id
         WHERE ov.objective_id = ? AND cv.metric LIKE 'Full-length yield%'`,
      )
      .all(summary.objectives.dna) as { target: number }[];
    expect(targets.map((row) => row.target).sort()).toEqual([40, 60]);
  });

  it("has three to four projects: one blocked, one slipping, one healthy", () => {
    const { sqlite, summary } = seeded();
    const projects = sqlite.prepare(`SELECT COUNT(*) AS count FROM project`).get() as { count: number };
    expect(projects.count).toBeGreaterThanOrEqual(3);
    expect(projects.count).toBeLessThanOrEqual(4);

    const status = (id: string) => sqlite.prepare(`SELECT status FROM work_item WHERE id = ?`).get(id) as { status: string };
    expect(status(summary.projects.kit as string).status).toBe("blocked");

    const latestHealth = (id: string) =>
      sqlite.prepare(`SELECT rating FROM progress_signal WHERE work_item_id = ? ORDER BY signal_on DESC, rowid DESC LIMIT 1`).get(id) as { rating: string };
    expect(latestHealth(summary.projects.mrna as string).rating).toBe("on_track");
    expect(latestHealth(summary.projects.lnp as string).rating).toBe("at_risk");

    const slipped = sqlite
      .prepare(`SELECT COUNT(*) AS count FROM milestone WHERE work_item_id = ? AND is_critical = 1 AND status <> 'completed' AND forecast_date > baseline_date`)
      .get(summary.projects.lnp) as { count: number };
    expect(slipped.count).toBeGreaterThan(0);
  });

  it("has decision history with a DEFER followed by a GO, and a PIVOT", () => {
    const { sqlite, summary } = seeded();
    const route = sqlite.prepare(`SELECT outcome FROM gate_decision WHERE gate_id = ? ORDER BY decided_on, rowid`).all(summary.gates.routeGate) as { outcome: string }[];
    expect(route.map((row) => row.outcome)).toEqual(["defer", "go"]);
    const pivots = sqlite.prepare(`SELECT COUNT(*) AS count FROM gate_decision WHERE outcome = 'pivot'`).get() as { count: number };
    expect(pivots.count).toBeGreaterThan(0);
  });

  it("has an open condition on a CONDITIONAL GO", () => {
    const { sqlite } = seeded();
    const rows = sqlite.prepare(`SELECT status FROM gate_condition`).all() as { status: string }[];
    expect(rows.map((row) => row.status).sort()).toEqual(["met", "open"]);
  });

  it("has a post-hoc criterion", () => {
    const { sqlite } = seeded();
    const row = sqlite.prepare(`SELECT COUNT(*) AS count FROM gate_criterion WHERE is_post_hoc = 1`).get() as { count: number };
    expect(row.count).toBeGreaterThan(0);
  });

  it("has at least one over-allocated person, using today's real-plan allocations", () => {
    const { sqlite, summary } = seeded();
    const rows = sqlite
      .prepare(
        `SELECT p.id, SUM(a.mfte) AS allocated, p.capacity_mfte AS capacity FROM allocation a
         JOIN person p ON p.id = a.person_id
         WHERE a.scenario_id IS NULL AND a.start_date <= ? AND (a.end_date IS NULL OR a.end_date >= ?)
         GROUP BY p.id HAVING allocated > capacity`,
      )
      .all(ANCHOR, ANCHOR) as { id: string }[];
    expect(rows.map((row) => row.id)).toEqual([summary.people.chiara]);
  });

  it("has a single point of failure: a skill critical work needs and only one person holds", () => {
    const { sqlite, summary } = seeded();
    const holders = sqlite
      .prepare(
        `SELECT ps.person_id FROM person_skill ps JOIN skill s ON s.id = ps.skill_id WHERE s.name = 'LC-MS'`,
      )
      .all() as { person_id: string }[];
    expect(holders.map((row) => row.person_id)).toEqual([summary.people.chiara]);
    const criticalNeeds = sqlite
      .prepare(
        `SELECT COUNT(*) AS count FROM work_item_skill wis JOIN skill s ON s.id = wis.skill_id JOIN work_item w ON w.id = wis.work_item_id
         WHERE s.name = 'LC-MS' AND w.is_critical = 1`,
      )
      .get() as { count: number };
    expect(criticalNeeds.count).toBeGreaterThan(0);
  });

  it("has under-resourced work: allocated less than required", () => {
    const { sqlite, summary } = seeded();
    const sum = (sql: string) => (sqlite.prepare(sql).get(summary.projects.kit, ANCHOR, ANCHOR) as { total: number }).total;
    const allocated = sum(`SELECT SUM(mfte) AS total FROM allocation WHERE work_item_id = ? AND scenario_id IS NULL AND start_date <= ? AND (end_date IS NULL OR end_date >= ?)`);
    const required = sum(`SELECT SUM(mfte) AS total FROM requirement WHERE work_item_id = ? AND start_date <= ? AND (end_date IS NULL OR end_date >= ?)`);
    expect(allocated).toBeLessThan(required);
  });

  it("has gates overdue, approaching and coinciding, so decision congestion is visible", () => {
    const { sqlite } = seeded();
    const undecided = sqlite
      .prepare(`SELECT forecast_date AS date FROM gate g WHERE NOT EXISTS (SELECT 1 FROM gate_decision d WHERE d.gate_id = g.id) ORDER BY forecast_date`)
      .all() as { date: string }[];
    const dates = undecided.map((row) => row.date);
    expect(dates.some((date) => date < ANCHOR)).toBe(true);
    expect(dates.some((date) => date > ANCHOR && date <= addDays(ANCHOR, 30))).toBe(true);
    const nearby = dates.filter((date) => date >= addDays(ANCHOR, 12) && date <= addDays(ANCHOR, 14));
    expect(nearby.length).toBeGreaterThanOrEqual(2);
  });

  it("has an unresolved critical risk past its review date", () => {
    const { sqlite } = seeded();
    const row = sqlite
      .prepare(`SELECT COUNT(*) AS count FROM risk WHERE status IN ('open', 'mitigating') AND probability * impact >= 15 AND review_date < ?`)
      .get(ANCHOR) as { count: number };
    expect(row.count).toBeGreaterThan(0);
  });

  it("has a stale item: an objective with no significant update for over 30 days", () => {
    const { sqlite, summary } = seeded();
    const row = sqlite
      .prepare(`SELECT MAX(occurred_at) AS latest FROM change_event WHERE work_item_id = ? AND is_significant = 1`)
      .get(summary.objectives.stability) as { latest: string };
    expect(row.latest.slice(0, 10) < addDays(ANCHOR, -30)).toBe(true);
  });

  it("has a scenario that overlays the real plan, including a removal", () => {
    const { sqlite } = seeded();
    const rows = sqlite.prepare(`SELECT mfte FROM allocation WHERE scenario_id IS NOT NULL`).all() as { mfte: number }[];
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.some((row) => row.mfte === 0)).toBe(true);
  });

  it("is reproducible: a fixed anchor gives identical data, ids included", () => {
    const first = seeded();
    const second = seeded();
    const dump = (sqlite: typeof first.sqlite) => sqlite.prepare(`SELECT * FROM change_event ORDER BY rowid`).all();
    expect(dump(first.sqlite)).toEqual(dump(second.sqlite));
  });

  it("moves with its anchor, so it never goes stale", () => {
    const { sqlite, db } = createTestDatabase();
    const anchor = "2030-06-15";
    const { gates } = seedDatabase(db, anchor);
    const row = sqlite.prepare(`SELECT forecast_date AS date FROM gate WHERE id = ?`).get(gates.scaleUpGate) as { date: string };
    expect(row.date).toBe(addDays(anchor, 12));
  });
});
