import { describe, expect, it } from "vitest";
import { niceCeiling } from "./SpendChart";

describe("niceCeiling", () => {
  it("rounds up to 1, 2 or 5 times a power of ten", () => {
    expect(niceCeiling(3)).toBe(5);
    expect(niceCeiling(12_300)).toBe(20_000);
    expect(niceCeiling(48_000)).toBe(50_000);
    expect(niceCeiling(51_000)).toBe(100_000);
  });

  it("keeps a value that is already round, so the line can touch the top", () => {
    expect(niceCeiling(1000)).toBe(1000);
    expect(niceCeiling(200_000)).toBe(200_000);
    expect(niceCeiling(5)).toBe(5);
  });

  it("never gives a scale of zero, which would divide by zero", () => {
    expect(niceCeiling(0)).toBe(1);
    expect(niceCeiling(-10)).toBe(1);
  });

  it("is never below the value", () => {
    for (let value = 1; value < 2_000_000; value = Math.ceil(value * 1.37)) expect(niceCeiling(value)).toBeGreaterThanOrEqual(value);
  });
});
