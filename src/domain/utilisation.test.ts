import { describe, expect, it } from "vitest";
import { averageMfte, effectiveCapacityOnDay, nextDaysWindow, personLoad, teamUtilisationPercent } from "./utilisation";

// Monday 2 to Friday 13 November 2026: exactly ten weekdays, and a weekend in the middle.
const TWO_WEEKS = { start: "2026-11-02", end: "2026-11-13" };

describe("nextDaysWindow", () => {
  it("starts today and spans the given number of days", () => {
    expect(nextDaysWindow("2026-11-02", 28)).toEqual({ start: "2026-11-02", end: "2026-11-29" });
    expect(nextDaysWindow("2026-11-02", 1)).toEqual({ start: "2026-11-02", end: "2026-11-02" });
  });
});

describe("effectiveCapacityOnDay", () => {
  const leave = (start: string, end: string | null, capacityLostPermille = 1000) => ({ start, end, capacityLostPermille });

  it("is the full capacity with no unavailability", () => {
    expect(effectiveCapacityOnDay(1000, [], "2026-11-02")).toBe(1000);
  });

  it("is zero on full leave, and full capacity on either side of it", () => {
    const ranges = [leave("2026-11-03", "2026-11-04")];
    expect(effectiveCapacityOnDay(1000, ranges, "2026-11-03")).toBe(0);
    expect(effectiveCapacityOnDay(1000, ranges, "2026-11-04")).toBe(0);
    expect(effectiveCapacityOnDay(1000, ranges, "2026-11-02")).toBe(1000);
    expect(effectiveCapacityOnDay(1000, ranges, "2026-11-05")).toBe(1000);
  });

  it("reduces proportionally for a partial loss, from the person's own capacity", () => {
    expect(effectiveCapacityOnDay(800, [leave("2026-11-01", null, 250)], "2026-11-02")).toBe(600);
  });

  it("adds overlapping periods, and caps the loss at everything", () => {
    expect(effectiveCapacityOnDay(1000, [leave("2026-11-01", null, 200), leave("2026-11-01", null, 300)], "2026-11-02")).toBe(500);
    expect(effectiveCapacityOnDay(1000, [leave("2026-11-01", null, 800), leave("2026-11-01", null, 800)], "2026-11-02")).toBe(0);
  });

  it("treats a null end as open-ended", () => {
    expect(effectiveCapacityOnDay(1000, [leave("2026-01-01", null)], "2030-01-01")).toBe(0);
  });
});

describe("averageMfte", () => {
  it("averages over weekdays only", () => {
    // Monday to Friday of the first week: five of the ten weekdays.
    expect(averageMfte([{ start: "2026-11-02", end: "2026-11-06", mfte: 400 }], TWO_WEEKS)).toBe(200);
  });

  it("isn't changed by a range that only touches a weekend", () => {
    expect(averageMfte([{ start: "2026-11-07", end: "2026-11-08", mfte: 400 }], TWO_WEEKS)).toBe(0);
  });

  it("adds overlapping ranges", () => {
    const ranges = [
      { start: "2026-01-01", end: null, mfte: 300 },
      { start: "2026-01-01", end: null, mfte: 200 },
    ];
    expect(averageMfte(ranges, TWO_WEEKS)).toBe(500);
  });

  it("is zero for a window with no weekdays", () => {
    expect(averageMfte([{ start: "2026-01-01", end: null, mfte: 300 }], { start: "2026-11-07", end: "2026-11-08" })).toBe(0);
  });
});

describe("personLoad", () => {
  const allocation = (mfte: number) => ({ start: "2026-01-01", end: null, mfte });

  it("measures against the person's own capacity, so part-time isn't flattered", () => {
    const load = personLoad(800, [allocation(400)], [], TWO_WEEKS);
    expect(load).toMatchObject({ allocatedMfte: 400, effectiveCapacityMfte: 800, utilisationPercent: 50 });
  });

  it("rises above 100% when over-allocated", () => {
    expect(personLoad(1000, [allocation(1300)], [], TWO_WEEKS).utilisationPercent).toBe(130);
  });

  it("rises when leave reduces capacity but allocations continue", () => {
    const halfTheWindow = [{ start: "2026-11-02", end: "2026-11-06", capacityLostPermille: 1000 }];
    const load = personLoad(1000, [allocation(1000)], halfTheWindow, TWO_WEEKS);
    expect(load.effectiveCapacityMfte).toBe(500);
    expect(load.utilisationPercent).toBe(200);
  });

  it("counts a time-bounded allocation only for its days", () => {
    const load = personLoad(1000, [{ start: "2026-11-02", end: "2026-11-06", mfte: 1000 }], [], TWO_WEEKS);
    expect(load.allocatedMfte).toBe(500);
  });

  it("returns null utilisation at zero capacity, not 0% or Infinity", () => {
    expect(personLoad(0, [allocation(500)], [], TWO_WEEKS).utilisationPercent).toBeNull();
  });

  it("returns null utilisation for someone on leave the whole window", () => {
    expect(personLoad(1000, [allocation(500)], [{ start: "2026-01-01", end: null, capacityLostPermille: 1000 }], TWO_WEEKS).utilisationPercent).toBeNull();
  });

  it("is zero with capacity but no allocations", () => {
    expect(personLoad(1000, [], [], TWO_WEEKS).utilisationPercent).toBe(0);
  });

  it("handles a window with no weekdays", () => {
    expect(personLoad(1000, [allocation(500)], [], { start: "2026-11-07", end: "2026-11-08" }).utilisationPercent).toBeNull();
  });
});

describe("teamUtilisationPercent", () => {
  const load = (allocatedMfte: number, effectiveCapacityMfte: number) => ({ capacityMfte: 1000, allocatedMfte, effectiveCapacityMfte, utilisationPercent: null });

  it("weights by capacity, rather than averaging people's percentages", () => {
    // Averaging percentages would give (100 + 50) / 2 = 75. The real figure is 1100 of 1200.
    expect(teamUtilisationPercent([load(1000, 1000), load(100, 200)])).toBeCloseTo(91.67, 1);
  });

  it("is null for an empty team", () => {
    expect(teamUtilisationPercent([])).toBeNull();
  });
});
