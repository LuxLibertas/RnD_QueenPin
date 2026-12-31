import path from "node:path";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { ConfigError, readConfig } from "./config.mts";
import { Previews } from "./previews.mts";
import { createServer, EXTENSION_VERSION } from "./server.mts";

const log = (message: string) => console.error(`[rnd-queenpin] ${message}`);

function main(): void {
  const config = readConfig(process.env);
  // The packaged folder holds server/index.mjs and migrations/ side by side, wherever the host starts it from.
  const location = { databasePath: config.databasePath, migrationsDir: path.join(import.meta.dirname, "..", "migrations") };
  // Outside the factory, which can run more than once, so that a preview is still there when it's confirmed.
  const previews = new Previews();
  const handle = serveStdio(() => createServer({ config, location, log, previews }), {
    // The reason only: the message itself could hold anything.
    onerror: (error) => log(`Couldn't read a message from the AI app, or answer it: ${error.name}`),
  });
  const stop = () => void handle.close();
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  log(`version ${EXTENSION_VERSION}, ${config.allowChanges ? `changes allowed, asking before permanent ones ${config.askBeforePermanent ? "on" : "off"}` : "read-only"}, finance ${config.includeFinance ? "on" : "off"}`);
}

try {
  main();
} catch (error) {
  log(error instanceof ConfigError ? `Not started: ${error.message}` : `Not started: ${error instanceof Error ? error.stack : String(error)}`);
  process.exitCode = 1;
}
