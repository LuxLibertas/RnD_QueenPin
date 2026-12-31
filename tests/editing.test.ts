import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "@/domain/settings";
import { allocation, changeEvent, gate, milestone, milestoneGate, person, personSkill, project, projectObjective, rebaseline, requirement, unavailability, workItem } from "@/server/db/schema";
import { getPortfolioSnapshot } from "@/server/queries/portfolio";
import { getSettings } from "@/server/queries/settings";
import { DomainError } from "@/server/services/context";
import { archiveGate, commitGateBaseline, createGate, moveGateForecast, rebaselineGate, setGateMilestones, unarchiveGate, updateGate } from "@/server/services/gates";
import { archiveMilestone, createMilestone, unarchiveMilestone, updateMilestone } from "@/server/services/milestones";
import { addUnavailability, archivePerson, createPerson, removeUnavailability, unarchivePerson, updatePerson } from "@/server/services/people";
import { createAllocation, createRequirement, createScenario, releaseAllocations, setAllocationFromToday, setRequirementFromToday } from "@/server/services/resources";
import { saveSettings } from "@/server/services/settings";
import {
  archiveWorkItem,
  commitProjectBaseline,
  createObjective,
  createProject,
  linkProjectToObjective,
  rebaselineProject,
  unarchiveWorkItem,
  unlinkProjectFromObjective,
  updateObjectiveDates,
  updateProject,
  updateWorkItem,
} from "@/server/services/work-items";
import { createTestDatabase } from "./helpers";

const TODAY = "2026-11-02";
const baseEdit = { name: "P", ownerId: null, priority: "high", strategicImportance: "high", status: "active", isCritical: false } as const;

function setup() {
  const test = createTestDatabase();
  const projectId = createProject(test.ctx, { name: "P", ownerId: null, priority: "high", strategicImportance: "high", baselineStartDate: "2026-01-01", baselineEndDate: "2026-12-31" });
  const eventsFor = (entityId: string) => test.db.select().from(changeEvent).where(eq(changeEvent.entityId, entityId)).all();
  return { ...test, projectId, eventsFor };
}

describe("updateWorkItem", () => {
  it("logs each real change, with its detail", () => {
    const { ctx, projectId, eventsFor } = setup();
    updateWorkItem(ctx, projectId, { ...baseEdit, priority: "critical", status: "on_hold" });
    const actions = eventsFor(projectId).map((event) => event.action);
    expect(actions).toContain("priority_changed");
    expect(actions).toContain("status_changed");
    expect(actions).not.toContain("renamed");
  });

  it("treats a rename alone as not significant, so it doesn't reset the age", () => {
    const { ctx, projectId, eventsFor } = setup();
    updateWorkItem(ctx, projectId, { ...baseEdit, name: "Renamed" });
    expect(eventsFor(projectId).at(-1)).toMatchObject({ action: "renamed", isSignificant: 0 });
  });

  it("logs nothing when nothing changed", () => {
    const { ctx, projectId, eventsFor } = setup();
    const before = eventsFor(projectId).length;
    updateWorkItem(ctx, projectId, baseEdit);
    expect(eventsFor(projectId)).toHaveLength(before);
  });

  it("rejects a status from the other kind's vocabulary, through the database", () => {
    const { ctx, projectId } = setup();
    expect(() => updateWorkItem(ctx, projectId, { ...baseEdit, status: "achieved" })).toThrow(/CHECK/);
  });

  it("fails loudly on an unknown item", () => {
    const { ctx } = setup();
    expect(() => updateWorkItem(ctx, "missing", baseEdit)).toThrow(DomainError);
  });
});

