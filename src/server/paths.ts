import path from "node:path";

/** The real database. RND_DB_PATH exists so tests and experiments can't touch it by accident. */
export function defaultDbPath(): string {
  return process.env.RND_DB_PATH ?? path.join(process.cwd(), "data", "rnd.sqlite");
}

export function defaultBackupDir(): string {
  return path.join(path.dirname(defaultDbPath()), "backups");
}

export function migrationsDir(): string {
  return path.join(process.cwd(), "migrations");
}
