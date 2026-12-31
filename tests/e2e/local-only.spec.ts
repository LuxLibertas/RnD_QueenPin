// How the app is started, and who it answers. Each test starts its own server, on a throwaway database.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { PORTS } from "./ports";

const address = `http://127.0.0.1:${PORTS.localOnly}`;
const next = path.join("node_modules", "next", "dist", "bin", "next");
let started: ChildProcess | undefined;
let folder: string;

test.beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "rnd-local-only-"));
});

test.afterEach(async () => {
  const child = started;
  started = undefined;
  if (child?.pid !== undefined && child.exitCode === null) {
    const exited = new Promise((resolve) => child.once("exit", resolve));
    // The launcher's own child is the server, so the whole tree has to stop.
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"]);
    else process.kill(-child.pid);
    await exited;
  }
  fs.rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

/** Runs a program, or a command line when there are no arguments. */
function start(command: string, args?: string[]) {
  const env: NodeJS.ProcessEnv = { ...process.env, RND_DB_PATH: path.join(folder, "rnd.sqlite") };
  const child = spawn(command, args ?? [], { env, detached: process.platform !== "win32", shell: args === undefined });
  started = child;
  let output = "";
  child.stdout?.on("data", (chunk) => (output += String(chunk)));
  child.stderr?.on("data", (chunk) => (output += String(chunk)));
  return { child, output: () => output };
}

/** The status for a request with these headers. fetch won't send its own Host. */
function ask(headers: http.OutgoingHttpHeaders = {}): Promise<number> {
  return new Promise((resolve, reject) => {
    http.get(`${address}/about`, { headers }, (response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    }).on("error", reject);
  });
}

function canConnect(host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port: PORTS.localOnly, timeout: 2000 });
    const done = (connected: boolean) => {
      socket.destroy();
      resolve(connected);
    };
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
    socket.once("timeout", () => done(false));
  });
}

/** This computer's own network addresses reach only a server that listens beyond 127.0.0.1. */
async function expectNoNetworkAccess(): Promise<void> {
  const addresses = Object.values(os.networkInterfaces()).flatMap((entries) => entries ?? []).filter((entry) => !entry.internal && entry.family === "IPv4");
  for (const entry of addresses) expect(await canConnect(entry.address), entry.address).toBe(false);
}

test("npm start on another port works, and only this computer can reach it", async () => {
  start(`npm start -- -p ${PORTS.localOnly}`);
  await expect.poll(() => ask().catch(() => 0), { timeout: 25_000 }).toBe(200);

  expect(await ask({ "x-forwarded-host": `localhost:${PORTS.localOnly}`, "x-forwarded-for": "127.0.0.1" })).toBe(200);
  expect(await ask({ host: "evil.example" })).toBe(403);
  expect(await ask({ "x-forwarded-host": "queenpin.example" })).toBe(403);
  expect(await ask({ "x-forwarded-for": "203.0.113.7" })).toBe(403);
  expect(await ask({ forwarded: "for=203.0.113.7" })).toBe(403);

  await expectNoNetworkAccess();
});

test("the launcher keeps to this computer when no address is given", async () => {
  start(process.execPath, [path.join("scripts", "run-next.mjs"), "start", "-p", String(PORTS.localOnly)]);
  await expect.poll(() => canConnect("127.0.0.1"), { timeout: 25_000 }).toBe(true);
  await expectNoNetworkAccess();
});

test("a server started without the launcher stops and says why", async () => {
  const { child, output } = start(process.execPath, [next, "start", "-p", String(PORTS.localOnly)]);
  await expect.poll(() => child.exitCode, { timeout: 25_000 }).toBe(1);
  expect(output()).toContain("npm start");
  expect(fs.existsSync(path.join(folder, "rnd.sqlite"))).toBe(false);
});