describe("project dates", () => {
  const edit = { description: "", deliverables: "", forecastStartDate: "2026-01-01", forecastEndDate: "2027-03-01", actualStartDate: null, actualEndDate: null };

  it("moves the forecast and leaves the baseline alone", () => {
    const { ctx, db, projectId } = setup();
    updateProject(ctx, projectId, edit);
    expect(db.select().from(project).where(eq(project.workItemId, projectId)).get()).toMatchObject({ baselineEndDate: "2026-12-31", forecastEndDate: "2027-03-01" });
  });

  it("re-baselines either end with a logged reason", () => {
    const { ctx, db, projectId } = setup();
    rebaselineProject(ctx, projectId, "end", "2027-06-30", "Scope added");
    rebaselineProject(ctx, projectId, "start", "2026-02-01", "Late start agreed");
    expect(db.select().from(project).where(eq(project.workItemId, projectId)).get()).toMatchObject({ baselineStartDate: "2026-02-01", baselineEndDate: "2027-06-30" });
    expect(db.select().from(rebaseline).where(eq(rebaseline.projectId, projectId)).all().map((row) => row.field)).toEqual(["end", "start"]);
  });

  it("refuses a re-baseline with no reason, no baseline or no change", () => {
    const { ctx, projectId } = setup();
    const uncommitted = createProject(ctx, { name: "Q", ownerId: null, priority: "low", strategicImportance: "low" });
    expect(() => rebaselineProject(ctx, projectId, "end", "2027-01-01", " ")).toThrow(DomainError);
    expect(() => rebaselineProject(ctx, projectId, "end", "2026-12-31", "Why")).toThrow(DomainError);
    expect(() => rebaselineProject(ctx, uncommitted, "end", "2027-01-01", "Why")).toThrow(DomainError);
  });

  it("commits a baseline that isn't set, but can't overwrite one that is", () => {
    const { ctx, db, projectId } = setup();
    const uncommitted = createProject(ctx, { name: "Q", ownerId: null, priority: "low", strategicImportance: "low" });
    commitProjectBaseline(ctx, uncommitted, { startDate: "2026-01-01", endDate: "2026-06-30" });
    expect(db.select().from(project).where(eq(project.workItemId, uncommitted)).get()?.baselineEndDate).toBe("2026-06-30");
    expect(() => commitProjectBaseline(ctx, projectId, { startDate: "2020-01-01", endDate: "2020-06-30" })).toThrow(/already set.*Re-baseline/);
    expect(db.select().from(project).where(eq(project.workItemId, projectId)).get()?.baselineEndDate).toBe("2026-12-31");
  });

  it("commits the one date still missing, and refuses to drop a change to the other", () => {
    const { ctx, db } = setup();
    const id = createProject(ctx, { name: "Q", ownerId: null, priority: "low", strategicImportance: "low", baselineEndDate: "2026-12-31" });
    const dates = () => db.select({ start: project.baselineStartDate, end: project.baselineEndDate }).from(project).where(eq(project.workItemId, id)).get();
    expect(() => commitProjectBaseline(ctx, id, { startDate: "2026-02-01", endDate: "2027-03-31" })).toThrow(/target completion is already set/);
    expect(dates()).toEqual({ start: null, end: "2026-12-31" });
    commitProjectBaseline(ctx, id, { startDate: "2026-02-01", endDate: null });
    expect(dates()).toEqual({ start: "2026-02-01", end: "2026-12-31" });
  });

  it("refuses a commit that sets nothing, and logs nothing for it", () => {
    const { ctx, projectId, eventsFor } = setup();
    const before = eventsFor(projectId).length;
    expect(() => commitProjectBaseline(ctx, projectId, { startDate: null, endDate: null })).toThrow(/no new date/i);
    expect(() => commitProjectBaseline(ctx, projectId, { startDate: "2026-01-01", endDate: "2026-12-31" })).toThrow(/no new date/i);
    expect(eventsFor(projectId)).toHaveLength(before);
  });
});

