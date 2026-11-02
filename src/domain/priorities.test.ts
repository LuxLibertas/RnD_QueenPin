import { describe, expect, it } from "vitest";
import { simultaneousWorkItems } from "./priorities";

const WINDOW = { start: "2026-11-02", end: "2026-11-13" };

function allocation(workItemId: string, overrides: { personId?: string; start?: string; end?: string | null; mfte?: number } = {}) {
  return { personId: overrides.personId ?? "a", workItemId, start: overrides.start ?? "2026-01-01", end: overrides.end ?? null, mfte: overrides.mfte ?? 500 };
}

describe("simultaneousWorkItems", () => {
  it("counts each item this person has time on", () => {
    expect(simultaneousWorkItems([allocation("p"), allocation("q"), allocation("r", { personId: "b" })], "a", WINDOW).sort()).toEqual(["p", "q"]);
  });

  it("counts consecutive records on one item once", () => {
    expect(simultaneousWorkItems([allocation("p", { end: "2026-11-05" }), allocation("p", { start: "2026-11-06" })], "a", WINDOW)).toEqual(["p"]);
  });

  it("leaves out work outside the window", () => {
    expect(simultaneousWorkItems([allocation("over", { end: "2026-10-31" }), allocation("later", { start: "2027-01-01" })], "a", WINDOW)).toEqual([]);
  });

  it("counts an item they overlap only part of the window", () => {
    expect(simultaneousWorkItems([allocation("p", { start: "2026-11-12" })], "a", WINDOW)).toEqual(["p"]);
  });

  it("is empty for someone with nothing", () => {
    expect(simultaneousWorkItems([], "a", WINDOW)).toEqual([]);
  });
});
