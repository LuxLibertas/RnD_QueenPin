import type { Sqlite } from "@/server/db/client";

const EXCLUDED_TABLES = new Set(["__migrations"]);

/**
 * Every data table, read from the database itself. Export and import use this rather than a list in code,
 * so a table added by a later migration can't be forgotten.
 */
export function dataTableNames(sqlite: Sqlite): string[] {
  const rows = sqlite
    .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
    .all() as { name: string }[];
  return rows.map((row) => row.name).filter((name) => !EXCLUDED_TABLES.has(name));
}

export function columnNames(sqlite: Sqlite, table: string): string[] {
  const rows = sqlite.pragma(`table_info("${table}")`) as { name: string }[];
  return rows.map((row) => row.name);
}

/** True if no data table holds a row. Migrations alone leave a database empty. */
export function isDatabaseEmpty(sqlite: Sqlite): boolean {
  return dataTableNames(sqlite).every((table) => !sqlite.prepare(`SELECT 1 FROM "${table}" LIMIT 1`).get());
}

export function tableRowCounts(sqlite: Sqlite): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const table of dataTableNames(sqlite)) {
    const row = sqlite.prepare(`SELECT COUNT(*) AS count FROM "${table}"`).get() as { count: number };
    counts[table] = row.count;
  }
  return counts;
}

/**
 * Parents before children, so triggers that read a parent row see it during import.
 * Self-references and any cycles are covered by deferred foreign keys.
 */
export function tablesInDependencyOrder(sqlite: Sqlite): string[] {
  const tables = dataTableNames(sqlite);
  const ordered: string[] = [];
  const visited = new Set<string>();

  function visit(table: string): void {
    if (visited.has(table)) return;
    visited.add(table);
    const foreignKeys = sqlite.pragma(`foreign_key_list("${table}")`) as { table: string }[];
    for (const foreignKey of foreignKeys) {
      if (foreignKey.table !== table) visit(foreignKey.table);
    }
    ordered.push(table);
  }

  for (const table of tables) visit(table);
  return ordered;
}
