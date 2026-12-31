// Marks every history entry an AI change creates. The app records no author and entries can't be edited later, so the
// label goes into the summary, which the app shows, at the moment the entry is written.
import { changeEvent } from "@/server/db/schema";
import type { AppDatabase, Sqlite } from "@/server/db/client";

export const AI_LABEL = "[AI] ";
export const AI_ID_PREFIX = "ai-";

type ChangeRow = typeof changeEvent.$inferInsert;

/** The tag goes into the id, where the app never shows it. A create uses it to recognise the same request coming back. */
function labelRow(row: ChangeRow, tag: string): ChangeRow {
  return { ...row, id: `${AI_ID_PREFIX}${tag}${row.id}`, summary: `${AI_LABEL}${row.summary}` };
}

/** Wraps a method's result or passes the target's own member through, bound so its internals keep working. */
function passThrough(target: object, property: string | symbol): unknown {
  const value: unknown = Reflect.get(target, property, target);
  return typeof value === "function" ? value.bind(target) : value;
}

function labelInserts(builder: object, tag: string): object {
  return new Proxy(builder, {
    get(target, property) {
      const member = passThrough(target, property);
      if (property !== "values" || typeof member !== "function") return member;
      return (rows: ChangeRow | ChangeRow[]) => member(Array.isArray(rows) ? rows.map((row) => labelRow(row, tag)) : labelRow(rows, tag));
    },
  });
}

/** The same database handle, except that inserts into change_event are labelled, in nested transactions too. */
export function withAiLabel<T extends object>(db: T, tag = ""): T {
  return new Proxy(db, {
    get(target, property) {
      const member = passThrough(target, property);
      if (typeof member !== "function") return member;
      if (property === "insert") {
        return (table: unknown) => {
          const builder: object = member(table);
          return table === changeEvent ? labelInserts(builder, tag) : builder;
        };
      }
      if (property === "transaction") {
        return (work: (tx: object) => unknown, ...rest: unknown[]) => member((tx: object) => work(withAiLabel(tx, tag)), ...rest);
      }
      return member;
    },
  });
}

/** The backstop: on this connection only, the database itself refuses an entry without the label. */
export function refuseUnlabelledHistory(sqlite: Sqlite): void {
  sqlite.exec(`
    CREATE TEMP TRIGGER mcp_change_event_needs_label BEFORE INSERT ON main.change_event
    WHEN substr(NEW.summary, 1, ${AI_LABEL.length}) <> '${AI_LABEL}' OR substr(NEW.id, 1, ${AI_ID_PREFIX.length}) <> '${AI_ID_PREFIX}'
    BEGIN SELECT RAISE(ABORT, 'A change made through the AI extension must be labelled as such.'); END
  `);
}

export function labelledDatabase(db: AppDatabase, tag = ""): AppDatabase {
  return withAiLabel(db, tag);
}
