import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { buildAttention } from "@/domain/attention";
import { DEFAULT_SETTINGS } from "@/domain/settings";
import { changeEvent, dependency } from "@/server/db/schema";
import { getPortfolioSnapshot } from "@/server/queries/portfolio";
import { seedDatabase } from "@/server/seed/seed";
import { DomainError } from "@/server/services/context";
import { archiveMilestone, completeMilestone, createMilestone, setMilestoneStatus } from "@/server/services/milestones";
import { createDependency, removeDependency } from "@/server/services/register";
import { archiveWorkItem, createProject, setWorkItemStatus } from "@/server/services/work-items";
import { createTestDatabase } from "./helpers";

const ANCHOR = "2026-11-02";

function setup() {
  const test = createTestDatabase();
  const project = (name: string) => createProject(test.ctx, { name, ownerId: null, priority: "high", strategicImportance: "high", baselineStartDate: "2026-01-01", baselineEndDate: "2027-01-01" });
  const workItemId = project("P");
  const milestone = (name: string, baselineDate = "2026-12-01") => createMilestone(test.ctx, { workItemId, name, ownerId: null, baselineDate });
  const events = (id: string) => test.db.select().from(changeEvent).where(eq(changeEvent.entityId, id)).all();
  return { ...test, workItemId, project, milestone, events };
}

