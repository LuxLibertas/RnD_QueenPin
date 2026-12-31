// Compares a whole workspace before and after. The evaluation uses this as well, so it imports nothing at run time.
import type { Sqlite } from "@/server/db/client";

export type Row = Record<string, unknown>;
export type Rows = Map<string, Map<string, Row>>;

/** Every record in the workspace, for seeing exactly what a change did and that it did nothing else. */
export function everyRow(sqlite: Sqlite): Rows {
  const tables = sqlite.prepare<[], string>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").pluck().all();
  return new Map(tables.map((table) => [table, new Map(sqlite.prepare<[], Row & { row: number }>(`SELECT rowid AS row, * FROM "${table}"`).all().map(({ row, ...rest }) => [String(rest.id ?? rest.work_item_id ?? row), rest]))]));
}

/** What was added, removed or changed since, as "table: what", leaving out the history that goes with every change. */
export function changesSince(before: Rows, sqlite: Sqlite): Row[] {
  const changes: Row[] = [];
  for (const [table, now] of everyRow(sqlite)) {
    if (table === "change_event") continue;
    const old = before.get(table) ?? new Map<string, Row>();
    for (const [id, row] of now) {
      const was = old.get(id);
      if (was === undefined) changes.push({ added: table, id, ...row });
      else {
        const fields = Object.keys(row).filter((field) => row[field] !== was[field]);
        if (fields.length > 0) changes.push({ changed: table, id, ...Object.fromEntries(fields.map((field) => [field, row[field]])) });
      }
    }
    for (const [id, row] of old) if (!now.has(id)) changes.push({ removed: table, id, ...row });
  }
  return changes;
}
