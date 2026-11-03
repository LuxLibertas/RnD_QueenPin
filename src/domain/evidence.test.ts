import { describe, expect, it } from "vitest";
import { evidenceLocation, filterEvidence, type EvidenceFacts, type EvidenceFilter } from "./evidence";

const TODAY = "2026-11-16";

function entry(overrides: Partial<EvidenceFacts> = {}): EvidenceFacts {
  return { kind: "summary", title: "Run 1", uri: null, summary: "", recordedOn: "2026-11-01", isArchived: false, supports: [], ...overrides };
}

const NO_FILTER: EvidenceFilter = { query: "", kind: null, supports: null, age: null, includeArchived: false };

describe("evidenceLocation", () => {
  it("makes a link of http and https", () => {
    expect(evidenceLocation("https://example.org/paper")).toEqual({ type: "web", href: "https://example.org/paper" });
    expect(evidenceLocation("HTTP://example.org")).toEqual({ type: "web", href: "HTTP://example.org" });
  });

  it("offers a file reference as text to copy, because browsers refuse file:// from a web page", () => {
    expect(evidenceLocation("file:///shared/capping/cost-model.xlsx")).toEqual({ type: "path", text: "file:///shared/capping/cost-model.xlsx" });
    expect(evidenceLocation("S:\\lab\\run 4.xlsx")).toEqual({ type: "path", text: "S:\\lab\\run 4.xlsx" });
  });

  it.each(["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,<script>alert(1)</script>", "vbscript:x", " javascript:alert(1)"])("never makes a link of %s", (uri) => {
    expect(evidenceLocation(uri)?.type).toBe("path");
  });

  it("doesn't make a link of something that only starts like one", () => {
    expect(evidenceLocation("http://")?.type).toBe("path");
  });

  it("is nothing when there's nothing", () => {
    expect(evidenceLocation(null)).toBeNull();
    expect(evidenceLocation("   ")).toBeNull();
  });
});

describe("filterEvidence", () => {
  const filter = (entries: readonly EvidenceFacts[], overrides: Partial<EvidenceFilter>) => filterEvidence(entries, { ...NO_FILTER, ...overrides }, TODAY, 30).map((row) => row.title);

  it("puts the newest first, then by title", () => {
    const rows = [entry({ title: "B", recordedOn: "2026-10-01" }), entry({ title: "D", recordedOn: "2026-11-01" }), entry({ title: "C", recordedOn: "2026-11-01" })];
    expect(filter(rows, {})).toEqual(["C", "D", "B"]);
  });

  it("hides archived records unless asked", () => {
    const rows = [entry({ title: "Live" }), entry({ title: "Old", isArchived: true })];
    expect(filter(rows, {})).toEqual(["Live"]);
    expect(filter(rows, { includeArchived: true })).toEqual(["Live", "Old"]);
  });

  it("filters by kind and by what it supports", () => {
    const rows = [
      entry({ title: "File", kind: "file", supports: [{ type: "gate", id: "g", name: "Gate" }] }),
      entry({ title: "Note", supports: [{ type: "hypothesis", id: "h", name: "Idea" }, { type: "project", id: "p", name: "Kit" }] }),
    ];
    expect(filter(rows, { kind: "file" })).toEqual(["File"]);
    expect(filter(rows, { supports: "project" })).toEqual(["Note"]);
    expect(filter(rows, { supports: "milestone" })).toEqual([]);
  });

  it("splits by age at the threshold, which counts as recent", () => {
    const rows = [entry({ title: "Edge", recordedOn: "2026-10-17" }), entry({ title: "Over", recordedOn: "2026-10-16" })];
    expect(filter(rows, { age: "recent" })).toEqual(["Edge"]);
    expect(filter(rows, { age: "older" })).toEqual(["Over"]);
  });

  it("searches title, summary, location and what it supports, ignoring case", () => {
    const rows = [
      entry({ title: "By title LCMS" }),
      entry({ title: "By summary", summary: "lcms trace" }),
      entry({ title: "By location", uri: "S:\\LCMS\\run.xlsx" }),
      entry({ title: "By support", supports: [{ type: "gate", id: "g", name: "LCMS gate" }] }),
      entry({ title: "Unrelated" }),
    ];
    expect(filter(rows, { query: " lcms " })).toHaveLength(4);
  });

  it("is empty for no records", () => {
    expect(filter([], {})).toEqual([]);
  });
});
