// Starts one production server on a throwaway database, seeded or empty. It never touches data/.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const [name, port, mode] = process.argv.slice(2);
if (!name || !port || (mode !== "seed" && mode !== "seed-old" && mode !== "empty")) {
  throw new Error("Usage: start-server.mjs <name> <port> <seed|seed-old|empty>");
}

/** Ten days ago, so a database seeded then is due a new trend snapshot. */
function tenDaysAgo() {
  const date = new Date();
  date.setDate(date.getDate() - 10);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const dir = path.join(os.tmpdir(), `rnd-e2e-${name}`);
fs.rmSync(dir, { recursive: true, force: true });
const env = { ...process.env, RND_DB_PATH: path.join(dir, "rnd.sqlite") };
const tsx = path.join("node_modules", "tsx", "dist", "cli.mjs");

const script = mode === "empty" ? [path.join("scripts", "migrate.ts")] : mode === "seed" ? [path.join("scripts", "seed.ts")] : [path.join("scripts", "seed.ts"), "--anchor", tenDaysAgo()];
const prepared = spawnSync(process.execPath, [tsx, ...script], { env, stdio: "inherit" });
if (prepared.status !== 0) process.exit(prepared.status ?? 1);

const server = spawn(process.execPath, [path.join("scripts", "run-next.mjs"), "start", "-H", "127.0.0.1", "-p", port], { env, stdio: "inherit" });
server.on("exit", (code) => process.exit(code ?? 0));
