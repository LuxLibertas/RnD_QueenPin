import fs from "node:fs";
import { importIntoEmptyDatabase, parseExport } from "@/server/data-transfer/export-import";
import { defaultBackupDir, defaultDbPath, migrationsDir } from "@/server/paths";
import { CliError, positionalArg, runCli } from "./lib";

runCli(async () => {
  const source = positionalArg();
  if (!source) throw new CliError("Usage: npm run import -- <export file>. Needs an empty database and a stopped app.");

  const file = parseExport(fs.readFileSync(source, "utf8"));
  importIntoEmptyDatabase(file, {
    dbPath: defaultDbPath(),
    backupDir: defaultBackupDir(),
    migrationsDir: migrationsDir(),
    closeCurrent: () => {},
  });
  const rows = Object.values(file.tables).reduce((total, rowsInTable) => total + rowsInTable.length, 0);
  console.log(`Imported ${rows} rows from ${source}`);
});
