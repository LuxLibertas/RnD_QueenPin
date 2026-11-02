import { restoreDatabase } from "@/server/data-transfer/backup";
import { defaultBackupDir, defaultDbPath, migrationsDir } from "@/server/paths";
import { CliError, positionalArg, runCli } from "./lib";

runCli(async () => {
  const source = positionalArg();
  if (!source) throw new CliError("Usage: npm run restore -- <backup file>. Stop the app first.");

  const { safetyBackupPath } = await restoreDatabase(source, {
    dbPath: defaultDbPath(),
    backupDir: defaultBackupDir(),
    migrationsDir: migrationsDir(),
    closeCurrent: () => {},
  });
  if (safetyBackupPath) console.log(`The previous database was saved to ${safetyBackupPath}`);
  console.log(`Restored from ${source}`);
});
