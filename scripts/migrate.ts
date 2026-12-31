import { migrateWithBackup } from "@/server/data-transfer/backup";
import { openSqlite } from "@/server/db/client";
import { pendingMigrations } from "@/server/db/migrate";
import { defaultBackupDir, defaultDbPath, migrationsDir } from "@/server/paths";
import { runCli, usableBackupDir } from "./lib";

runCli(async () => {
  const sqlite = openSqlite(defaultDbPath());
  try {
    const { applied, backupPath } = await migrateWithBackup(sqlite, {
      migrationsDir: migrationsDir(),
      // Looked up only when an update is due, so an ordinary start never waits on that folder.
      backupDir: pendingMigrations(sqlite, migrationsDir()).length > 0 ? usableBackupDir(sqlite) : defaultBackupDir(),
    });
    if (backupPath) console.log(`Backed up to ${backupPath}`);
    console.log(applied.length > 0 ? `Applied: ${applied.join(", ")}` : "Database is up to date.");
  } finally {
    sqlite.close();
  }
});
