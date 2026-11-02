import { describe, expect, it } from "vitest";
import { diffHistory, diffVersions, type VersionFacts } from "./version-diff";

function criterion(criterionId: string, overrides: Partial<VersionFacts["criteria"][number]> = {}): VersionFacts["criteria"][number] {
  return { criterionId, metric: "Yield", unit: "%", baselineValue: 18, targetValue: 40, ...overrides };
}

function version(versionNo: number, overrides: Partial<VersionFacts> = {}): VersionFacts {
  return { versionNo, description: "D", rationale: "R", targetOutcome: "T", criteria: [], ...overrides };
}

describe("diffVersions", () => {
  it("is empty when nothing changed", () => {
    const diff = diffVersions(version(1, { criteria: [criterion("a")] }), version(2, { criteria: [criterion("a")] }));
    expect(diff).toMatchObject({ fromVersion: 1, toVersion: 2, isEmpty: true, targetMoved: false });
  });

  it("shows text before and after", () => {
    const diff = diffVersions(version(1), version(2, { targetOutcome: "T2", rationale: "R2" }));
    expect(diff.textChanges).toEqual([
      { field: "rationale", before: "R", after: "R2" },
      { field: "targetOutcome", before: "T", after: "T2" },
    ]);
    expect(diff.isEmpty).toBe(false);
  });

  it("calls out a moved target", () => {
    const diff = diffVersions(version(1, { criteria: [criterion("a")] }), version(2, { criteria: [criterion("a", { targetValue: 60 })] }));
    expect(diff.targetMoved).toBe(true);
    expect(diff.changedCriteria[0]?.target).toEqual({ before: 40, after: 60 });
    expect(diff.changedCriteria[0]?.baseline).toBeNull();
  });

  it("notes a changed baseline, unit or metric, without calling it a moved target", () => {
    const diff = diffVersions(version(1, { criteria: [criterion("a")] }), version(2, { criteria: [criterion("a", { baselineValue: 20, unit: "g", metric: "Mass" })] }));
    expect(diff.targetMoved).toBe(false);
    expect(diff.changedCriteria[0]).toMatchObject({ metric: "Mass", previousMetric: "Yield", unit: "g", previousUnit: "%", baseline: { before: 18, after: 20 } });
  });

  it("matches by identity, so a rename isn't an add and a remove", () => {
    const diff = diffVersions(version(1, { criteria: [criterion("a")] }), version(2, { criteria: [criterion("a", { metric: "Renamed" })] }));
    expect(diff.addedCriteria).toEqual([]);
    expect(diff.removedCriteria).toEqual([]);
  });

  it("finds added and removed criteria", () => {
    const diff = diffVersions(version(1, { criteria: [criterion("old")] }), version(2, { criteria: [criterion("new")] }));
    expect(diff.addedCriteria.map((row) => row.criterionId)).toEqual(["new"]);
    expect(diff.removedCriteria.map((row) => row.criterionId)).toEqual(["old"]);
    expect(diff.targetMoved).toBe(false);
  });

  it("treats a target appearing or disappearing as a move", () => {
    const diff = diffVersions(version(1, { criteria: [criterion("a", { targetValue: null })] }), version(2, { criteria: [criterion("a", { targetValue: 50 })] }));
    expect(diff.targetMoved).toBe(true);
  });
});

describe("diffHistory", () => {
  it("compares each version with the one before, newest first, whatever order it's given", () => {
    const diffs = diffHistory([version(2), version(1), version(3)]);
    expect(diffs.map((diff) => [diff.fromVersion, diff.toVersion])).toEqual([
      [2, 3],
      [1, 2],
    ]);
  });

  it("has nothing to compare with one version, or none", () => {
    expect(diffHistory([version(1)])).toEqual([]);
    expect(diffHistory([])).toEqual([]);
  });
});
