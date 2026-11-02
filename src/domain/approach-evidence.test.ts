import { describe, expect, it } from "vitest";
import { countApproaches, isCurrentApproach, summariseApproach, type ApproachFacts } from "./approach-evidence";
import type { DecisionFacts } from "./gate-status";

function approach(overrides: Partial<ApproachFacts> = {}): ApproachFacts {
  return { id: "a", objectiveId: "o", statement: "S", status: "open", evidenceDates: [], gateIds: [], ...overrides };
}

function decision(overrides: Partial<DecisionFacts> & { id: string }): DecisionFacts {
  return { outcome: "go", decidedOn: "2026-10-01", nextReviewDate: null, supersedesId: null, createdAt: "2026-10-01T09:00:00.000Z", ...overrides };
}

describe("isCurrentApproach", () => {
  it.each(["open", "supported"] as const)("counts %s", (status) => {
    expect(isCurrentApproach(status)).toBe(true);
  });

  it.each(["refuted", "abandoned"] as const)("doesn't count %s", (status) => {
    expect(isCurrentApproach(status)).toBe(false);
  });
});

describe("summariseApproach", () => {
  it("counts evidence and finds the latest, whatever order it's in", () => {
    const summary = summariseApproach(approach({ evidenceDates: ["2026-08-01", "2026-10-01", "2026-09-01"] }), []);
    expect(summary).toMatchObject({ evidenceCount: 3, latestEvidenceOn: "2026-10-01", latestOutcome: null });
  });

  it("has no latest date with no evidence", () => {
    expect(summariseApproach(approach(), [])).toMatchObject({ evidenceCount: 0, latestEvidenceOn: null });
  });

  it("takes the latest outcome across linked gates", () => {
    const gates = [
      { id: "g1", decisions: [decision({ id: "d1", outcome: "defer", decidedOn: "2026-08-01" })] },
      { id: "g2", decisions: [decision({ id: "d2", outcome: "go", decidedOn: "2026-09-01" })] },
      { id: "other", decisions: [decision({ id: "d3", outcome: "no_go", decidedOn: "2026-10-01" })] },
    ];
    expect(summariseApproach(approach({ gateIds: ["g1", "g2"] }), gates)).toMatchObject({ latestOutcome: "go", latestOutcomeOn: "2026-09-01" });
  });

  it("uses the correction, not the record it replaced", () => {
    const gates = [{ id: "g1", decisions: [decision({ id: "d1", outcome: "go" }), decision({ id: "d2", outcome: "pivot", supersedesId: "d1" })] }];
    expect(summariseApproach(approach({ gateIds: ["g1"] }), gates).latestOutcome).toBe("pivot");
  });

  it("has no outcome from an undecided gate", () => {
    expect(summariseApproach(approach({ gateIds: ["g1"] }), [{ id: "g1", decisions: [] }]).latestOutcome).toBeNull();
  });
});

describe("countApproaches", () => {
  it("counts current approaches for this objective, and those with nothing behind them", () => {
    const approaches = [
      approach({ id: "a", evidenceDates: ["2026-10-01"] }),
      approach({ id: "b", status: "supported" }),
      approach({ id: "c", status: "refuted" }),
      approach({ id: "d", objectiveId: "other" }),
    ];
    expect(countApproaches(approaches, "o")).toEqual({ current: 2, withoutEvidence: 1 });
  });

  it("is zero with none", () => {
    expect(countApproaches([], "o")).toEqual({ current: 0, withoutEvidence: 0 });
  });
});