describe("objectives", () => {
  const objective = { name: "O", ownerId: null, priority: "high" as const, strategicImportance: "high" as const, description: "", rationale: "", targetOutcome: "", criteria: [] };

  it("logs a date change once, and nothing when dates are unchanged", () => {
    const { ctx, eventsFor } = setup();
    const { id } = createObjective(ctx, objective);
    updateObjectiveDates(ctx, id, { targetDate: "2027-01-01", reviewDate: null });
    updateObjectiveDates(ctx, id, { targetDate: "2027-01-01", reviewDate: null });
    expect(eventsFor(id).filter((event) => event.action === "dates_changed")).toHaveLength(1);
  });

  it("links and unlinks a project, logging on both sides", () => {
    const { ctx, db, projectId, eventsFor } = setup();
    const { id } = createObjective(ctx, objective);
    linkProjectToObjective(ctx, projectId, id);
    linkProjectToObjective(ctx, projectId, id);
    expect(db.select().from(projectObjective).all()).toHaveLength(1);
    expect(eventsFor(id).some((event) => event.action === "linked")).toBe(true);
    unlinkProjectFromObjective(ctx, projectId, id);
    expect(db.select().from(projectObjective).all()).toHaveLength(0);
    expect(eventsFor(projectId).some((event) => event.action === "unlinked")).toBe(true);
  });
});

describe("archive and unarchive", () => {
  it("hides a work item and everything under it, and brings it back", () => {
    const { ctx, db, projectId } = setup();
    const gateId = createGate(ctx, { workItemId: projectId, name: "G", forecastDate: "2026-12-01" });
    archiveWorkItem(ctx, projectId, "Stopped");
    expect(getPortfolioSnapshot(db).gates).toEqual([]);
    expect(db.select().from(gate).where(eq(gate.id, gateId)).get()).toBeDefined();
    unarchiveWorkItem(ctx, projectId);
    expect(getPortfolioSnapshot(db).gates.map((row) => row.id)).toEqual([gateId]);
  });

  it("does the same for a milestone, a gate and a person", () => {
    const { ctx, db, projectId } = setup();
    const milestoneId = createMilestone(ctx, { workItemId: projectId, name: "M" });
    const gateId = createGate(ctx, { workItemId: projectId, name: "G" });
    const personId = createPerson(ctx, { name: "A", role: "R", capacityMfte: 1000 });

    archiveMilestone(ctx, milestoneId, "Dropped");
    archiveGate(ctx, gateId, "Dropped");
    archivePerson(ctx, personId, "Left");
    let snapshot = getPortfolioSnapshot(db);
    expect([snapshot.milestones.length, snapshot.gates.length, snapshot.people.length]).toEqual([0, 0, 0]);

    unarchiveMilestone(ctx, milestoneId);
    unarchiveGate(ctx, gateId);
    unarchivePerson(ctx, personId);
    snapshot = getPortfolioSnapshot(db);
    expect([snapshot.milestones.length, snapshot.gates.length, snapshot.people.length]).toEqual([1, 1, 1]);
  });
});

