// A short fingerprint of stored rows. A form carries the one it was opened with, and a difference when it's saved means
// somebody else changed the record in between. The MCP extension fingerprints whole records the same way.
import { createHash } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";
import type { Db } from "@/server/db/client";

/** Every "?" in a query stands for the record's id. */
function bind(query: string, id: string): SQL {
  const [first = "", ...rest] = query.split("?");
  return rest.reduce((bound, piece) => sql`${bound}${id}${sql.raw(piece)}`, sql.raw(first));
}

/** Null when the first query, which finds the record itself, finds nothing. */
export function fingerprint(db: Db, queries: readonly string[], id: string): string | null {
  const [record, ...rest] = queries.map((query) => db.all(bind(query, id)));
  if (record?.length === 0) return null;
  return createHash("sha256").update(JSON.stringify([record, ...rest])).digest("hex").slice(0, 12);
}

export const CURRENT_VERSION = `(SELECT id FROM objective_version WHERE objective_id = ? ORDER BY version_no DESC LIMIT 1)`;

/**
 * Only the rows each form would overwrite, so a new health rating doesn't stop someone saving a project's name. A
 * correction doesn't overwrite its original, but it must not be made to one that's already been corrected.
 */
const FORM_ROWS = {
  objective: [`SELECT * FROM work_item WHERE id = ?`, `SELECT * FROM objective WHERE work_item_id = ?`],
  objectiveVersion: [`SELECT * FROM objective_version WHERE id = ${CURRENT_VERSION}`, `SELECT * FROM criterion_version WHERE objective_version_id = ${CURRENT_VERSION} ORDER BY criterion_id`],
  hypothesis: [`SELECT * FROM hypothesis WHERE id = ?`],
  project: [`SELECT * FROM work_item WHERE id = ?`, `SELECT * FROM project WHERE work_item_id = ?`],
  milestone: [`SELECT * FROM milestone WHERE id = ?`],
  gate: [`SELECT * FROM gate WHERE id = ?`],
  gateMilestones: [`SELECT id FROM gate WHERE id = ?`, `SELECT milestone_id FROM milestone_gate WHERE gate_id = ? ORDER BY milestone_id`],
  gateDecision: [`SELECT * FROM gate_decision WHERE id = ? OR supersedes_id = ? ORDER BY id`],
  loggedDecision: [`SELECT * FROM decision_log WHERE id = ? OR supersedes_id = ? ORDER BY id`],
  risk: [`SELECT * FROM risk WHERE id = ?`],
  evidence: [`SELECT * FROM evidence WHERE id = ?`],
  person: [`SELECT * FROM person WHERE id = ?`, `SELECT s.name FROM person_skill ps JOIN skill s ON s.id = ps.skill_id WHERE ps.person_id = ? ORDER BY s.name`],
  costLine: [`SELECT * FROM cost_line WHERE id = ?`, `SELECT * FROM cost_line_month WHERE cost_line_id = ? ORDER BY month`],
  settings: [`SELECT * FROM settings WHERE id = ?`],
} as const;

export type FormRecord = keyof typeof FORM_ROWS;

/** The settings row's fixed id. There's no row until settings are first saved. */
export const SETTINGS_ID = "1";

/** What a form sends back when it's saved. It says which rows it stands for, so one check serves every action. */
export function formRevision(db: Db, record: FormRecord, id: string): string {
  return `${record}:${id}:${fingerprint(db, FORM_ROWS[record], id) ?? "none"}`;
}

/** True when the rows have changed since the form was opened. A revision that makes no sense counts as changed. */
export function isFormStale(db: Db, revision: string): boolean {
  const [record = "", ...rest] = revision.split(":");
  const id = rest.slice(0, -1).join(":");
  if (!Object.hasOwn(FORM_ROWS, record) || id === "") return true;
  return formRevision(db, record as FormRecord, id) !== revision;
}
