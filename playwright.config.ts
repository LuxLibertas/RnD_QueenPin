import { defineConfig } from "@playwright/test";
import { PORTS } from "./tests/e2e/ports";

// One production server per kind of database. Specs choose theirs through baseURL. Mutating specs have their own.
function server(name: Exclude<keyof typeof PORTS, "localOnly">, mode: "seed" | "seed-old" | "empty") {
  return {
    command: `node tests/e2e/start-server.mjs ${name} ${PORTS[name]} ${mode}`,
    url: `http://127.0.0.1:${PORTS[name]}`,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: "pipe" as const,
    stderr: "pipe" as const,
  };
}

export default defineConfig({
  testDir: "./tests/e2e",
  testMatch: "**/*.spec.ts",
  outputDir: "./test-results",
  // One worker: the mutating specs share a server, and the suite is small enough not to need more.
  workers: 1,
  timeout: 30_000,
  forbidOnly: true,
  reporter: [["list"]],
  use: {
    // The installed browser, so nothing needs downloading.
    channel: "msedge",
    headless: true,
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    trace: "off",
  },
  webServer: [server("seeded", "seed"), server("empty", "empty"), server("mutable", "seed"), server("fresh", "empty"), server("attention", "seed"), server("register", "seed"), server("dependencies", "seed"), server("timeline", "seed"), server("planning", "seed"), server("snapshots", "seed-old"), server("matrix", "seed"), server("finance", "seed"), server("safeguards", "seed")],
});
