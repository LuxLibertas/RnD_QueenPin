import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyMigrations, migrationTags } from "@/server/db/migrate";
import { getPageData } from "@/server/queries/page-data";
import { getConnection } from "@/server/db/client";
import { readWorkspace } from "../src/reads.mts";
import { openWorkspace, WorkspaceError } from "../src/workspace.mts";
import { direct, fingerprint, MIGRATIONS, onCleanup, tempFolder, workspace } from "./helpers.mts";

/** Both modes must refuse, with the folder exactly as it was. */
function expectRefusal(folder: string, databasePath: string | null, message: RegExp): void {
  const before = fingerprint(folder);
  for (const mode of ["read", "write"] as const) {
    const open = () => openWorkspace({ databasePath, migrationsDir: MIGRATIONS }, mode).sqlite.close();
    expect(open).toThrow(WorkspaceError);
    expect(open).toThrow(message);
  }
  expect(fingerprint(folder)).toEqual(before);
}

describe("a workspace that can't be used is refused, and nothing is created", () => {
  it("has no path set", () => expectRefusal(tempFolder(), null, /No workspace is set/));

  it("has a path that depends on where the server was started", () => expectRefusal(tempFolder(), path.join("data", "rnd.sqlite"), /isn't a full path/));

  it("is missing, in a folder that exists or one that doesn't", () => {
    const folder = tempFolder();
    expectRefusal(folder, path.join(folder, "rnd.sqlite"), /no database at the configured path/);
    expectRefusal(folder, path.join(folder, "nowhere", "rnd.sqlite"), /no database at the configured path/);
    expect(fs.readdirSync(folder)).toEqual([]);
  });

  it("is a folder", () => {
    const folder = tempFolder();
    expectRefusal(folder, folder, /not a file/);
  });

  it("is an empty file", () => {
    const file = path.join(tempFolder(), "rnd.sqlite");
    fs.writeFileSync(file, "");
    expectRefusal(path.dirname(file), file, /is empty/);
  });

  it("isn't SQLite", () => {
    const file = path.join(tempFolder(), "rnd.sqlite");
    fs.writeFileSync(file, "A document that only looks like a database by its name");
    expectRefusal(path.dirname(file), file, /not a QueenPin database/);
  });

  it("is another program's SQLite database, in either journal mode", () => {
    for (const mode of ["DELETE", "WAL"]) {
      const file = path.join(tempFolder(), "rnd.sqlite");
      const other = direct(file);
      other.pragma(`journal_mode = ${mode}`);
      other.exec("CREATE TABLE note (id INTEGER)");
      other.close();
      expectRefusal(path.dirname(file), file, mode === "WAL" ? /isn't stored the way QueenPin/ : /not a QueenPin database/);
    }
  });

  it("is from an older version, which here is 0.1.0's", () => {
    expect(migrationTags(MIGRATIONS).at(-2)).toMatch(/^0012/);
    const file = path.join(tempFolder(), "rnd.sqlite");
    const older = direct(file);
    applyMigrations(older, MIGRATIONS, migrationTags(MIGRATIONS).at(-2));
    older.close();
    expectRefusal(path.dirname(file), file, /older version/);
  });

  it("is from a newer version", () => {
    const { folder, file } = workspace("empty");
    const newer = direct(file);
    newer.prepare(`INSERT INTO __migrations (tag, applied_at) VALUES ('9999_from_the_future', '2030-01-01')`).run();
    newer.close();
    expectRefusal(folder, file, /newer version/);
  });

  it("was left half-saved by a crash, which a connection that can't write can't tidy", async () => {
    const { file } = workspace();
    const writer = direct(file);
    writer.pragma("cache_size = 1");
    writer.exec("BEGIN IMMEDIATE");
    writer.exec("UPDATE work_item SET name = name || ' (unsaved)'; CREATE TABLE filler AS WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 5000) SELECT i, hex(randomblob(100)) AS blob FROM n;");
    const crashed = tempFolder();
    fs.copyFileSync(file, path.join(crashed, "rnd.sqlite"));
    fs.copyFileSync(`${file}-journal`, path.join(crashed, "rnd.sqlite-journal"));
    writer.exec("ROLLBACK");

    const before = fingerprint(crashed);
    await expect(readWorkspace({ databasePath: path.join(crashed, "rnd.sqlite"), migrationsDir: MIGRATIONS }, getPageData)).rejects.toThrow(/Open QueenPin once/);
    expect(fingerprint(crashed)).toEqual(before);
  });
});

it.each(["read", "write"] as const)("a connection to %s trusts no function that the file itself names", (mode) => {
  const { sqlite } = openWorkspace(workspace().location, mode);
  onCleanup(() => void sqlite.close());
  expect(sqlite.pragma("trusted_schema", { simple: true })).toBe(0);
});

describe("a read", () => {
  it("can't write, even with direct SQL", async () => {
    const { location, folder } = workspace();
    const before = fingerprint(folder);
    await expect(readWorkspace(location, () => getConnection().sqlite.exec("UPDATE settings SET currency = 'USD'"))).rejects.toThrow(/readonly/);
    expect(fingerprint(folder)).toEqual(before);
  });

  it("closes the file, so the app can replace it between two calls", async () => {
    const { location, file } = workspace("demo");
    const people = () => readWorkspace(location, () => getPageData().snapshot.people.length);
    expect(await people()).toBeGreaterThan(0);
    const restored = workspace("empty");
    fs.rmSync(file);
    fs.renameSync(restored.file, file);
    expect(await people()).toBe(0);
  });

  it("gives the app's code no connection outside a call", () => {
    expect(() => getConnection()).toThrow(/No workspace is open/);
  });

  it("runs one at a time, and a failure doesn't block the next", async () => {
    const { location } = workspace();
    const results = await Promise.allSettled([
      readWorkspace(location, () => getPageData().snapshot.people.length),
      readWorkspace(location, () => {
        throw new Error("boom");
      }),
      readWorkspace(location, () => getPageData().snapshot.people.length),
    ]);
    expect(results.map((result) => result.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
  });
});
