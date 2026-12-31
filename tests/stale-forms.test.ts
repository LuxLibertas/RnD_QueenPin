// A form opened before somebody else's change must not put the old values back. The extension makes that ordinary: an
// AI can change a record while its panel is open.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { updateGateAction, moveGateForecastAction, recordDecisionAction, setGateMilestonesAction } from "@/app/gates/actions";
import { moveMilestoneForecastAction, setMilestoneStatusAction, updateMilestoneAction } from "@/app/milestones/actions";
import { reviseObjectiveAction, setHypothesisStatusAction, updateObjectiveAction } from "@/app/objectives/actions";
import { updatePersonAction } from "@/app/people/actions";
import { updateProjectAction } from "@/app/projects/actions";
import { recordLogDecisionAction, updateEvidenceAction, updateRiskAction } from "@/app/risks-decisions/actions";
import { savePreferences } from "@/app/settings/actions";
import { updateCostLineAction } from "@/app/timeline/finance-actions";
import { DEFAULT_SETTINGS } from "@/domain/settings";
import { closeConnection, getConnection, openSqlite } from "@/server/db/client";
import { applyMigrations } from "@/server/db/migrate";
import { getGateDetail, getMilestoneDetail, getObjectiveDetail, getPersonDetail, getProjectDetail } from "@/server/queries/details";
import { listEvidence } from "@/server/queries/evidence";
import { getDecisionLog, getRiskRegister } from "@/server/queries/register";
import { formRevision } from "@/server/revision";
import { seedDatabase, type SeedSummary } from "@/server/seed/seed";
import type { ActionResult } from "@/ui/action-result";
import { createTempDir, MIGRATIONS_DIR } from "./helpers";

const refreshed = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ revalidatePath: refreshed }));
vi.mock("next/navigation", () => ({ redirect: () => {} }));

const TODAY = "2026-11-02";
let seed: SeedSummary;
let template: string | null = null;
let previousPath: string | undefined;

beforeEach(() => {
  previousPath = process.env.RND_DB_PATH;
  const file = path.join(createTempDir(), "rnd.sqlite");
  process.env.RND_DB_PATH = file;
  const sqlite = openSqlite(file);
  applyMigrations(sqlite, MIGRATIONS_DIR);
  sqlite.close();
  seed = seedDatabase(getConnection().db, TODAY);
  refreshed.mockClear();
  template = file;
});

afterEach(() => {
  closeConnection();
  if (previousPath === undefined) delete process.env.RND_DB_PATH;
  else process.env.RND_DB_PATH = previousPath;
  template = null;
});

type Action = (previous: ActionResult, formData: FormData) => Promise<ActionResult>;

function submit(action: Action, values: Record<string, string | string[] | null>): Promise<ActionResult> {
  const formData = new FormData();
  for (const [name, value] of Object.entries(values)) for (const item of value === null ? [] : [value].flat()) formData.append(name, item);
  return action({ status: "idle" }, formData);
}

/** Straight into the database, as another program's save would arrive. */
const change = (sql: string, ...params: string[]) => getConnection().sqlite.prepare(sql).run(...params);
const count = (table: string) => getConnection().sqlite.prepare(`SELECT count(*) FROM ${table}`).pluck().get() as number;
const idOf = (table: string, column: string, value: string) => getConnection().sqlite.prepare(`SELECT id FROM ${table} WHERE ${column} = ?`).pluck().get(value) as string;

interface Case {
  action: Action;
  /** The form as opened: its stored values and its revision. */
  open: () => Record<string, string | string[] | null>;
  /** Somebody else's change to what the form would overwrite. */
  meanwhile: () => void;
}

const db = () => getConnection().db;
const project = () => getProjectDetail(db(), seed.projects.mrna as string)!;
const objective = () => getObjectiveDetail(db(), seed.objectives.dna as string)!;
const milestone = () => getMilestoneDetail(db(), idOf("milestone", "name", "Formulation specification"))!;
const gate = () => getGateDetail(db(), idOf("gate", "name", "Formulation go/no-go"), TODAY)!;
const decidedGate = () => getGateDetail(db(), idOf("gate", "name", "Process lock review"), TODAY)!;
const identity = (item: { ref: { id: string; name: string; status: string }; ownerId: string | null; priority: string; strategicImportance: string; revision: string }) => ({
  id: item.ref.id,
  name: item.ref.name,
  ownerId: item.ownerId,
  priority: item.priority,
  strategicImportance: item.strategicImportance,
  status: item.ref.status,
  revision: item.revision,
});

