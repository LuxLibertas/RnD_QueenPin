import { describe, expect, it } from "vitest";
import { buildAttention } from "@/domain/attention";
import { computeKpis } from "@/domain/kpis";
import { personLoads } from "@/domain/portfolio";
import { personResourceRows } from "@/domain/resource-views";
import { DEFAULT_SETTINGS } from "@/domain/settings";
import { getPersonDetail } from "@/server/queries/details";
import { getPortfolioSnapshot } from "@/server/queries/portfolio";
import { addUnavailability, createPerson } from "@/server/services/people";
import { createRisk } from "@/server/services/register";
import { createAllocation } from "@/server/services/resources";
import { archiveWorkItem, createProject, setWorkItemStatus } from "@/server/services/work-items";
import { createTestDatabase } from "./helpers";

const TODAY = "2026-11-03";

function setup() {
  const test = createTestDatabase();
  const project = (name: string, isCritical = false) => createProject(test.ctx, { name, ownerId: null, priority: "high", strategicImportance: "high", baselineStartDate: "2026-01-01", baselineEndDate: "2027-06-01", isCritical });
  const person = createPerson(test.ctx, { name: "Pat", role: "Scientist", capacityMfte: 1000 });
  const allocate = (workItemId: string, mfte: number) => createAllocation(test.ctx, { personId: person, workItemId, startDate: "2026-01-01", endDate: null, mfte });
  const snapshot = () => getPortfolioSnapshot(test.db);
  const attention = () => buildAttention(snapshot(), TODAY, DEFAULT_SETTINGS);
  return { ...test, project, person, allocate, snapshot, attention };
}

describe.each([
  ["cancelled", "cancelled"],
  ["completed", "completed"],
] as const)("allocations on %s work", (_label, status) => {
  function stopped() {
    const test = setup();
    const gone = test.project("Gone");
    const live = test.project("Live");
    test.allocate(gone, 500);
    test.allocate(live, 600);
    setWorkItemStatus(test.ctx, gone, status, "Stopped");
    return { ...test, live };
  }

  it("leave the person's load", () => {
    const { snapshot, person } = stopped();
    expect(personLoads(snapshot(), TODAY, DEFAULT_SETTINGS).get(person)?.allocatedMfte).toBe(600);
  });

  it("don't put someone over capacity", () => {
    const { attention } = stopped();
    expect(attention().resources.map((row) => row.title)).not.toContain("Pat");
  });

  it("leave the team's utilisation", () => {
    const { snapshot } = stopped();
    expect(computeKpis(snapshot(), TODAY, DEFAULT_SETTINGS).teamUtilisationPercent).toBe(60);
  });

  it("leave the By person bar", () => {
    const { snapshot } = stopped();
    expect(personResourceRows(snapshot(), TODAY, DEFAULT_SETTINGS)[0]?.segments.map((segment) => segment.name)).toEqual(["Live"]);
  });
});

describe("too many priorities", () => {
  it("doesn't count work that has stopped", () => {
    const { ctx, project, allocate, attention } = setup();
    const items = ["A", "B", "C", "D"].map((name) => project(name));
    for (const item of items) allocate(item, 100);
    expect(attention().resources.map((row) => row.title)).toContain("Pat");
    setWorkItemStatus(ctx, items[0] as string, "cancelled", "Stopped");
    expect(attention().resources.map((row) => row.title)).not.toContain("Pat");
  });
});

describe("risks on stopped work", () => {
  it("raise no flag, critical or past review", () => {
    const { ctx, project, attention } = setup();
    const item = project("P");
    createRisk(ctx, { workItemId: item, description: "Critical", probability: 5, impact: 4 });
    createRisk(ctx, { workItemId: item, description: "Past review", probability: 1, impact: 1, reviewDate: "2026-01-01" });
    expect(attention().risks).toHaveLength(2);
    setWorkItemStatus(ctx, item, "cancelled", "Stopped");
    expect(attention().risks).toEqual([]);
  });
});

describe("someone with work and no capacity", () => {
  function onLeave() {
    const test = setup();
    test.allocate(test.project("P"), 600);
    addUnavailability(test.ctx, { personId: test.person, kind: "leave", startDate: "2026-10-01", endDate: "2027-01-31" });
    return test;
  }

  it("is flagged, says why, and comes first", () => {
    const { attention } = onLeave();
    const row = attention().resources.find((item) => item.title === "Pat");
    expect(row?.severity).toBe("act");
    expect(row?.reasons.join(" ")).toContain("no capacity available");
    expect(row?.reasons.join(" ")).toContain("leave or other unavailability");
    expect(attention().resources[0]?.title).toBe("Pat");
  });

  it("isn't flagged once the only work has stopped", () => {
    const { ctx, snapshot, attention } = onLeave();
    setWorkItemStatus(ctx, snapshot().workItems[0]?.id as string, "cancelled", "Stopped");
    expect(attention().resources.map((row) => row.title)).not.toContain("Pat");
  });

  it("isn't flagged with nothing allocated", () => {
    const { ctx, person, attention } = setup();
    addUnavailability(ctx, { personId: person, kind: "leave", startDate: "2026-10-01", endDate: "2027-01-31" });
    expect(attention().resources).toEqual([]);
  });
});

describe("a person's page", () => {
  it("marks which allocations count, so its load agrees with every other view", () => {
    const { ctx, db, project, person, allocate } = setup();
    const live = project("Live");
    const cancelled = project("Cancelled");
    const archived = project("Archived");
    for (const item of [live, cancelled, archived]) allocate(item, 200);
    setWorkItemStatus(ctx, cancelled, "cancelled", "Stopped");
    archiveWorkItem(ctx, archived, "Tidied");
    const rows = getPersonDetail(db, person)?.allocations ?? [];
    expect(rows.filter((row) => row.isOnCurrentWork).map((row) => row.workItemName)).toEqual(["Live"]);
    expect(rows).toHaveLength(3);
  });
});
