import { describe, expect, it } from "vitest";
import { heatBackground } from "./heat";

describe("heatBackground", () => {
  it("mixes nothing in at zero and the most at one", () => {
    expect(heatBackground(0)).toBe("color-mix(in srgb, var(--heat) 0%, var(--surface))");
    expect(heatBackground(1)).toBe("color-mix(in srgb, var(--heat) 65%, var(--surface))");
  });

  it("scales in between", () => {
    expect(heatBackground(0.5)).toBe("color-mix(in srgb, var(--heat) 33%, var(--surface))");
  });

  it("stops at the ends, so an over-allocated cell can't get darker than the text allows", () => {
    expect(heatBackground(2.4)).toBe(heatBackground(1));
    expect(heatBackground(-1)).toBe(heatBackground(0));
  });

  it("shows no heat for a value that isn't a number", () => {
    expect(heatBackground(Number.NaN)).toBe(heatBackground(0));
    expect(heatBackground(Number.POSITIVE_INFINITY)).toBe(heatBackground(0));
  });
});
