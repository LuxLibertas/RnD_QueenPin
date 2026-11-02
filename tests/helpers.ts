import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach } from "vitest";
import { createDatabase, openSqlite, type AppDatabase, type Sqlite } from "@/server/db/client";
import { applyMigrations } from "@/server/db/migrate";
import { createServiceContext, type ServiceContext } from "@/server/services/context";

export const MIGRATIONS_DIR = path.join(process.cwd(), "migrations");

export interface TestDatabase {
  sqlite: Sqlite;
  db: AppDatabase;
  ctx: ServiceContext;
}

const cleanups: (() => void)[] = [];

afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
});

/** A fresh, fully migrated in-memory database, closed after the test. */
export function createTestDatabase(): TestDatabase {
  const sqlite = openSqlite(":memory:");
  applyMigrations(sqlite, MIGRATIONS_DIR);
  cleanups.push(() => sqlite.close());
  const db = createDatabase(sqlite);
  return { sqlite, db, ctx: createServiceContext(db) };
}

/** A temporary directory, removed after the test. */
export function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rnd-test-"));
  cleanups.push(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Registers cleanup for a connection the test opened itself. */
export function closeAfterTest(sqlite: Sqlite): Sqlite {
  cleanups.push(() => {
    if (sqlite.open) sqlite.close();
  });
  return sqlite;
}