const CASES: Record<string, Case> = {
  "an objective": { action: updateObjectiveAction, open: () => identity(objective()), meanwhile: () => change(`UPDATE work_item SET priority = 'low' WHERE id = ?`, objective().ref.id) },
  "an objective's dates": { action: updateObjectiveAction, open: () => identity(objective()), meanwhile: () => change(`UPDATE objective SET review_date = '2027-05-05' WHERE work_item_id = ?`, objective().ref.id) },
  "a new version of an objective": {
    action: reviseObjectiveAction,
    open: () => ({ id: objective().ref.id, description: "", rationale: "", targetOutcome: "", reason: "Mine", revision: objective().versionRevision }),
    meanwhile: () => void submit(reviseObjectiveAction, { id: objective().ref.id, description: "Theirs", rationale: "", targetOutcome: "", reason: "Theirs" }),
  },
  "a hypothesis's status": {
    action: setHypothesisStatusAction,
    open: () => ({ hypothesisId: objective().hypotheses[0]!.id, status: "open", reason: "Mine", revision: objective().hypotheses[0]!.revision }),
    meanwhile: () => change(`UPDATE hypothesis SET status = 'abandoned', status_reason = 'Theirs' WHERE id = ?`, objective().hypotheses[0]!.id),
  },
  "a project": { action: updateProjectAction, open: () => identity(project()), meanwhile: () => change(`UPDATE project SET deliverables = 'Theirs' WHERE work_item_id = ?`, project().ref.id) },
  "a milestone": { action: updateMilestoneAction, open: () => ({ id: milestone().id, name: "Mine", revision: milestone().revision }), meanwhile: () => change(`UPDATE milestone SET description = 'Theirs' WHERE id = ?`, milestone().id) },
  "a milestone's forecast": {
    action: moveMilestoneForecastAction,
    open: () => ({ id: milestone().id, forecastDate: "2027-01-10", why: "Mine", revision: milestone().revision }),
    meanwhile: () => change(`UPDATE milestone SET forecast_date = '2027-02-02' WHERE id = ?`, milestone().id),
  },
  "a milestone's status": {
    action: setMilestoneStatusAction,
    open: () => ({ id: milestone().id, status: "in_progress", why: "Mine", revision: milestone().revision }),
    meanwhile: () => change(`UPDATE milestone SET status = 'blocked' WHERE id = ?`, milestone().id),
  },
  "a gate": { action: updateGateAction, open: () => ({ id: gate().id, name: "Mine", revision: gate().revision }), meanwhile: () => change(`UPDATE gate SET owner_recommendation = 'Theirs' WHERE id = ?`, gate().id) },
  "a gate's decision date": {
    action: moveGateForecastAction,
    open: () => ({ id: gate().id, forecastDate: "2027-01-10", why: "Mine", revision: gate().revision }),
    meanwhile: () => change(`UPDATE gate SET forecast_date = '2027-02-02' WHERE id = ?`, gate().id),
  },
  "a gate's milestones": {
    action: setGateMilestonesAction,
    open: () => ({ id: gate().id, milestoneIds: [], revision: gate().milestonesRevision }),
    meanwhile: () => void submit(setGateMilestonesAction, { id: gate().id, milestoneIds: gate().siblingMilestones.map((row) => row.id) }),
  },
  "a gate decision's correction": {
    action: recordDecisionAction,
    open: () => {
      const decision = decidedGate().decisions[0]!;
      return { id: decidedGate().id, supersedesId: decision.id, outcome: "go", rationale: "Mine", decidedOn: TODAY, correctionReason: "Mine", revision: decision.revision };
    },
    meanwhile: () => void submit(recordDecisionAction, { id: decidedGate().id, supersedesId: decidedGate().decisions[0]!.id, outcome: "go", rationale: "Theirs", decidedOn: TODAY, correctionReason: "Theirs" }),
  },
  "a decision's correction": {
    action: recordLogDecisionAction,
    open: () => {
      const entry = getDecisionLog(db()).find((row) => row.kind === "log" && !row.isCorrected)!;
      return { supersedesId: entry.id, title: "Mine", category: entry.category, rationale: "Mine", decidedOn: TODAY, correctionReason: "Mine", revision: entry.revision };
    },
    meanwhile: () => {
      const entry = getDecisionLog(db()).find((row) => row.kind === "log" && !row.isCorrected)!;
      void submit(recordLogDecisionAction, { supersedesId: entry.id, title: "Theirs", category: entry.category, rationale: "Theirs", decidedOn: TODAY, correctionReason: "Theirs" });
    },
  },
  "a risk": {
    action: updateRiskAction,
    open: () => {
      const risk = getRiskRegister(db())[0]!;
      return { id: risk.id, description: "Mine", probability: "1", impact: "1", status: "open", revision: risk.revision };
    },
    meanwhile: () => change(`UPDATE risk SET mitigation = 'Theirs' WHERE id = ?`, getRiskRegister(db())[0]!.id),
  },
  evidence: {
    action: updateEvidenceAction,
    open: () => {
      const evidence = listEvidence(db())[0]!;
      return { id: evidence.id, title: "Mine", kind: evidence.kind, recordedOn: TODAY, revision: evidence.revision };
    },
    meanwhile: () => change(`UPDATE evidence SET summary = 'Theirs' WHERE id = ?`, listEvidence(db())[0]!.id),
  },
  "a person": {
    action: updatePersonAction,
    open: () => ({ id: seed.people.anika as string, name: "Mine", capacity: "100", revision: getPersonDetail(db(), seed.people.anika as string)!.revision }),
    meanwhile: () => change(`DELETE FROM person_skill WHERE person_id = ?`, seed.people.anika as string),
  },
  "a cost line": {
    action: updateCostLineAction,
    open: () => {
      const id = idOf("cost_line", "name", "Sequencing runs");
      return { lineId: id, name: "Mine", category: "materials", profile: "monthly", timing: "follows_work", amount: "10", revision: formRevision(db(), "costLine", id) };
    },
    meanwhile: () => change(`UPDATE cost_line_month SET amount = 1 WHERE cost_line_id = ?`, idOf("cost_line", "name", "Sequencing runs")),
  },
  settings: {
    action: savePreferences,
    open: () => ({ ...Object.fromEntries(Object.entries(DEFAULT_SETTINGS).map(([key, value]) => [key, value === null ? null : String(value)])), revision: formRevision(db(), "settings", "1") }),
    meanwhile: () => void submit(savePreferences, { ...Object.fromEntries(Object.entries(DEFAULT_SETTINGS).map(([key, value]) => [key, value === null ? null : String(value)])), staleAfterDays: "99" }),
  },
};

