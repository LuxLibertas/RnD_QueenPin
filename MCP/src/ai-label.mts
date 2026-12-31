// Marks what an AI change writes to the history. The app keeps who made each entry in a column of its own, "origin", and
// every action takes it from the connection (see db-client.mts). This adds a second lock on that, and a way to
// recognise a request that comes twice.
import { changeEvent } from "@/server/db/schema";
import type { AppDatabase, Sqlite } from "@/server/db/client";

type ChangeRow = typeof changeEvent.$inferInsert;

const TAG_PREFIX = "ai-";

/** What the ids of the history entries of a tagged change start with. The app never shows an id. */
export const taggedIdStart = (tag: string) => `${TAG_PREFIX}${tag}`;

/** Wraps a method's result or passes the target's own member through, bound so its internals keep working. */
function passThrough(target: object, property: string | symbol): unknown {
  const value: unknown = Reflect.get(target, property, target);
  return typeof value === "function" ? value.bind(target) : value;
}

function tagInserts(builder: object, tag: string): object {
  const tagged = (row: ChangeRow): ChangeRow => ({ ...row, id: `${taggedIdStart(tag)}${row.id}` });
  return new Proxy(builder, {
    get(target, property) {
      const member = passThrough(target, property);
      if (property !== "values" || typeof member !== "function") return member;
      return (rows: ChangeRow | ChangeRow[]) => member(Array.isArray(rows) ? rows.map(tagged) : tagged(rows));
    },
  });
}

/** The same database handle, except that the entries it adds to the history carry the tag, in nested transactions too. */
function tagging<T extends object>(db: T, tag: string): T {
  return new Proxy(db, {
    get(target, property) {
      const member = passThrough(target, property);
      if (typeof member !== "function") return member;
      if (property === "insert") {
        return (table: unknown) => {
          const builder: object = member(table);
          return table === changeEvent ? tagInserts(builder, tag) : builder;
        };
      }
      if (property === "transaction") {
        return (work: (tx: object) => unknown, ...rest: unknown[]) => member((tx: object) => work(tagging(tx, tag)), ...rest);
      }
      return member;
    },
  });
}

export function withTag(db: AppDatabase, tag: string): AppDatabase {
  return tag === "" ? db : tagging(db, tag);
}

/** On this connection only, the database itself refuses a lasting record that doesn't say an AI made it. */
export function refuseUnmarkedHistory(sqlite: Sqlite): void {
  for (const table of ["change_event", "trend_snapshot"]) {
    sqlite.exec(`
      CREATE TEMP TRIGGER mcp_${table}_needs_origin BEFORE INSERT ON main.${table}
      WHEN NEW.origin <> 'ai'
      BEGIN SELECT RAISE(ABORT, 'A change made through the AI extension must be marked as such.'); END
    `);
  }
}
