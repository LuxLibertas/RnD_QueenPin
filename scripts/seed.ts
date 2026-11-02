// Loads the demo portfolio. Separate from startup by design: the app never seeds itself.
import { isCalendarDate, localCalendarDate } from "@/domain/calendar-date";
import { isDatabaseEmpty } from "@/server/data-transfer/tables";
import { createDatabase, openSqlite } from "@/server/db/client";
import { defaultDbPath } from "@/server/paths";
import { seedDatabase } from "@/server/seed/seed";
import { argValue, CliError, resetDatabase, runCli } from "./lib";

function databaseHasData(): boolean {
  const sqlite = openSqlite(defaultDbPath());
  try {
    return !isDatabaseEmpty(sqlite);
  } finally {
    sqlite.close();
  }
}

runCli(async () => {
  const anchor = argValue("--anchor") ?? localCalendarDate(new Date());
  if (!isCalendarDate(anchor)) {
    throw new CliError(`--anchor must be a date such as 2026-11-02, got "${anchor}"`);
  }
  if (databaseHasData() && !process.argv.includes("--force")) {
    throw new CliError("The database already holds data. To replace it, stop the app and run: npm run seed -- --force");
  }

  const backupPath = await resetDatabase();
  if (backupPath) console.log(`Backed up to ${backupPath}`);

  const sqlite = openSqlite(defaultDbPath());
  try {
    seedDatabase(createDatabase(sqlite), anchor);
    console.log(`Seeded the demo portfolio, with dates relative to ${anchor}.`);
  } finally {
    sqlite.close();
  }
});
