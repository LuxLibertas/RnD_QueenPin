import path from "node:path";
import { defineConfig } from "vitest/config";

const here = import.meta.dirname;
const inPackages = (name: string) => path.join(here, "node_modules", name);

// The same swaps as scripts/build.mjs, so the tests run the code that ships.
export default defineConfig({
  resolve: {
    alias: [
      { find: /^@\/server\/db\/client$/, replacement: path.join(here, "src/substitutes/db-client.mts") },
      { find: /^next\/cache$/, replacement: path.join(here, "src/substitutes/next-cache.mts") },
      { find: /^next\/navigation$/, replacement: path.join(here, "src/substitutes/next-navigation.mts") },
      { find: /^@\//, replacement: `${path.resolve(here, "../src").replaceAll("\\", "/")}/` },
      { find: /^(zod|better-sqlite3|drizzle-orm)$/, replacement: inPackages("$1") },
      { find: /^drizzle-orm\/(.*)$/, replacement: inPackages("drizzle-orm/$1") },
    ],
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.mts"],
    globalSetup: ["tests/global-setup.mts"],
    pool: "forks",
    // Some tests make hundreds of calls, which can pass the usual five seconds on a busy computer.
    testTimeout: 60_000,
  },
});
