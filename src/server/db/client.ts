import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import type { ChangeOrigin } from "@/domain/vocabulary";
import { pendingMigrations } from "@/server/db/migrate";
import { defaultDbPath, migrationsDir } from "@/server/paths";
import * as schema from "./schema";

export type Sqlite = Database.Database;
export type AppDatabase = BetterSQLite3Database<typeof schema>;

/** A database or an open transaction: services accept either. */
export type Db = BaseSQLiteDatabase<"sync", Database.RunResult, typeof schema>;

/**
 * Foreign keys are off by default in SQLite and apply per connection, so every connection goes through here.
 * A rollback journal rather than WAL keeps the database to a single file (ADR 0001).
 */
export function openSqlite(filePath: string): Sqlite {
  if (filePath !== ":memory:") {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }
  const sqlite = new Database(filePath);
  sqlite.pragma("foreign_keys = ON");
  // A restored file brings its own triggers and views. This stops them calling anything that could act outside the database.
  sqlite.pragma("trusted_schema = OFF");
  sqlite.pragma("journal_mode = DELETE");
  sqlite.pragma("synchronous = FULL");
  sqlite.pragma("busy_timeout = 5000");
  return sqlite;
}

export function createDatabase(sqlite: Sqlite): AppDatabase {
  return drizzle(sqlite, { schema });
}

export interface Connection {
  sqlite: Sqlite;
  db: AppDatabase;
  filePath: string;
  /** Who is making changes through it. The MCP extension runs the same actions on a connection of its own, marked "ai". */
  origin: ChangeOrigin;
}

// Kept on globalThis so dev-server reloads and separate route bundles share one connection.
const holder = globalThis as typeof globalThis & { __rndConnection?: Connection };

/** The app's connection. Refuses an unmigrated database rather than failing later on a missing table. */
export function getConnection(): Connection {
  if (holder.__rndConnection) return holder.__rndConnection;

  const filePath = defaultDbPath();
  const sqlite = openSqlite(filePath);
  const pending = pendingMigrations(sqlite, migrationsDir());
  if (pending.length > 0) {
    sqlite.close();
    throw new Error(`Database at ${filePath} needs ${pending.length} migration(s). Run: npm run db:migrate`);
  }
  holder.__rndConnection = { sqlite, db: createDatabase(sqlite), filePath, origin: "person" };
  return holder.__rndConnection;
}

/** Windows can't replace an open file, so restore and import close this first. The next read reconnects. */
export function closeConnection(): void {
  holder.__rndConnection?.sqlite.close();
  delete holder.__rndConnection;
}
