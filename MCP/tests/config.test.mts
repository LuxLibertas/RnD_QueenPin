import path from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError, readConfig } from "../src/config.mts";

describe("switches", () => {
  it("default to the safest setting when unset or blank", () => {
    const safest = { databasePath: null, allowChanges: false, includeFinance: false, askBeforePermanent: true };
    expect(readConfig({})).toEqual(safest);
    expect(readConfig({ QUEENPIN_DATABASE: " ", QUEENPIN_ALLOW_CHANGES: "", QUEENPIN_INCLUDE_FINANCE: "", QUEENPIN_ASK_BEFORE_PERMANENT: "" })).toEqual(safest);
  });

  it("read true, false, on and off", () => {
    expect(readConfig({ QUEENPIN_ALLOW_CHANGES: "true", QUEENPIN_INCLUDE_FINANCE: "ON", QUEENPIN_ASK_BEFORE_PERMANENT: "off" })).toMatchObject({ allowChanges: true, includeFinance: true, askBeforePermanent: false });
  });

  it("stop the server on anything else, rather than guess", () => {
    for (const value of ["yes", "1", "ture", "${user_config.include_finance}"]) {
      expect(() => readConfig({ QUEENPIN_INCLUDE_FINANCE: value })).toThrow(ConfigError);
    }
  });

  it("need a full path, because the AI app starts the server from a folder of its own", () => {
    // Kept as given, so that opening it can say what's wrong with it (see workspace.test.mts).
    expect(readConfig({ QUEENPIN_DATABASE: "data/rnd.sqlite" }).databasePath).toBe(path.normalize("data/rnd.sqlite"));
    const full = path.resolve("rnd.sqlite");
    expect(readConfig({ QUEENPIN_DATABASE: full }).databasePath).toBe(full);
    // Windows puts quotes round a path copied from Explorer.
    expect(readConfig({ QUEENPIN_DATABASE: `"${full}"` }).databasePath).toBe(full);
    expect(readConfig({ QUEENPIN_DATABASE: '""' }).databasePath).toBeNull();
  });
});