describe.each(Object.entries(CASES))("a form for %s", (_label, { action, open, meanwhile }) => {
  it("saves when nothing has changed since it was opened", async () => {
    expect(await submit(action, open())).toMatchObject({ status: "success" });
  });

  it("saves nothing once somebody else has changed it, and refreshes the page behind", async () => {
    const form = open();
    meanwhile();
    refreshed.mockClear();
    const before = fs.readFileSync(template as string);
    expect(await submit(action, form)).toEqual({ status: "error", message: "This has changed since you opened it. Nothing was saved. Close this panel and open it again." });
    expect(fs.readFileSync(template as string).equals(before)).toBe(true);
    expect(refreshed).toHaveBeenCalled();
  });
});

describe("the check", () => {
  it("ignores changes to things the form doesn't overwrite", async () => {
    const form = { ...identity(project()), name: "Renamed" };
    change(`INSERT INTO progress_signal (id, work_item_id, work_item_kind, rating, note, signal_on, created_at) SELECT 'new-signal', work_item_id, work_item_kind, rating, note, signal_on, created_at FROM progress_signal WHERE work_item_id = ? LIMIT 1`, project().ref.id);
    expect(await submit(updateProjectAction, form)).toMatchObject({ status: "success" });
  });

  it("refuses a revision it can't read, rather than skipping the check", async () => {
    expect(await submit(updateMilestoneAction, { id: milestone().id, name: "Mine", revision: "nonsense" })).toMatchObject({ status: "error" });
    expect(milestone().name).toBe("Formulation specification");
  });

  it("isn't needed by an action with nothing to overwrite", async () => {
    expect(await submit(updateMilestoneAction, { id: milestone().id, name: "Mine" })).toMatchObject({ status: "success" });
  });
});

describe("one save", () => {
  it("is one transaction, so a rule refused part-way undoes all of it", async () => {
    const events = count("change_event");
    // The name is saved first, then the dates are refused by the database: the end comes before the start.
    const result = await submit(updateProjectAction, { ...identity(project()), name: "Half saved", forecastStartDate: "2027-05-01", forecastEndDate: "2027-01-01" });
    expect(result.status).toBe("error");
    expect(project().ref.name).not.toBe("Half saved");
    expect(count("change_event")).toBe(events);
  });

  it("waits for another program that's in the middle of saving, then sees what it changed", async () => {
    const { id, revision } = milestone();
    const form = { id, name: "Mine", revision };
    const code = `const db = new (require("better-sqlite3"))(process.argv[1]); db.exec("BEGIN IMMEDIATE"); db.prepare("UPDATE milestone SET name = 'Theirs' WHERE id = ?").run(process.argv[2]); console.log("saving"); setTimeout(() => { db.exec("COMMIT"); db.close(); }, 400);`;
    const other = spawn(process.execPath, ["-e", code, template as string, id], { stdio: ["ignore", "pipe", "inherit"] });
    const ended = new Promise((resolve) => other.once("exit", resolve));
    await new Promise((resolve) => other.stdout.once("data", resolve));
    expect(await submit(updateMilestoneAction, form)).toMatchObject({ status: "error", message: expect.stringMatching(/^This has changed since you opened it/) as string });
    expect(await ended).toBe(0);
    expect(getConnection().sqlite.prepare("SELECT name FROM milestone WHERE id = ?").pluck().get(id)).toBe("Theirs");
  });

  it("says so in plain words when another program is in the middle of saving", async () => {
    const other = openSqlite(template as string);
    try {
      getConnection().sqlite.pragma("busy_timeout = 50");
      other.exec("BEGIN IMMEDIATE");
      expect(await submit(updateMilestoneAction, { id: milestone().id, name: "Mine" })).toEqual({ status: "error", message: "Another program is saving to the database at the moment. Nothing was saved. Try again in a few seconds." });
    } finally {
      other.close();
    }
  });
});
