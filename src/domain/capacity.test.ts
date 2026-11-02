import { describe, expect, it } from "vitest";
import {
  formatCapacity,
  formatFte,
  ftePercentToMfte,
  hoursPerWeekToMfte,
  mfteToFtePercent,
  mfteToHoursPerWeek,
  utilisationPercent,
} from "./capacity";

describe("unit conversion", () => {
  it("converts between mFTE and FTE %", () => {
    expect(mfteToFtePercent(1000)).toBe(100);
    expect(mfteToFtePercent(0)).toBe(0);
    expect(ftePercentToMfte(37.5)).toBe(375);
  });

  it("converts between mFTE and hours per week", () => {
    expect(mfteToHoursPerWeek(500, 40)).toBe(20);
    expect(hoursPerWeekToMfte(20, 40)).toBe(500);
  });

  it("round-trips whole-hour values without drift", () => {
    for (let hours = 0; hours <= 40; hours += 1) {
      expect(mfteToHoursPerWeek(hoursPerWeekToMfte(hours, 40), 40)).toBeCloseTo(hours, 10);
    }
  });

  it("rejects a non-positive standard week", () => {
    expect(() => hoursPerWeekToMfte(10, 0)).toThrow(/positive/);
  });
});

describe("utilisationPercent", () => {
  it("measures against the person's capacity, not 1.0 FTE", () => {
    expect(utilisationPercent(400, 800)).toBe(50);
  });

  it("can exceed 100%", () => {
    expect(utilisationPercent(1300, 1000)).toBe(130);
  });

  it("returns null at zero capacity rather than 0% or Infinity", () => {
    expect(utilisationPercent(500, 0)).toBeNull();
    expect(utilisationPercent(0, 0)).toBeNull();
  });
});

describe("formatFte", () => {
  it("reads naturally, with no trailing zeros", () => {
    expect(formatFte(800)).toBe("0.8 FTE");
    expect(formatFte(1000)).toBe("1 FTE");
    expect(formatFte(125)).toBe("0.125 FTE");
    expect(formatFte(0)).toBe("0 FTE");
  });
});

describe("formatCapacity", () => {
  it("shows both display units from the same stored value", () => {
    expect(formatCapacity(500, "fte_percent", 40)).toBe("50% FTE");
    expect(formatCapacity(500, "hours_per_week", 40)).toBe("20 h/week");
  });

  it("keeps at most one decimal place", () => {
    expect(formatCapacity(333, "hours_per_week", 37.5)).toBe("12.5 h/week");
    expect(formatCapacity(125, "fte_percent", 40)).toBe("12.5% FTE");
  });
});
