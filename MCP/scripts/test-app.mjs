// Runs the test that needs the real app. Build the app first, with npm run build in the main folder.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const app = process.env.QUEENPIN_APP ?? path.resolve(root, "..");
if (!fs.existsSync(path.join(app, ".next", "BUILD_ID"))) throw new Error(`QueenPin isn't built in ${app}. Run npm run build there first.`);
const vitest = path.join(root, "node_modules", "vitest", "vitest.mjs");
const { status } = spawnSync(process.execPath, [vitest, "run", "tests/live-app.test.mts"], { cwd: root, stdio: "inherit", env: { ...process.env, QUEENPIN_APP: app } });
process.exitCode = status ?? 1;
