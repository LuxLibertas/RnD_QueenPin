import { describe, expect, it } from "vitest";
import { searchEntries, type SearchEntry } from "./search";

function entry(name: string, overrides: Partial<SearchEntry> = {}): SearchEntry {
  return { type: "Project", name, href: `/x/${name}`, isArchived: false, ...overrides };
}

describe("searchEntries", () => {
  it("ignores case", () => {
    expect(searchEntries([entry("mRNA lead molecule")], "MRNA").map((row) => row.name)).toEqual(["mRNA lead molecule"]);
  });

  it("matches words in any order", () => {
    expect(searchEntries([entry("LNP formulation optimisation")], "optimisation lnp")).toHaveLength(1);
  });

  it("matches the kind of record, so a word like gate lists the gates", () => {
    const rows = searchEntries([entry("Route selection", { type: "Gate" }), entry("Kit")], "gate");
    expect(rows.map((row) => row.name)).toEqual(["Route selection"]);
  });

  it("needs every word to match", () => {
    expect(searchEntries([entry("LNP formulation")], "lnp capping")).toEqual([]);
  });

  it("puts names starting with the query first", () => {
    const rows = searchEntries([entry("Early gate review"), entry("Gate review")], "gate");
    expect(rows[0]?.name).toBe("Gate review");
  });

  it("keeps archived records reachable, but last", () => {
    const rows = searchEntries([entry("Gate old", { isArchived: true }), entry("Later gate")], "gate");
    expect(rows.map((row) => row.name)).toEqual(["Later gate", "Gate old"]);
  });

  it("offers the sections for an empty query", () => {
    const rows = searchEntries([entry("Project"), entry("Settings", { type: "Section" })], "  ");
    expect(rows.map((row) => row.name)).toEqual(["Settings"]);
  });

  it("respects the limit", () => {
    const rows = Array.from({ length: 30 }, (_, index) => entry(`Item ${index}`));
    expect(searchEntries(rows, "item", 5)).toHaveLength(5);
  });

  it("finds nothing in nothing", () => {
    expect(searchEntries([], "x")).toEqual([]);
  });
});
