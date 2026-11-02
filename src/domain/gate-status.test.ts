import { describe, expect, it } from "vitest";
import { effectiveDecisions, gateState, latestDecision, needsDecisionSoon, openConditions, type ConditionFacts, type DecisionFacts } from "./gate-status";

const TODAY = "2026-11-02";

function decision(overrides: Partial<DecisionFacts> & { id: string }): DecisionFacts {
  return { outcome: "go", decidedOn: "2026-10-01", nextReviewDate: null, supersedesId: null, createdAt: "2026-10-01T09:00:00.000Z", ...overrides };
}

function condition(overrides: Partial<ConditionFacts> & { id: string; decisionId: string }): ConditionFacts {
  return { description: "C", status: "open", dueDate: null, ...overrides };
}

describe("effectiveDecisions", () => {
  it("leaves out a record that was corrected", () => {
    const decisions = [decision({ id: "a" }), decision({ id: "b", supersedesId: "a", createdAt: "2026-10-02T09:00:00.000Z" })];
    expect(effectiveDecisions(decisions).map((row) => row.id)).toEqual(["b"]);
  });

  it("follows a chain of corrections", () => {
    const decisions = [decision({ id: "a" }), decision({ id: "b", supersedesId: "a" }), decision({ id: "c", supersedesId: "b" })];
    expect(effectiveDecisions(decisions).map((row) => row.id)).toEqual(["c"]);
  });

  it("orders by decision date, then by when it was recorded", () => {
    const decisions = [
      decision({ id: "later", decidedOn: "2026-10-05" }),
      decision({ id: "second", decidedOn: "2026-10-01", createdAt: "2026-10-01T10:00:00.000Z" }),
      decision({ id: "first", decidedOn: "2026-10-01", createdAt: "2026-10-01T09:00:00.000Z" }),
    ];
    expect(effectiveDecisions(decisions).map((row) => row.id)).toEqual(["first", "second", "later"]);
  });

  it("doesn't reorder the caller's array", () => {
    const decisions = [decision({ id: "b", decidedOn: "2026-10-05" }), decision({ id: "a" })];
    effectiveDecisions(decisions);
    expect(decisions[0]?.id).toBe("b");
  });
});

describe("gateState", () => {
  const planned = { baselineDate: "2026-11-20", forecastDate: "2026-12-01" };

  it("awaits a decision when none exists, due on the forecast", () => {
    expect(gateState({ ...planned, decisions: [] }, TODAY)).toMatchObject({ isAwaitingDecision: true, dueDate: "2026-12-01", isOverdue: false, isDeferred: false });
  });

  it("falls back to the baseline with no forecast", () => {
    expect(gateState({ baselineDate: "2026-11-20", forecastDate: null, decisions: [] }, TODAY).dueDate).toBe("2026-11-20");
  });

  it("is overdue when the date has passed with no decision", () => {
    expect(gateState({ baselineDate: "2026-10-28", forecastDate: "2026-10-28", decisions: [] }, TODAY).isOverdue).toBe(true);
  });

  it("isn't overdue on the day itself", () => {
    expect(gateState({ baselineDate: TODAY, forecastDate: TODAY, decisions: [] }, TODAY).isOverdue).toBe(false);
  });

  it("has no due date, and isn't overdue, when no date is set", () => {
    expect(gateState({ baselineDate: null, forecastDate: null, decisions: [] }, TODAY)).toMatchObject({ isAwaitingDecision: true, dueDate: null, isOverdue: false });
  });

  it("still awaits a decision after a DEFER, due on its review date", () => {
    const state = gateState({ ...planned, decisions: [decision({ id: "a", outcome: "defer", nextReviewDate: "2026-10-30" })] }, TODAY);
    expect(state).toMatchObject({ isAwaitingDecision: true, isDeferred: true, dueDate: "2026-10-30", isOverdue: true });
  });

  it("falls back to the planned date for a DEFER with no review date", () => {
    expect(gateState({ ...planned, decisions: [decision({ id: "a", outcome: "defer" })] }, TODAY).dueDate).toBe("2026-12-01");
  });

  it.each(["go", "conditional_go", "pivot", "no_go"] as const)("is decided after %s", (outcome) => {
    expect(gateState({ ...planned, decisions: [decision({ id: "a", outcome, nextReviewDate: "2026-01-01" })] }, TODAY)).toMatchObject({
      isAwaitingDecision: false,
      dueDate: null,
      isOverdue: false,
    });
  });

  it("is decided when a GO follows a DEFER", () => {
    const decisions = [decision({ id: "a", outcome: "defer", decidedOn: "2026-09-01" }), decision({ id: "b", outcome: "go", decidedOn: "2026-10-01" })];
    expect(gateState({ ...planned, decisions }, TODAY).isAwaitingDecision).toBe(false);
  });

  it("awaits again when a GO is corrected to a DEFER", () => {
    const decisions = [decision({ id: "a", outcome: "go" }), decision({ id: "b", outcome: "defer", supersedesId: "a", nextReviewDate: "2026-12-05" })];
    expect(gateState({ ...planned, decisions }, TODAY)).toMatchObject({ isAwaitingDecision: true, dueDate: "2026-12-05" });
  });
});

describe("needsDecisionSoon", () => {
  const gate = (date: string) => ({ baselineDate: date, forecastDate: date, decisions: [] });

  it("includes overdue gates and the last day of the look-ahead", () => {
    expect(needsDecisionSoon(gate("2026-10-01"), TODAY, 30)).toBe(true);
    expect(needsDecisionSoon(gate("2026-12-02"), TODAY, 30)).toBe(true);
  });

  it("leaves out gates beyond the look-ahead", () => {
    expect(needsDecisionSoon(gate("2026-12-03"), TODAY, 30)).toBe(false);
  });

  it("leaves out decided gates and gates with no date", () => {
    expect(needsDecisionSoon({ ...gate(TODAY), decisions: [decision({ id: "a" })] }, TODAY, 30)).toBe(false);
    expect(needsDecisionSoon({ baselineDate: null, forecastDate: null, decisions: [] }, TODAY, 30)).toBe(false);
  });
});

describe("latestDecision", () => {
  it("is null with no decisions", () => {
    expect(latestDecision([])).toBeNull();
  });
});

describe("openConditions", () => {
  const conditional = decision({ id: "d1", outcome: "conditional_go" });

  it("lists only open conditions", () => {
    const conditions = [condition({ id: "c1", decisionId: "d1" }), condition({ id: "c2", decisionId: "d1", status: "met" }), condition({ id: "c3", decisionId: "d1", status: "waived" })];
    expect(openConditions([conditional], conditions).map((row) => row.id)).toEqual(["c1"]);
  });

  it("drops conditions from a corrected decision", () => {
    const decisions = [conditional, decision({ id: "d2", outcome: "conditional_go", supersedesId: "d1" })];
    const conditions = [condition({ id: "old", decisionId: "d1" }), condition({ id: "new", decisionId: "d2" })];
    expect(openConditions(decisions, conditions).map((row) => row.id)).toEqual(["new"]);
  });

  it("drops conditions once a later decision replaces the conditional one", () => {
    const decisions = [conditional, decision({ id: "d2", outcome: "no_go", decidedOn: "2026-10-20" })];
    expect(openConditions(decisions, [condition({ id: "c1", decisionId: "d1" })])).toEqual([]);
  });

  it("is empty with no decisions", () => {
    expect(openConditions([], [])).toEqual([]);
  });
});
