// A short fingerprint of everything about a record that a change here can alter. A read returns it, a change sends it
// back, and a difference means someone changed the record in between.
import { createHash } from "node:crypto";
import type { Sqlite } from "@/server/db/client";

const CURRENT_VERSION = `(SELECT id FROM objective_version WHERE objective_id = ? ORDER BY version_no DESC LIMIT 1)`;
/** People's ratings: a project's health or an objective's confidence. */
const RATINGS = `SELECT * FROM progress_signal WHERE work_item_id = ? ORDER BY id`;
const REQUIREMENTS = `SELECT * FROM requirement WHERE work_item_id = ? ORDER BY id`;

/** The first query finds the record itself. */
export const ROWS = {
  objective: [
    `SELECT * FROM work_item WHERE id = ? AND kind = 'objective'`,
    `SELECT * FROM objective WHERE work_item_id = ?`,
    `SELECT * FROM objective_version WHERE id = ${CURRENT_VERSION}`,
    `SELECT * FROM criterion_version WHERE objective_version_id = ${CURRENT_VERSION} ORDER BY criterion_id`,
    `SELECT * FROM hypothesis WHERE objective_id = ? ORDER BY id`,
    `SELECT m.* FROM criterion_measurement m JOIN success_criterion s ON s.id = m.criterion_id WHERE s.objective_id = ? ORDER BY m.id`,
    RATINGS,
    REQUIREMENTS,
  ],
  project: [`SELECT * FROM work_item WHERE id = ? AND kind = 'project'`, `SELECT * FROM project WHERE work_item_id = ?`, RATINGS, REQUIREMENTS],
  milestone: [`SELECT * FROM milestone WHERE id = ?`],
  // Their time too, since that is booked per person. Only the real plan: scenarios are records of their own.
  person: [
    `SELECT * FROM person WHERE id = ?`,
    `SELECT s.name FROM person_skill ps JOIN skill s ON s.id = ps.skill_id WHERE ps.person_id = ? ORDER BY s.name`,
    `SELECT * FROM unavailability WHERE person_id = ? ORDER BY id`,
    `SELECT * FROM allocation WHERE person_id = ? AND scenario_id IS NULL ORDER BY id`,
    `SELECT * FROM actual_consumption WHERE person_id = ? ORDER BY id`,
  ],
  risk: [`SELECT * FROM risk WHERE id = ?`],
  evidence: [`SELECT * FROM evidence WHERE id = ?`, `SELECT * FROM evidence_link WHERE evidence_id = ? ORDER BY id`],
  // With what its evidence says, so that nobody records a decision on evidence that has just changed.
  gate: [
    `SELECT * FROM gate WHERE id = ?`,
    `SELECT * FROM gate_criterion WHERE gate_id = ? ORDER BY id`,
    `SELECT * FROM gate_decision WHERE gate_id = ? ORDER BY id`,
    `SELECT c.* FROM gate_condition c JOIN gate_decision d ON d.id = c.decision_id WHERE d.gate_id = ? ORDER BY c.id`,
    `SELECT milestone_id FROM milestone_gate WHERE gate_id = ? ORDER BY milestone_id`,
    `SELECT e.* FROM evidence_link l JOIN evidence e ON e.id = l.evidence_id WHERE l.gate_id = ? ORDER BY e.id`,
  ],
  scenario: [`SELECT * FROM scenario WHERE id = ?`, `SELECT * FROM allocation WHERE scenario_id = ? ORDER BY id`],
  cost_line: [`SELECT * FROM cost_line WHERE id = ?`, `SELECT * FROM cost_line_month WHERE cost_line_id = ? ORDER BY month`],
} as const;

export type RecordKind = keyof typeof ROWS;
export const RECORD_KINDS = Object.keys(ROWS) as RecordKind[];

/** What someone costs, apart from the rest of the person, so that a revision says nothing about it with finance off. */
const MONTHLY_COSTS = [`SELECT id FROM person WHERE id = ?`, `SELECT * FROM person_cost_rate WHERE person_id = ? ORDER BY id`] as const;

function fingerprint(sqlite: Sqlite, queries: readonly string[], id: string): string | null {
  const [record, ...rest] = queries.map((sql) => sqlite.prepare(sql).all(id));
  if (record?.length === 0) return null;
  return createHash("sha256").update(JSON.stringify([record, ...rest])).digest("hex").slice(0, 12);
}

export const costsRevisionOf = (sqlite: Sqlite, personId: string) => fingerprint(sqlite, MONTHLY_COSTS, personId);

/** Null when there is no such record. */
export function revisionOf(sqlite: Sqlite, kind: RecordKind, id: string): string | null {
  return fingerprint(sqlite, ROWS[kind], id);
}

/** What an id belongs to, whatever the type. */
export function kindOf(sqlite: Sqlite, id: string): RecordKind | null {
  return RECORD_KINDS.find((kind) => sqlite.prepare(ROWS[kind][0]).get(id) !== undefined) ?? null;
}
