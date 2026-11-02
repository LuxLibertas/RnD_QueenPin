import { describe, expect, it } from "vitest";
import { requiredMfte, workItemResources, type RequirementRange } from "./resource-summary";

const TWO_WEEKS = { start: "2026-11-02", end: "2026-11-13" };

function requirement(mfte: number, overrides: Partial<RequirementRange> = {}): RequirementRange {
  return { start: "2026-01-01", end: null, mfte, skillId: null, ...overrides };
}

describe("requiredMfte", () => {
  it("is null with no requirement, which isn't the same as needing nothing", () => {
    expect(requiredMfte([], TWO_WEEKS)).toBeNull();
  });

  it("adds general requirements", () => {
    expect(requiredMfte([requirement(500), requirement(300)], TWO_WEEKS)).toBe(800);
  });

  it("counts a skill requirement within the general one, not on top", () => {
    expect(requiredMfte([requirement(1800), requirement(400, { skillId: "lcms" })], TWO_WEEKS)).toBe(1800);
  });

  it("uses skill requirements when they exceed the general one, or stand alone", () => {
    expect(requiredMfte([requirement(100), requirement(400, { skillId: "lcms" })], TWO_WEEKS)).toBe(400);
    expect(requiredMfte([requirement(400, { skillId: "lcms" })], TWO_WEEKS)).toBe(400);
  });

  it("averages a time-bounded requirement over the window's weekdays", () => {
    expect(requiredMfte([requirement(1000, { start: "2026-11-02", end: "2026-11-06" })], TWO_WEEKS)).toBe(500);
  });

  it("is zero when a requirement exists but falls outside the window", () => {
    expect(requiredMfte([requirement(1000, { start: "2027-01-01" })], TWO_WEEKS)).toBe(0);
  });

  it("is zero for a window with no weekdays", () => {
    expect(requiredMfte([requirement(1000)], { start: "2026-11-07", end: "2026-11-08" })).toBe(0);
  });
});

describe("workItemResources", () => {
  const allocation = (personId: string, mfte: number, start = "2026-01-01", end: string | null = null) => ({ personId, mfte, start, end });

  it("flags work with less allocated than required", () => {
    const resources = workItemResources([allocation("a", 200), allocation("b", 300)], [requirement(1500)], TWO_WEEKS);
    expect(resources).toEqual({ allocatedMfte: 500, requiredMfte: 1500, peopleCount: 2, isUnderResourced: true });
  });

  it("doesn't flag work that meets its requirement exactly", () => {
    expect(workItemResources([allocation("a", 800)], [requirement(800)], TWO_WEEKS).isUnderResourced).toBe(false);
  });

  it("doesn't flag work with no stated requirement", () => {
    expect(workItemResources([], [], TWO_WEEKS)).toEqual({ allocatedMfte: 0, requiredMfte: null, peopleCount: 0, isUnderResourced: false });
  });

  it("counts a person once, across consecutive allocations", () => {
    const rows = [allocation("a", 200, "2026-01-01", "2026-11-06"), allocation("a", 400, "2026-11-07", null)];
    expect(workItemResources(rows, [], TWO_WEEKS).peopleCount).toBe(1);
  });

  it("doesn't count someone whose allocation ended before the window", () => {
    expect(workItemResources([allocation("a", 200, "2026-01-01", "2026-10-31")], [], TWO_WEEKS).peopleCount).toBe(0);
  });
});
