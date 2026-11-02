import fs from "node:fs";
import path from "node:path";
import { exportDatabase, serialiseExport } from "@/server/data-transfer/export-import";
import { openSqlite } from "@/server/db/client";
import { defaultDbPath, migrationsDir } from "@/server/paths";
import { CliError, positionalArg, runCli } from "./lib";

runCli(async () => {
  const target = positionalArg();
  if (!target) throw new CliError("Usage: npm run export -- <output file>");

  const sqlite = openSqlite(defaultDbPath());
  try {
    const file = exportDatabase(sqlite, migrationsDir());
    fs.mkdirSync(path.dirname(path.resolve(target)), { recursive: true });
    fs.writeFileSync(target, serialiseExport(file));
    const rows = Object.values(file.tables).reduce((total, rowsInTable) => total + rowsInTable.length, 0);
    console.log(`Exported ${rows} rows to ${target}`);
  } finally {
    sqlite.close();
  }
});
