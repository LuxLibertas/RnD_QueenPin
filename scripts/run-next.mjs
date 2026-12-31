// Runs the Next.js CLI with telemetry off. Next collects telemetry by default,
// and this app must make no runtime network calls, so every Next command goes
// through this launcher. It also keeps the server on this computer (next-args.mjs).
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { prepareNextArgs } from "./next-args.mjs";

const require = createRequire(import.meta.url);
const nextBin = require.resolve("next/dist/bin/next");

let prepared;
try {
  prepared = prepareNextArgs(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const child = spawn(process.execPath, [nextBin, ...prepared.args], {
  stdio: "inherit",
  env: { ...process.env, ...prepared.env, NEXT_TELEMETRY_DISABLED: "1" },
});

child.on("error", (error) => {
  console.error(`Could not start Next.js: ${error.message}`);
  process.exit(1);
});
child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
