import fs from "node:fs";
import { restoreDatabase } from "@/server/data-transfer/backup";
import { openSqlite } from "@/server/db/client";
import { defaultBackupDir, defaultDbPath, migrationsDir } from "@/server/paths";
import { CliError, positionalArg, runCli, usableBackupDir } from "./lib";

runCli(async () => {
  const source = positionalArg();
  if (!source) throw new CliError("Usage: npm run restore -- <backup file>. Stop the app first.");

  let backupDir = defaultBackupDir();
  if (fs.existsSync(defaultDbPath())) {
    const current = openSqlite(defaultDbPath());
    try {
      backupDir = usableBackupDir(current);
    } finally {
      current.close();
    }
  }
  const { safetyBackupPath } = await restoreDatabase(source, {
    dbPath: defaultDbPath(),
    backupDir,
    migrationsDir: migrationsDir(),
    closeCurrent: () => {},
  });
  if (safetyBackupPath) console.log(`The previous database was saved to ${safetyBackupPath}`);
  console.log(`Restored from ${source}`);
});
