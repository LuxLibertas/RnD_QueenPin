import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { prepareNextArgs } from "../scripts/next-args.mjs";
import { launchProblem } from "@/server/launch-check";

describe("the launcher's address rule", () => {
  it.each([
    [["start", "-H", "0.0.0.0"]],
    [["start", "-H0.0.0.0"]],
    [["start", "--hostname", "192.168.1.5"]],
    [["start", "--hostname=my-pc"]],
    [["dev", "-H", "::"]],
    [["start", "-H", "127.0.0.1.evil.example"]],
    [["start", "-H", ""]],
    [["start", "-H"]],
    // What `npm start -- -H 0.0.0.0` passes: Next would use the last one.
    [["start", "-H", "127.0.0.1", "-H", "0.0.0.0"]],
    [["start", "-H", "0.0.0.0", "-H", "127.0.0.1"]],
    // Next runs dev when no command is given.
    [["-H", "0.0.0.0"]],
  ])("refuses %j", (args) => {
    expect(() => prepareNextArgs(args)).toThrow(/only runs on this computer/);
  });

  it.each([
    [["start", "-H", "127.0.0.1"]],
    [["start", "-H", "127.0.0.1", "-p", "3001"]],
    [["start", "-Hlocalhost"]],
    [["dev", "--hostname", "::1"]],
    [["dev", "--hostname=LOCALHOST"]],
  ])("passes %j on unchanged", (args) => {
    expect(prepareNextArgs(args).args).toEqual(args);
  });

  it("adds the local address when none is given, because Next would listen on every network", () => {
    expect(prepareNextArgs(["start", "-p", "3001"]).args).toEqual(["start", "-H", "127.0.0.1", "-p", "3001"]);
    expect(prepareNextArgs(["dev"]).args).toEqual(["dev", "-H", "127.0.0.1"]);
  });

  it("leaves a build alone", () => {
    expect(prepareNextArgs(["build", "--debug"])).toEqual({ args: ["build", "--debug"], env: {} });
  });

  it("stops with the reason, before Next starts", () => {
    const run = spawnSync(process.execPath, ["scripts/run-next.mjs", "start", "-H", "0.0.0.0"], { encoding: "utf8", timeout: 20_000 });
    expect(run.status).toBe(1);
    expect(run.stdout).toBe("");
    expect(run.stderr).toMatch(/^R&D QueenPin only runs on this computer.*0\.0\.0\.0/);
    expect(run.stderr).not.toContain("    at ");
  });
});

describe("the server's own check that the launcher started it", () => {
  it.each(["start", "dev"])("accepts a server started with %s", (command) => {
    expect(launchProblem(prepareNextArgs([command]).env)).toBeNull();
  });

  it("refuses one started any other way, and says what to do", () => {
    expect(launchProblem({})).toMatch(/npm start/);
    expect(launchProblem(prepareNextArgs([]).env)).toMatch(/npm start/);
  });
});