describe("createDependency", () => {
  it("records what waits on what, in words, against the work that waits", () => {
    const { ctx, workItemId, milestone, events } = setup();
    const id = createDependency(ctx, { type: "requires_completion", blocker: { milestoneId: milestone("A") }, blocked: { milestoneId: milestone("B") }, note: "Needs the data" });
    expect(events(id)[0]).toMatchObject({ summary: '"B" now waits for "A" to finish: Needs the data', workItemId });
  });

  it("says start when it waits for a start", () => {
    const { ctx, project, events } = setup();
    const id = createDependency(ctx, { type: "requires_start", blocker: { workItemId: project("Q") }, blocked: { workItemId: project("R") } });
    expect(events(id)[0]?.summary).toBe('"R" now waits for "Q" to start');
  });

  it("refuses a direct loop, and says what's in it", () => {
    const { ctx, milestone } = setup();
    const a = milestone("A");
    const b = milestone("B");
    createDependency(ctx, { type: "requires_completion", blocker: { milestoneId: a }, blocked: { milestoneId: b } });
    expect(() => createDependency(ctx, { type: "requires_completion", blocker: { milestoneId: b }, blocked: { milestoneId: a } })).toThrow(/would make a loop: "B" already waits on "A"/);
  });

  it("refuses something waiting on itself, in those words", () => {
    const { ctx, milestone } = setup();
    const a = milestone("A");
    expect(() => createDependency(ctx, { type: "requires_completion", blocker: { milestoneId: a }, blocked: { milestoneId: a } })).toThrow(/"A" can't wait on itself/);
  });

  it("refuses a loop through something else", () => {
    const { ctx, milestone } = setup();
    const [a, b, c] = [milestone("A"), milestone("B"), milestone("C")];
    createDependency(ctx, { type: "requires_completion", blocker: { milestoneId: a }, blocked: { milestoneId: b } });
    createDependency(ctx, { type: "requires_completion", blocker: { milestoneId: b }, blocked: { milestoneId: c } });
    expect(() => createDependency(ctx, { type: "requires_completion", blocker: { milestoneId: c }, blocked: { milestoneId: a } })).toThrow(DomainError);
  });

  it("refuses something waiting on itself", () => {
    const { ctx, milestone } = setup();
    const a = milestone("A");
    expect(() => createDependency(ctx, { type: "requires_completion", blocker: { milestoneId: a }, blocked: { milestoneId: a } })).toThrow(DomainError);
  });

  it("refuses the same link twice", () => {
    const { ctx, milestone } = setup();
    const a = milestone("A");
    const b = milestone("B");
    createDependency(ctx, { type: "requires_completion", blocker: { milestoneId: a }, blocked: { milestoneId: b } });
    expect(() => createDependency(ctx, { type: "requires_start", blocker: { milestoneId: a }, blocked: { milestoneId: b } })).toThrow(/already waits on/);
  });

  it("allows a link back once the old one has been removed", () => {
    const { ctx, milestone } = setup();
    const a = milestone("A");
    const b = milestone("B");
    removeDependency(ctx, createDependency(ctx, { type: "requires_completion", blocker: { milestoneId: a }, blocked: { milestoneId: b } }));
    expect(() => createDependency(ctx, { type: "requires_completion", blocker: { milestoneId: b }, blocked: { milestoneId: a } })).not.toThrow();
  });

  it("names a missing item rather than failing obscurely", () => {
    const { ctx, milestone } = setup();
    expect(() => createDependency(ctx, { type: "requires_completion", blocker: { milestoneId: "missing" }, blocked: { milestoneId: milestone("A") } })).toThrow(DomainError);
  });
});

describe("removeDependency", () => {
  it("archives it, keeps the row, and says so", () => {
    const { ctx, db, milestone, events } = setup();
    const id = createDependency(ctx, { type: "requires_completion", blocker: { milestoneId: milestone("A") }, blocked: { milestoneId: milestone("B") } });
    removeDependency(ctx, id);
    expect(db.select().from(dependency).where(eq(dependency.id, id)).get()?.archivedAt).not.toBeNull();
    expect(events(id).at(-1)?.summary).toBe('"B" no longer waits for "A"');
    expect(getPortfolioSnapshot(db).dependencies).toEqual([]);
  });

  it("is a no-op the second time", () => {
    const { ctx, milestone, events } = setup();
    const id = createDependency(ctx, { type: "requires_completion", blocker: { milestoneId: milestone("A") }, blocked: { milestoneId: milestone("B") } });
    removeDependency(ctx, id);
    const before = events(id).length;
    removeDependency(ctx, id);
    expect(events(id)).toHaveLength(before);
  });
});

describe("stopped blockers on the dashboard", () => {
  function seeded() {
    const test = createTestDatabase();
    const summary = seedDatabase(test.db, ANCHOR);
    const schedule = () => buildAttention(getPortfolioSnapshot(test.db), ANCHOR, DEFAULT_SETTINGS).schedule;
    return { ...test, summary, schedule };
  }

  it("warns about a blocker whose project was cancelled, and asks you to act", () => {
    const { ctx, summary, schedule } = seeded();
    setWorkItemStatus(ctx, summary.projects.lnp as string, "cancelled", "Stopped");
    const row = schedule().find((item) => item.title === "Draft kit protocol");
    expect(row?.severity).toBe("act");
    expect(row?.reasons).toContain('Waiting on "12-week stability read-out", but "LNP formulation optimisation" was cancelled');
    expect(row?.reasons.join(" ")).not.toContain("Could slip");
  });

  it("keeps warning when that project is then archived, naming what was archived", () => {
    const { ctx, summary, schedule } = seeded();
    archiveWorkItem(ctx, summary.projects.lnp as string, "Stopped");
    expect(schedule().find((item) => item.title === "Draft kit protocol")?.reasons).toContain('Waiting on "12-week stability read-out", which was archived');
  });

  it("warns when the blocker itself is archived", () => {
    const { ctx, db, schedule } = seeded();
    const stability = getPortfolioSnapshot(db).milestones.find((row) => row.name === "12-week stability read-out");
    archiveMilestone(ctx, stability?.id as string, "Duplicate");
    expect(schedule().find((item) => item.title === "Draft kit protocol")?.reasons).toContain('Waiting on "12-week stability read-out", which was archived');
  });

  it("asks you to act on a stopped blocker alone, even for an ordinary milestone that's on time", () => {
    const { ctx, summary, schedule } = seeded();
    const ordinary = createMilestone(ctx, { workItemId: summary.projects.capping as string, name: "Ordinary step", ownerId: null, baselineDate: "2027-06-01" });
    createDependency(ctx, { type: "requires_completion", blocker: { workItemId: summary.projects.kit as string }, blocked: { milestoneId: ordinary } });
    setWorkItemStatus(ctx, summary.projects.kit as string, "cancelled", "Stopped");
    expect(schedule().find((item) => item.title === "Ordinary step")).toMatchObject({ severity: "act", reasons: ['Waiting on "GC-rich assembly kit", which was cancelled'] });
  });

  it("flags a project waiting on a cancelled one", () => {
    const { ctx, db, summary, schedule } = seeded();
    const blocked = summary.projects.capping as string;
    createDependency(ctx, { type: "requires_completion", blocker: { workItemId: summary.projects.kit as string }, blocked: { workItemId: blocked } });
    setWorkItemStatus(ctx, summary.projects.kit as string, "cancelled", "Stopped");
    expect(getPortfolioSnapshot(db).dependencies.length).toBeGreaterThan(0);
    expect(schedule().find((item) => item.title === "Enzymatic capping route")).toMatchObject({ severity: "act", reasons: ['Waiting on "GC-rich assembly kit", which was cancelled'] });
  });

  it("stops warning once the dependency is removed", () => {
    const { ctx, db, summary, schedule } = seeded();
    setWorkItemStatus(ctx, summary.projects.lnp as string, "cancelled", "Stopped");
    const stability = getPortfolioSnapshot(db).milestones.find((row) => row.name === "12-week stability read-out");
    const link = getPortfolioSnapshot(db).dependencies.find((row) => row.blocker.id === stability?.id);
    removeDependency(ctx, link?.id as string);
    expect(schedule().find((item) => item.title === "Draft kit protocol")?.reasons.join(" ")).not.toContain("Waiting on");
  });
});

describe("an archived blocker that had already done its part", () => {
  function archived() {
    const test = setup();
    const schedule = () => buildAttention(getPortfolioSnapshot(test.db), ANCHOR, DEFAULT_SETTINGS).schedule;
    const waiting = test.milestone("Waiting", "2027-03-01");
    const blocked = { milestoneId: waiting };
    return { ...test, schedule, blocked };
  }
  const mentionsArchive = (rows: ReturnType<ReturnType<typeof archived>["schedule"]>) => rows.flatMap((row) => row.reasons).filter((reason) => reason.includes("archived"));

  it("raises no alarm when a finished milestone is tidied away", () => {
    const { ctx, milestone, blocked, schedule } = archived();
    const done = milestone("Done");
    createDependency(ctx, { type: "requires_completion", blocker: { milestoneId: done }, blocked });
    completeMilestone(ctx, done, "2026-10-01");
    archiveMilestone(ctx, done, "Tidy");
    expect(mentionsArchive(schedule())).toEqual([]);
  });

  it("raises no alarm when a completed project is tidied away", () => {
    const { ctx, project, blocked, schedule } = archived();
    const done = project("Done");
    createDependency(ctx, { type: "requires_completion", blocker: { workItemId: done }, blocked });
    setWorkItemStatus(ctx, done, "completed", "Finished");
    archiveWorkItem(ctx, done, "Tidy");
    expect(mentionsArchive(schedule())).toEqual([]);
  });

  it("raises no alarm when a milestone leaves with its completed project", () => {
    const { ctx, project, blocked, schedule } = archived();
    const done = project("Done");
    const open = createMilestone(ctx, { workItemId: done, name: "Never ticked off", ownerId: null, baselineDate: "2026-10-01" });
    createDependency(ctx, { type: "requires_completion", blocker: { milestoneId: open }, blocked });
    setWorkItemStatus(ctx, done, "completed", "Finished");
    archiveWorkItem(ctx, done, "Tidy");
    expect(mentionsArchive(schedule())).toEqual([]);
  });

  it("raises no alarm when something only had to start, and did", () => {
    const { ctx, milestone, blocked, schedule } = archived();
    const started = milestone("Started");
    createDependency(ctx, { type: "requires_start", blocker: { milestoneId: started }, blocked });
    setMilestoneStatus(ctx, started, "in_progress", "Begun");
    archiveMilestone(ctx, started, "Tidy");
    expect(mentionsArchive(schedule())).toEqual([]);
  });

  it("still warns when it started but had to finish", () => {
    const { ctx, milestone, blocked, schedule } = archived();
    const started = milestone("Started");
    createDependency(ctx, { type: "requires_completion", blocker: { milestoneId: started }, blocked });
    setMilestoneStatus(ctx, started, "in_progress", "Begun");
    archiveMilestone(ctx, started, "Tidy");
    expect(mentionsArchive(schedule())).toEqual(['Waiting on "Started", which was archived']);
  });

  it("still warns when a cancelled project is archived, whatever it reported", () => {
    const { ctx, project, blocked, schedule } = archived();
    const stopped = project("Stopped");
    createDependency(ctx, { type: "requires_completion", blocker: { workItemId: stopped }, blocked });
    setWorkItemStatus(ctx, stopped, "cancelled", "Stopped");
    archiveWorkItem(ctx, stopped, "Tidy");
    expect(mentionsArchive(schedule())).toEqual(['Waiting on "Stopped", which was archived']);
  });
});
