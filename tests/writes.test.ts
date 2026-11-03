import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { allocation, changeEvent, objective, project, workItem } from "@/server/db/schema";
import { createGate } from "@/server/services/gates";
import { createMilestone } from "@/server/services/milestones";
import { createPerson } from "@/server/services/people";
import { addEvidence } from "@/server/services/register";
import { createAllocation, releaseAllocations } from "@/server/services/resources";
import { commitProjectBaseline, createObjective, createProject, saveObjective, saveProject } from "@/server/services/work-items";
import { createTestDatabase } from "./helpers";

const TODAY = "2026-11-03";

function setup() {
  const test = createTestDatabase();
  const newProject = (name = "P") => createProject(test.ctx, { name, ownerId: null, priority: "high", strategicImportance: "high", baselineStartDate: "2026-01-01", baselineEndDate: "2027-06-01" });
  const summaries = (workItemId: string) => test.db.select().from(changeEvent).where(eq(changeEvent.workItemId, workItemId)).all().map((row) => row.summary);
  return { ...test, newProject, summaries };
}

const identity = { ownerId: null, priority: "high", strategicImportance: "high", isCritical: false } as const;

describe("saving a project", () => {
  it("changes everything together", () => {
    const { ctx, db, newProject } = setup();
    const id = newProject();
    saveProject(ctx, id, { ...identity, name: "Renamed", status: "blocked", description: "New scope", deliverables: "", forecastStartDate: "2026-02-01", forecastEndDate: "2027-07-01", actualStartDate: null, actualEndDate: null });
    expect(db.select().from(workItem).where(eq(workItem.id, id)).get()).toMatchObject({ name: "Renamed", status: "blocked" });
    expect(db.select().from(project).where(eq(project.workItemId, id)).get()).toMatchObject({ description: "New scope", forecastEndDate: "2027-07-01" });
  });

  it("changes nothing, and logs nothing, when the dates are refused", () => {
    const { ctx, db, newProject, summaries } = setup();
    const id = newProject();
    const before = summaries(id);
    expect(() => saveProject(ctx, id, { ...identity, name: "Renamed", status: "cancelled", description: "", deliverables: "", forecastStartDate: "2027-01-01", forecastEndDate: "2026-01-01", actualStartDate: null, actualEndDate: null })).toThrow();
    expect(db.select().from(workItem).where(eq(workItem.id, id)).get()).toMatchObject({ name: "P", status: "active" });
    expect(summaries(id)).toEqual(before);
  });
});

describe("saving an objective", () => {
  function withObjective() {
    const test = setup();
    const { id } = createObjective(test.ctx, { ...identity, name: "O", status: "active", description: "", rationale: "", targetOutcome: "", criteria: [] });
    return { ...test, id };
  }

  it("changes everything together", () => {
    const { ctx, db, id } = withObjective();
    saveObjective(ctx, id, { ...identity, name: "Renamed", status: "active", targetDate: "2027-01-01", reviewDate: null });
    expect(db.select().from(workItem).where(eq(workItem.id, id)).get()?.name).toBe("Renamed");
    expect(db.select().from(objective).where(eq(objective.workItemId, id)).get()?.targetDate).toBe("2027-01-01");
  });

  it("changes nothing when a date is refused", () => {
    const { ctx, db, id, summaries } = withObjective();
    const before = summaries(id);
    expect(() => saveObjective(ctx, id, { ...identity, name: "Renamed", status: "active", targetDate: "not a date", reviewDate: null })).toThrow();
    expect(db.select().from(workItem).where(eq(workItem.id, id)).get()?.name).toBe("O");
    expect(summaries(id)).toEqual(before);
  });
});

