import { describe, expect, it } from "vitest";
import { buildRiskMatrix, isCriticalRisk, isPastReview, isUnresolved, riskScore } from "./risks";

const TODAY = "2026-11-02";

describe("riskScore", () => {
  it("multiplies probability by impact", () => {
    expect(riskScore({ probability: 4, impact: 5 })).toBe(20);
  });
});

describe("isUnresolved", () => {
  it.each(["open", "mitigating"] as const)("counts %s", (status) => {
    expect(isUnresolved({ status })).toBe(true);
  });

  it.each(["accepted", "closed"] as const)("doesn't count %s", (status) => {
    expect(isUnresolved({ status })).toBe(false);
  });
});

describe("isCriticalRisk", () => {
  it("fires at the threshold, not just above it", () => {
    expect(isCriticalRisk({ status: "open", probability: 3, impact: 5 }, 15)).toBe(true);
    expect(isCriticalRisk({ status: "open", probability: 2, impact: 7 }, 15)).toBe(false);
  });

  it("follows the threshold from Settings", () => {
    expect(isCriticalRisk({ status: "open", probability: 2, impact: 2 }, 4)).toBe(true);
  });

  it("doesn't fire once accepted or closed", () => {
    expect(isCriticalRisk({ status: "accepted", probability: 5, impact: 5 }, 15)).toBe(false);
    expect(isCriticalRisk({ status: "closed", probability: 5, impact: 5 }, 15)).toBe(false);
  });
});

describe("isPastReview", () => {
  it("fires after the date, not on it", () => {
    expect(isPastReview({ status: "open", reviewDate: "2026-11-01" }, TODAY)).toBe(true);
    expect(isPastReview({ status: "open", reviewDate: TODAY }, TODAY)).toBe(false);
  });

  it("includes accepted risks, which still need revisiting, but not closed ones", () => {
    expect(isPastReview({ status: "accepted", reviewDate: "2026-11-01" }, TODAY)).toBe(true);
    expect(isPastReview({ status: "closed", reviewDate: "2026-11-01" }, TODAY)).toBe(false);
  });

  it("doesn't fire with no review date", () => {
    expect(isPastReview({ status: "open", reviewDate: null }, TODAY)).toBe(false);
  });
});

describe("buildRiskMatrix", () => {
  it("is 5 × 5, highest probability on top, and lowest impact on the left", () => {
    const matrix = buildRiskMatrix([], 15);
    expect(matrix).toHaveLength(5);
    expect(matrix.every((row) => row.length === 5)).toBe(true);
    expect(matrix[0]?.[0]).toMatchObject({ probability: 5, impact: 1, score: 5 });
    expect(matrix[4]?.[4]).toMatchObject({ probability: 1, impact: 5, score: 5 });
  });

  it("counts risks into the right cell", () => {
    const matrix = buildRiskMatrix(
      [
        { status: "open", probability: 4, impact: 5 },
        { status: "mitigating", probability: 4, impact: 5 },
        { status: "open", probability: 1, impact: 1 },
      ],
      15,
    );
    expect(matrix[1]?.[4]).toMatchObject({ count: 2, score: 20 });
    expect(matrix[4]?.[0]).toMatchObject({ count: 1 });
    expect(matrix.flat().reduce((total, cell) => total + cell.count, 0)).toBe(3);
  });

  it("leaves closed risks out, and keeps accepted ones", () => {
    const matrix = buildRiskMatrix(
      [
        { status: "closed", probability: 1, impact: 1 },
        { status: "accepted", probability: 1, impact: 1 },
      ],
      15,
    );
    expect(matrix[4]?.[0]?.count).toBe(1);
  });

  it("marks critical cells from the Settings threshold", () => {
    expect(buildRiskMatrix([], 15)[2]?.[4]?.isCritical).toBe(true);
    expect(buildRiskMatrix([], 16)[2]?.[4]?.isCritical).toBe(false);
  });
});
