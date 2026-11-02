// Applies drizzle-kit's generated SQL. We run it ourselves for two reasons:
// PRAGMA foreign_keys has no effect inside a transaction, so it must be toggled around each one,
// and a database holding data gets a backup before anything changes.
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { Sqlite } from "@/server/db/client";

const TRACKING_TABLE = "__migrations";

const journalSchema = z.object({
  entries: z.array(z.object({ tag: z.string().min(1) })),
});

export function migrationTags(dir: string): string[] {
  const raw: unknown = JSON.parse(fs.readFileSync(path.join(dir, "meta", "_journal.json"), "utf8"));
  return journalSchema.parse(raw).entries.map((entry) => entry.tag);
}

function ensureTrackingTable(sqlite: Sqlite): void {
  sqlite.exec(`CREATE TABLE IF NOT EXISTS "${TRACKING_TABLE}" (tag TEXT PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL)`);
}

export function appliedMigrations(sqlite: Sqlite): string[] {
  const table = sqlite.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(TRACKING_TABLE);
  if (!table) return [];
  const rows = sqlite.prepare(`SELECT tag FROM "${TRACKING_TABLE}"`).all() as { tag: string }[];
  return rows.map((row) => row.tag);
}

/** Throws if the database has migrations this code doesn't know, meaning it comes from a newer version. */
export function pendingMigrations(sqlite: Sqlite, dir: string): string[] {
  const known = migrationTags(dir);
  const applied = appliedMigrations(sqlite);
  const unknown = applied.filter((tag) => !known.includes(tag));
  if (unknown.length > 0) {
    throw new Error(`Database is from a newer version of this app (unknown migrations: ${unknown.join(", ")})`);
  }
  return known.filter((tag) => !applied.includes(tag));
}

/** Latest applied migration in journal order, or null for a database with none. */
export function schemaVersion(sqlite: Sqlite, dir: string): string | null {
  const applied = appliedMigrations(sqlite);
  return migrationTags(dir).filter((tag) => applied.includes(tag)).at(-1) ?? null;
}

function readStatements(dir: string, tag: string): string[] {
  return fs
    .readFileSync(path.join(dir, `${tag}.sql`), "utf8")
    .split("--> statement-breakpoint")
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}

/**
 * Applies pending migrations in order, stopping after `upTo` if given. Returns the tags applied.
 * Each migration commits on its own and is rolled back if it leaves a foreign key violation.
 */
export function applyMigrations(sqlite: Sqlite, dir: string, upTo?: string): string[] {
  ensureTrackingTable(sqlite);
  const pending = pendingMigrations(sqlite, dir);
  if (upTo !== undefined && !migrationTags(dir).includes(upTo)) {
    throw new Error(`Unknown migration: ${upTo}`);
  }

  const applied: string[] = [];
  const record = sqlite.prepare(`INSERT INTO "${TRACKING_TABLE}" (tag, applied_at) VALUES (?, ?)`);
  sqlite.pragma("foreign_keys = OFF");
  try {
    for (const tag of pending) {
      const statements = readStatements(dir, tag);
      sqlite.transaction(() => {
        for (const statement of statements) sqlite.exec(statement);
        const violations = sqlite.pragma("foreign_key_check") as unknown[];
        if (violations.length > 0) {
          throw new Error(`Migration ${tag} left ${violations.length} foreign key violation(s)`);
        }
        record.run(tag, new Date().toISOString());
      })();
      applied.push(tag);
      if (tag === upTo) break;
    }
  } finally {
    sqlite.pragma("foreign_keys = ON");
  }
  return applied;
}
