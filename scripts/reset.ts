// Replaces the database with a new, empty one. A database holding data is backed up first.
import { CliError, resetDatabase, runCli } from "./lib";

runCli(async () => {
  if (!process.argv.includes("--yes")) {
    throw new CliError("This replaces the whole database with an empty one. Stop the app, then run: npm run db:reset -- --yes");
  }
  const backupPath = await resetDatabase();
  if (backupPath) console.log(`Backed up to ${backupPath}`);
  console.log("Database reset. It is now empty.");
});