describe("milestones and gates", () => {
  it("edits a milestone without touching its dates", () => {
    const { ctx, db, projectId } = setup();
    const id = createMilestone(ctx, { workItemId: projectId, name: "M", baselineDate: "2026-12-01" });
    updateMilestone(ctx, id, { name: "New", description: "D", ownerId: null, isCritical: true });
    expect(db.select().from(milestone).where(eq(milestone.id, id)).get()).toMatchObject({ name: "New", isCritical: 1, baselineDate: "2026-12-01" });
  });

  it("moves a gate's forecast and leaves its baseline", () => {
    const { ctx, db, projectId } = setup();
    const id = createGate(ctx, { workItemId: projectId, name: "G", baselineDate: "2026-12-01" });
    moveGateForecast(ctx, id, "2027-01-15", "Evidence is late");
    expect(db.select().from(gate).where(eq(gate.id, id)).get()).toMatchObject({ baselineDate: "2026-12-01", forecastDate: "2027-01-15" });
  });

  it("commits and re-baselines a gate under the same rules as a milestone", () => {
    const { ctx, db, projectId } = setup();
    const id = createGate(ctx, { workItemId: projectId, name: "G" });
    expect(() => rebaselineGate(ctx, id, "2027-01-01", "Why")).toThrow(DomainError);
    commitGateBaseline(ctx, id, "2026-12-01");
    expect(() => commitGateBaseline(ctx, id, "2026-12-15")).toThrow(DomainError);
    expect(() => rebaselineGate(ctx, id, "2027-01-01", " ")).toThrow(DomainError);
    rebaselineGate(ctx, id, "2027-01-01", "Scope");
    expect(db.select().from(gate).where(eq(gate.id, id)).get()?.baselineDate).toBe("2027-01-01");
    expect(db.select().from(rebaseline).where(eq(rebaseline.gateId, id)).all()).toHaveLength(1);
  });

  it("edits a gate's questions, and replaces its linked milestones", () => {
    const { ctx, db, projectId } = setup();
    const id = createGate(ctx, { workItemId: projectId, name: "G" });
    const first = createMilestone(ctx, { workItemId: projectId, name: "A" });
    const second = createMilestone(ctx, { workItemId: projectId, name: "B" });
    updateGate(ctx, id, { name: "G", decisionOwnerId: null, scientificQuestion: "Q", originalHypothesis: "H", evidenceRequired: "E", keyUncertainties: "U", ownerRecommendation: "R" });
    expect(db.select().from(gate).where(eq(gate.id, id)).get()?.scientificQuestion).toBe("Q");
    setGateMilestones(ctx, id, [first]);
    setGateMilestones(ctx, id, [second]);
    expect(db.select().from(milestoneGate).all().map((row) => row.milestoneId)).toEqual([second]);
  });
});

describe("people", () => {
  it("replaces skills and logs a capacity change", () => {
    const { ctx, db, eventsFor } = setup();
    const id = createPerson(ctx, { name: "A", role: "R", capacityMfte: 1000, skills: ["Old"] });
    updatePerson(ctx, id, { name: "A", role: "R", capacityMfte: 800, notes: "", skills: ["New", "New", "Other"] });
    expect(db.select().from(person).where(eq(person.id, id)).get()?.capacityMfte).toBe(800);
    expect(db.select().from(personSkill).where(eq(personSkill.personId, id)).all()).toHaveLength(2);
    expect(eventsFor(id).at(-1)?.summary).toContain("capacity changed from 1 FTE to 0.8 FTE");
  });

  it("removes leave entered by mistake, and logs it", () => {
    const { ctx, db } = setup();
    const id = createPerson(ctx, { name: "A", role: "R", capacityMfte: 1000 });
    const leave = addUnavailability(ctx, { personId: id, kind: "leave", startDate: "2026-12-01", endDate: "2026-12-05" });
    removeUnavailability(ctx, leave);
    expect(db.select().from(unavailability).all()).toEqual([]);
  });
});

