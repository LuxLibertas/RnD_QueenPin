import { describe, expect, it } from "vitest";
import { ageInDays, isStale } from "./freshness";

const TODAY = "2026-11-02";

describe("ageInDays", () => {
  it("counts calendar days", () => {
    expect(ageInDays(new Date(2026, 9, 23, 12).toISOString(), TODAY)).toBe(10);
  });

  it("is zero today, whatever the time", () => {
    expect(ageInDays(new Date(2026, 10, 2, 0, 1).toISOString(), TODAY)).toBe(0);
    expect(ageInDays(new Date(2026, 10, 2, 23, 59).toISOString(), TODAY)).toBe(0);
  });

  it("never goes negative for a timestamp later than today", () => {
    expect(ageInDays(new Date(2026, 10, 5, 12).toISOString(), TODAY)).toBe(0);
  });

  it("is null if it never happened", () => {
    expect(ageInDays(null, TODAY)).toBeNull();
  });
});

describe("isStale", () => {
  it("is stale only once past the threshold", () => {
    expect(isStale(new Date(2026, 9, 3, 12).toISOString(), TODAY, 30)).toBe(false);
    expect(isStale(new Date(2026, 9, 2, 12).toISOString(), TODAY, 30)).toBe(true);
  });

  it("treats no recorded update as stale", () => {
    expect(isStale(null, TODAY, 30)).toBe(true);
  });
});
