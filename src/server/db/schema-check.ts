// Compares a database's structure with what this app's own migrations create. The rules that protect history are
// triggers inside the file, so a file can hold sound data and still have lost them, or carry extra ones that act on it.
import { applyMigrations, schemaVersion } from "./migrate";
import { openSqlite, type Sqlite } from "@/server/db/client";

interface SchemaObject {
  type: string;
  name: string;
  sql: string | null;
}

const expectedByVersion = new Map<string, Map<string, SchemaObject>>();

/** Line endings differ between a Git checkout on Windows and the release ZIP, and SQLite keeps them as written. */
function schemaObjects(sqlite: Sqlite): Map<string, SchemaObject> {
  const rows = sqlite.prepare(`SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_stat%'`).all() as SchemaObject[];
  return new Map(rows.map((row) => [`${row.type} ${row.name}`, { ...row, sql: row.sql?.replaceAll("\r\n", "\n") ?? null }]));
}

function expectedObjects(version: string, migrationsDir: string): Map<string, SchemaObject> {
  const key = `${migrationsDir}|${version}`;
  const known = expectedByVersion.get(key);
  if (known) return known;
  const fresh = openSqlite(":memory:");
  try {
    applyMigrations(fresh, migrationsDir, version);
    const objects = schemaObjects(fresh);
    expectedByVersion.set(key, objects);
    return objects;
  } finally {
    fresh.close();
  }
}

/** What differs from a new database at the same schema version, such as "missing trigger gate_no_delete". Empty when nothing does. */
export function schemaDifferences(sqlite: Sqlite, migrationsDir: string): string[] {
  const version = schemaVersion(sqlite, migrationsDir);
  if (version === null) return ["no migration history"];
  const expected = expectedObjects(version, migrationsDir);
  const actual = schemaObjects(sqlite);
  return [
    ...[...expected.keys()].filter((key) => !actual.has(key)).map((key) => `missing ${key}`),
    ...[...actual.keys()].filter((key) => !expected.has(key)).map((key) => `unexpected ${key}`),
    ...[...actual].filter(([key, object]) => expected.has(key) && expected.get(key)?.sql !== object.sql).map(([key]) => `changed ${key}`),
  ].sort();
}