describe("setAllocationFromToday", () => {
  function withPerson() {
    const test = setup();
    const personId = createPerson(test.ctx, { name: "A", role: "R", capacityMfte: 1000 });
    const rows = () => test.db.select().from(allocation).where(eq(allocation.personId, personId)).all();
    return { ...test, personId, rows };
  }

  it("keeps the old value as history and starts the new one today", () => {
    const { ctx, projectId, personId, rows } = withPerson();
    createAllocation(ctx, { personId, workItemId: projectId, startDate: "2026-01-01", endDate: null, mfte: 500 });
    setAllocationFromToday(ctx, { personId, workItemId: projectId, mfte: 300, today: TODAY });
    expect(rows().map(({ startDate, endDate, mfte }) => ({ startDate, endDate, mfte }))).toEqual([
      { startDate: "2026-01-01", endDate: "2026-11-01", mfte: 500 },
      { startDate: TODAY, endDate: null, mfte: 300 },
    ]);
  });

  it("logs against the work item, but not when nothing changed", () => {
    const { ctx, db, projectId, personId } = withPerson();
    const count = () => db.select().from(changeEvent).where(eq(changeEvent.action, "changed")).all().length;
    setAllocationFromToday(ctx, { personId, workItemId: projectId, mfte: 300, today: TODAY });
    expect(count()).toBe(1);
    setAllocationFromToday(ctx, { personId, workItemId: projectId, mfte: 300, today: TODAY });
    expect(count()).toBe(1);
  });

  it("leaves what-if rows out of it", () => {
    const { ctx, projectId, personId, rows } = withPerson();
    const scenarioId = createScenario(ctx, { name: "S" });
    createAllocation(ctx, { personId, workItemId: projectId, scenarioId, startDate: "2026-01-01", endDate: null, mfte: 900 });
    setAllocationFromToday(ctx, { personId, workItemId: projectId, mfte: 300, today: TODAY });
    expect(rows().find((row) => row.scenarioId !== null)).toMatchObject({ endDate: null, mfte: 900 });
    expect(rows().find((row) => row.scenarioId === null)).toMatchObject({ mfte: 300 });
  });

  it("removes a same-day entry set back to zero", () => {
    const { ctx, projectId, personId, rows } = withPerson();
    setAllocationFromToday(ctx, { personId, workItemId: projectId, mfte: 300, today: TODAY });
    setAllocationFromToday(ctx, { personId, workItemId: projectId, mfte: 0, today: TODAY });
    expect(rows()).toEqual([]);
  });
});

describe("setRequirementFromToday", () => {
  it("keeps history and leaves skill requirements alone", () => {
    const { ctx, db, projectId } = setup();
    setRequirementFromToday(ctx, { workItemId: projectId, mfte: 1000, today: "2026-10-01" });
    createRequirement(ctx, { workItemId: projectId, skill: "LC-MS", startDate: "2026-10-01", endDate: null, mfte: 200 });
    setRequirementFromToday(ctx, { workItemId: projectId, mfte: 1500, today: TODAY });
    const rows = db.select().from(requirement).where(eq(requirement.workItemId, projectId)).all();
    expect(rows.find((row) => row.mfte === 1000)).toMatchObject({ startDate: "2026-10-01", endDate: "2026-11-01" });
    expect(rows.find((row) => row.mfte === 1500)).toMatchObject({ startDate: TODAY, endDate: null });
    expect(rows.find((row) => row.mfte === 200)).toMatchObject({ endDate: null });
  });
});

describe("releaseAllocations", () => {
  it("ends current time, removes future time, keeps past time and leaves other items alone", () => {
    const { ctx, db, projectId } = setup();
    const other = createProject(ctx, { name: "Q", ownerId: null, priority: "low", strategicImportance: "low" });
    const a = createPerson(ctx, { name: "A", role: "R", capacityMfte: 1000 });
    const b = createPerson(ctx, { name: "B", role: "R", capacityMfte: 1000 });
    const c = createPerson(ctx, { name: "C", role: "R", capacityMfte: 1000 });
    createAllocation(ctx, { personId: a, workItemId: projectId, startDate: "2026-01-01", endDate: null, mfte: 500 });
    createAllocation(ctx, { personId: b, workItemId: projectId, startDate: "2026-01-01", endDate: "2026-06-30", mfte: 500 });
    createAllocation(ctx, { personId: c, workItemId: projectId, startDate: "2027-01-01", endDate: null, mfte: 500 });
    createAllocation(ctx, { personId: a, workItemId: other, startDate: "2026-01-01", endDate: null, mfte: 200 });

    // A's current time and C's future time both came off. B's was already over.
    expect(releaseAllocations(ctx, projectId, TODAY)).toBe(2);

    const rows = db.select().from(allocation).all();
    expect(rows.find((row) => row.personId === a && row.workItemId === projectId)?.endDate).toBe("2026-11-01");
    expect(rows.find((row) => row.personId === b)?.endDate).toBe("2026-06-30");
    expect(rows.some((row) => row.personId === c)).toBe(false);
    expect(rows.find((row) => row.workItemId === other)?.endDate).toBeNull();
  });

  it("releases no one when there's nothing to release", () => {
    const { ctx, projectId } = setup();
    expect(releaseAllocations(ctx, projectId, TODAY)).toBe(0);
  });
});

