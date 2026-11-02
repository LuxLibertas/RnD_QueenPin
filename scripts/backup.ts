import { backupDatabase } from "@/server/data-transfer/backup";
import { createDatabase, openSqlite } from "@/server/db/client";
import { defaultDbPath } from "@/server/paths";
import { resolveBackupDir } from "@/server/queries/settings";
import { runCli } from "./lib";

runCli(async () => {
  const sqlite = openSqlite(defaultDbPath());
  try {
    console.log(`Backed up to ${await backupDatabase(sqlite, resolveBackupDir(createDatabase(sqlite)), "manual")}`);
  } finally {
    sqlite.close();
  }
});
