import { migrateWithBackup } from "@/server/data-transfer/backup";
import { openSqlite } from "@/server/db/client";
import { defaultBackupDir, defaultDbPath, migrationsDir } from "@/server/paths";
import { runCli } from "./lib";

runCli(async () => {
  const sqlite = openSqlite(defaultDbPath());
  try {
    const { applied, backupPath } = await migrateWithBackup(sqlite, {
      migrationsDir: migrationsDir(),
      backupDir: defaultBackupDir(),
    });
    if (backupPath) console.log(`Backed up to ${backupPath}`);
    console.log(applied.length > 0 ? `Applied: ${applied.join(", ")}` : "Database is up to date.");
  } finally {
    sqlite.close();
  }
});