describe("saveSettings", () => {
  it("creates the row, then updates it", () => {
    const { ctx, db } = setup();
    saveSettings(ctx, { ...DEFAULT_SETTINGS, staleAfterDays: 45 });
    saveSettings(ctx, { ...DEFAULT_SETTINGS, staleAfterDays: 60, backupDir: "D:\\backups" });
    expect(getSettings(db)).toMatchObject({ staleAfterDays: 60, backupDir: "D:\\backups" });
  });

  it("has its values enforced by the database", () => {
    const { ctx } = setup();
    expect(() => saveSettings(ctx, { ...DEFAULT_SETTINGS, standardHoursPerWeek: 0 })).toThrow(/CHECK/);
  });
});

describe("history wording on edit paths", () => {
  it("reads as prose, because these entries are permanent", () => {
    const { ctx, db, projectId } = setup();
    const personId = createPerson(ctx, { name: "A", role: "R", capacityMfte: 1000 });
    const gateId = createGate(ctx, { workItemId: projectId, name: "G" });

    setAllocationFromToday(ctx, { personId, workItemId: projectId, mfte: 300, today: TODAY });
    setRequirementFromToday(ctx, { workItemId: projectId, mfte: 1500, today: TODAY });
    updateWorkItem(ctx, projectId, { ...baseEdit, priority: "critical", strategicImportance: "low", status: "on_hold" });
    updateProject(ctx, projectId, { description: "", deliverables: "", forecastStartDate: "2026-01-01", forecastEndDate: "2027-03-01", actualStartDate: null, actualEndDate: "2027-03-02" });
    rebaselineProject(ctx, projectId, "end", "2027-06-30", "Scope");
    commitGateBaseline(ctx, gateId, "2026-12-01");
    moveGateForecast(ctx, gateId, "2027-01-15", "Late");
    rebaselineGate(ctx, gateId, "2027-02-01", "Scope");
    updatePerson(ctx, personId, { name: "A", role: "R", capacityMfte: 800, notes: "", skills: [] });
    addUnavailability(ctx, { personId, kind: "working_pattern", startDate: "2026-12-01", endDate: null });
    const objectiveId = createObjective(ctx, { name: "O", ownerId: null, priority: "high", strategicImportance: "high", description: "", rationale: "", targetOutcome: "", criteria: [] }).id;
    updateObjectiveDates(ctx, objectiveId, { targetDate: "2027-01-01", reviewDate: null });

    const summaries = db.select({ summary: changeEvent.summary }).from(changeEvent).all().map((row) => row.summary);
    expect(summaries.filter((summary) => /mFTE|on_hold|working_pattern|\d{4}-\d{2}-\d{2}/.test(summary))).toEqual([]);
    expect(summaries).toContain("Requirement set to 1.5 FTE from 2 Nov 2026");
    expect(summaries).toContain("Status changed from Active to On hold");
    expect(summaries.some((summary) => summary.includes("set to 0.3 FTE from 2 Nov 2026"))).toBe(true);
  });
});

describe("workItem table", () => {
  it("keeps the archive flag on the row, never removing it", () => {
    const { ctx, db, projectId } = setup();
    archiveWorkItem(ctx, projectId, "Stopped");
    expect(db.select().from(workItem).where(eq(workItem.id, projectId)).get()?.archivedAt).not.toBeNull();
  });
});
