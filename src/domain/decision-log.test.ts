import { describe, expect, it } from "vitest";
import { filterDecisions, type LogEntryFacts } from "./decision-log";

function entry(title: string, overrides: Partial<LogEntryFacts> = {}): LogEntryFacts {
  return { kind: "log", title, rationale: "", category: "scope", decidedBy: null, workItemName: null, ...overrides };
}

const ENTRIES = [
  entry("Drop the second construct", { workItemName: "GC-rich kit", rationale: "Not enough capacity" }),
  entry("Prioritise mRNA", { category: "priority", decidedBy: "Michal" }),
  entry("Formulation go/no-go", { kind: "gate", category: null, rationale: "Evidence is strong" }),
];

function titles(query: string, filter: Parameters<typeof filterDecisions>[2] = null): string[] {
  return filterDecisions(ENTRIES, query, filter).map((row) => row.title);
}

describe("filterDecisions", () => {
  it("returns everything with no search and no filter", () => {
    expect(titles("")).toHaveLength(3);
    expect(titles("   ")).toHaveLength(3);
  });

  it("searches title, rationale, who decided and the work, ignoring case", () => {
    expect(titles("DROP")).toEqual(["Drop the second construct"]);
    expect(titles("capacity")).toEqual(["Drop the second construct"]);
    expect(titles("michal")).toEqual(["Prioritise mRNA"]);
    expect(titles("gc-rich")).toEqual(["Drop the second construct"]);
  });

  it("needs every word, in any order and any field", () => {
    expect(titles("kit drop")).toEqual(["Drop the second construct"]);
    expect(titles("kit mrna")).toEqual([]);
  });

  it("filters by category", () => {
    expect(titles("", "priority")).toEqual(["Prioritise mRNA"]);
  });

  it("filters to gate decisions, which have no category", () => {
    expect(titles("", "gate")).toEqual(["Formulation go/no-go"]);
  });

  it("combines the two", () => {
    expect(titles("evidence", "gate")).toEqual(["Formulation go/no-go"]);
    expect(titles("evidence", "scope")).toEqual([]);
  });
});
