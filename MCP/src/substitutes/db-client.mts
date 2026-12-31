// Stands in for src/server/db/client.ts, whose getConnection creates missing files and holds the file open.
// Here the app's code gets the connection opened for the current tool call, and can't open one itself.
import type { Connection, Sqlite } from "../../../src/server/db/client";

export { createDatabase } from "../../../src/server/db/client";
export type { AppDatabase, Db, Sqlite } from "../../../src/server/db/client";

export type CallConnection = Omit<Connection, "origin">;

let current: Connection | null = null;

export function getConnection(): Connection {
  if (current === null) throw new Error("No workspace is open for this call");
  return current;
}

/**
 * Calls run one at a time (see queue.mts), so one slot is enough. The app finds its default backup folder through
 * RND_DB_PATH, so that has to name this workspace while its code runs.
 */
export async function withConnection<T>(connection: CallConnection, work: () => T | Promise<T>): Promise<T> {
  if (current !== null) throw new Error("A workspace is already open");
  const previousPath = process.env.RND_DB_PATH;
  // Set here and nowhere else, so that nothing done through the extension can pass for a person's work.
  current = { ...connection, origin: "ai" };
  process.env.RND_DB_PATH = connection.filePath;
  try {
    return await work();
  } finally {
    current = null;
    if (previousPath === undefined) delete process.env.RND_DB_PATH;
    else process.env.RND_DB_PATH = previousPath;
  }
}

export function openSqlite(_filePath: string): Sqlite {
  throw new Error("The extension never lets the app's code open a database file");
}

export function closeConnection(): void {
  throw new Error("The extension closes its own connections");
}