describe("releasing allocations", () => {
  function team() {
    const test = setup();
    const id = test.newProject();
    const person = (name: string) => createPerson(test.ctx, { name, role: "Scientist", capacityMfte: 1000 });
    const allocate = (personId: string, startDate: string, endDate: string | null, mfte = 500) => createAllocation(test.ctx, { personId, workItemId: id, startDate, endDate, mfte });
    return { ...test, id, person, allocate };
  }

  it("counts and records someone with only future time", () => {
    const { ctx, db, id, person, allocate, summaries } = team();
    allocate(person("Ann"), "2026-01-01", null);
    allocate(person("Bea"), "2026-12-01", null);
    expect(releaseAllocations(ctx, id, TODAY)).toBe(2);
    expect(summaries(id).filter((text) => text.includes("Bea")).at(-1)).toMatch(/^Released Bea from "P": .* planned from .* removed$/);
    expect(db.select().from(allocation).where(eq(allocation.workItemId, id)).all().every((row) => row.endDate !== null && row.endDate < TODAY)).toBe(true);
  });

  it("records future time as well as current time, and counts the person once", () => {
    const { ctx, id, person, allocate, summaries } = team();
    const ann = person("Ann");
    allocate(ann, "2026-01-01", "2026-11-30");
    allocate(ann, "2027-01-01", null, 200);
    expect(releaseAllocations(ctx, id, TODAY)).toBe(1);
    const lines = summaries(id).filter((text) => text.includes("Ann"));
    expect(lines.filter((text) => text.startsWith('Released Ann from "P"'))).toHaveLength(1);
    expect(lines.some((text) => text.includes(" set to "))).toBe(true);
  });

  it("does nothing for time that's already over", () => {
    const { ctx, id, person, allocate, summaries } = team();
    allocate(person("Ann"), "2026-01-01", "2026-06-30");
    const before = summaries(id).length;
    expect(releaseAllocations(ctx, id, TODAY)).toBe(0);
    expect(summaries(id)).toHaveLength(before);
  });
});

describe("evidence", () => {
  it("counts as an update on the project it's linked to, directly or through a gate or milestone", () => {
    const { ctx, newProject, summaries } = setup();
    const direct = newProject("Direct");
    const viaGate = newProject("Via gate");
    const viaMilestone = newProject("Via milestone");
    const gateId = createGate(ctx, { workItemId: viaGate, name: "G" });
    const milestoneId = createMilestone(ctx, { workItemId: viaMilestone, name: "M", ownerId: null, baselineDate: "2027-01-01" });
    addEvidence(ctx, { kind: "summary", title: "On project", recordedOn: TODAY, targets: [{ workItemId: direct }] });
    addEvidence(ctx, { kind: "summary", title: "On gate", recordedOn: TODAY, targets: [{ gateId }] });
    addEvidence(ctx, { kind: "summary", title: "On milestone", recordedOn: TODAY, targets: [{ milestoneId }] });
    expect(summaries(direct)).toContain("Added evidence: On project");
    expect(summaries(viaGate)).toContain("Added evidence: On gate");
    expect(summaries(viaMilestone)).toContain("Added evidence: On milestone");
  });

  it("appears once on each work item it supports", () => {
    const { ctx, newProject, summaries } = setup();
    const a = newProject("A");
    const b = newProject("B");
    const gateId = createGate(ctx, { workItemId: a, name: "G" });
    addEvidence(ctx, { kind: "summary", title: "Shared", recordedOn: TODAY, targets: [{ workItemId: a }, { gateId }, { workItemId: b }] });
    expect(summaries(a).filter((text) => text === "Added evidence: Shared")).toHaveLength(1);
    expect(summaries(b).filter((text) => text === "Added evidence: Shared")).toHaveLength(1);
  });
});

describe("committing a project's baseline", () => {
  it("gives a project with no dates a forecast to compare against", () => {
    const { ctx, db } = setup();
    const id = createProject(ctx, { name: "P", ownerId: null, priority: "high", strategicImportance: "high" });
    commitProjectBaseline(ctx, id, { startDate: "2026-01-01", endDate: "2027-01-01" });
    expect(db.select().from(project).where(eq(project.workItemId, id)).get()).toMatchObject({ forecastStartDate: "2026-01-01", forecastEndDate: "2027-01-01" });
  });

  it("leaves a forecast that's already there", () => {
    const { ctx, db } = setup();
    const id = createProject(ctx, { name: "P", ownerId: null, priority: "high", strategicImportance: "high", forecastEndDate: "2027-03-01" });
    commitProjectBaseline(ctx, id, { startDate: "2026-01-01", endDate: "2027-01-01" });
    expect(db.select().from(project).where(eq(project.workItemId, id)).get()?.forecastEndDate).toBe("2027-03-01");
  });
});
