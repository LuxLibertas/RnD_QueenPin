// Every flag on the seed, end to end through the real query. Each one carries the reason it fired.
import { describe, expect, it } from "vitest";
import { buildAttention, type AttentionItem } from "@/domain/attention";
import { decisionsNeeded } from "@/domain/decisions-needed";
import { computeKpis } from "@/domain/kpis";
import { DEFAULT_SETTINGS } from "@/domain/settings";
import { getPortfolioSnapshot } from "@/server/queries/portfolio";
import { seedDatabase } from "@/server/seed/seed";
import { archiveWorkItem, setWorkItemStatus } from "@/server/services/work-items";
import { completeMilestone } from "@/server/services/milestones";
import { createTestDatabase } from "./helpers";

const ANCHOR = "2026-11-02";

function seeded() {
  const test = createTestDatabase();
  const summary = seedDatabase(test.db, ANCHOR);
  return { ...test, summary, attention: () => buildAttention(getPortfolioSnapshot(test.db), ANCHOR, DEFAULT_SETTINGS) };
}

function find(items: readonly AttentionItem[], title: string): AttentionItem {
  const item = items.find((row) => row.title === title);
  if (!item) throw new Error(`No flag for "${title}". Flagged: ${items.map((row) => row.title).join(", ")}`);
  return item;
}

describe("schedule", () => {
  it("flags exactly what the seed should", () => {
    expect(seeded().attention().schedule.map((row) => row.title).sort()).toEqual(["Cost model complete", "Draft kit protocol", "GC-rich assembly kit"]);
  });

  it("puts all of a thing's problems on one row, and says why", () => {
    const row = find(seeded().attention().schedule, "Draft kit protocol");
    expect(row.severity).toBe("act");
    expect(row.context).toBe("GC-rich assembly kit");
    expect(row.reasons).toEqual([
      "Overdue by 30 days",
      "Marked as blocked",
      `Waiting on "12-week stability read-out", which is 21 days late`,
      `Could slip by 44 days to 16 Nov 2026, because of "12-week stability read-out"`,
    ]);
  });

  it("explains an overdue milestone that isn't critical, and treats it as one to watch", () => {
    expect(find(seeded().attention().schedule, "Cost model complete")).toMatchObject({ severity: "watch", reasons: ["Overdue by 35 days"] });
  });

  it("flags a blocked project", () => {
    expect(find(seeded().attention().schedule, "GC-rich assembly kit")).toMatchObject({ severity: "act", reasons: ["Marked as blocked"] });
  });

  it("clears when the cause is dealt with", () => {
    const { ctx, db, attention } = seeded();
    const snapshot = getPortfolioSnapshot(db);
    const costModel = snapshot.milestones.find((row) => row.name === "Cost model complete");
    completeMilestone(ctx, costModel?.id as string, ANCHOR);
    expect(attention().schedule.map((row) => row.title)).not.toContain("Cost model complete");
  });

  it("no longer waits on a blocker once it's finished", () => {
    const { ctx, db, attention } = seeded();
    const stability = getPortfolioSnapshot(db).milestones.find((row) => row.name === "12-week stability read-out");
    completeMilestone(ctx, stability?.id as string, ANCHOR);
    expect(find(attention().schedule, "Draft kit protocol").reasons.join(" ")).not.toContain("Waiting on");
  });
});

describe("resources and people", () => {
  it("flags exactly what the seed should", () => {
    expect(seeded().attention().resources.map((row) => row.title).sort()).toEqual([
      "Anika Rao",
      "Chiara Conti",
      "Cloning",
      "Daniel Osei",
      "GC-rich assembly kit",
      "In vitro transcription",
      "LC-MS",
      "LNP formulation",
      "LNP formulation optimisation",
      "Predict mRNA stability from sequence",
    ]);
  });

  it("flags work whose forecast has run over its budget, with the figures", () => {
    const row = find(seeded().attention().resources, "LNP formulation optimisation");
    // Critical work, so it's one to act on.
    expect(row.severity).toBe("act");
    expect(row.reasons).toHaveLength(1);
    expect(row.reasons[0]).toMatch(/^Over budget: forecast £[\d,]+ against £[\d,]+, £[\d,]+ \([\d.]+%\) over, above the tolerance of 5%/);
  });

  it("merges over capacity and too many priorities for one person", () => {
    const row = find(seeded().attention().resources, "Chiara Conti");
    expect(row.severity).toBe("act");
    expect(row.reasons).toEqual(["Over capacity at 130% over the next 28 days: 130% FTE allocated of 100% FTE available", "Spread across 4 work items at once, above the limit of 3"]);
  });

  it("says when leave is what's pushing someone over", () => {
    expect(find(seeded().attention().resources, "Daniel Osei").reasons[0]).toContain("which leave or other unavailability reduces");
  });

  it("names the holder of a single-person skill, and all the work needing it", () => {
    const row = find(seeded().attention().resources, "LC-MS");
    expect(row.severity).toBe("act");
    expect(row.reasons).toEqual(["Only Chiara Conti holds this skill, and LNP formulation optimisation and mRNA lead molecule need it"]);
  });

  it("flags under-resourced work with the figures", () => {
    expect(find(seeded().attention().resources, "GC-rich assembly kit").reasons).toEqual(["Under-resourced: 50% FTE allocated of 150% FTE required"]);
  });

  it("names the one person on critical work", () => {
    expect(find(seeded().attention().resources, "Predict mRNA stability from sequence").reasons).toEqual(["Critical work with only Elena Petrova on it"]);
  });

  it("doesn't flag the clinical objective for having one person, because its projects have a team", () => {
    const titles = seeded().attention().resources.map((row) => row.title);
    expect(titles).not.toContain("Deliver a clinical-grade mRNA candidate");
  });

  it("follows the thresholds in Settings", () => {
    const { db } = seeded();
    const relaxed = buildAttention(getPortfolioSnapshot(db), ANCHOR, { ...DEFAULT_SETTINGS, maxSimultaneousPriorities: 4, overAllocationTolerancePercent: 200 });
    expect(relaxed.resources.map((row) => row.title)).not.toContain("Chiara Conti");
  });

  it("uses the display unit from Settings", () => {
    const { db } = seeded();
    const inHours = buildAttention(getPortfolioSnapshot(db), ANCHOR, { ...DEFAULT_SETTINGS, capacityDisplay: "hours_per_week" });
    expect(find(inHours.resources, "GC-rich assembly kit").reasons).toEqual(["Under-resourced: 20 h/week allocated of 60 h/week required"]);
  });

  it("puts what to act on first", () => {
    const { resources } = seeded().attention();
    const severities = resources.map((row) => row.severity);
    expect(severities).toEqual([...severities].sort((a, b) => Number(a !== "act") - Number(b !== "act")));
  });
});

describe("risks", () => {
  it("flags a critical risk, and a past review, on one row, with the numbers", () => {
    const { risks } = seeded().attention();
    expect(risks).toHaveLength(1);
    expect(risks[0]).toMatchObject({
      title: "All LC-MS release methods depend on one analyst",
      context: "mRNA lead molecule",
      severity: "act",
      reasons: ["Scores 20 (4 × 5), at or above the critical score of 15", "Review was due 7 days ago"],
    });
  });

  it("follows the threshold in Settings", () => {
    const { db } = seeded();
    const stricter = buildAttention(getPortfolioSnapshot(db), ANCHOR, { ...DEFAULT_SETTINGS, criticalRiskScore: 10 });
    expect(stricter.risks.map((row) => row.title).sort()).toEqual(["A second freezer excursion would invalidate the stability study", "All LC-MS release methods depend on one analyst", "Polymerase supplier can't meet 10x volumes"]);
  });
});

describe("freshness", () => {
  it("flags the stale objective, and says how old it is", () => {
    const { freshness } = seeded().attention();
    expect(freshness.map((row) => row.title)).toEqual(["Predict mRNA stability from sequence"]);
    expect(freshness[0]?.reasons).toEqual(["No meaningful update for 50 days, above the limit of 30"]);
  });

  it("follows the threshold in Settings", () => {
    const { db } = seeded();
    expect(buildAttention(getPortfolioSnapshot(db), ANCHOR, { ...DEFAULT_SETTINGS, staleAfterDays: 365 }).freshness).toEqual([]);
  });
});

describe("archived work", () => {
  it("raises no flags", () => {
    const { ctx, summary, attention } = seeded();
    archiveWorkItem(ctx, summary.projects.kit as string, "Stopped");
    const flagged = Object.values(attention()).flat().map((row) => row.title);
    expect(flagged).not.toContain("GC-rich assembly kit");
    expect(flagged).not.toContain("Draft kit protocol");
  });
});

describe("stopped work", () => {
  it("raises nothing, and the figures on the dashboard agree", () => {
    const { ctx, db, summary, attention } = seeded();
    const before = computeKpis(getPortfolioSnapshot(db), ANCHOR, DEFAULT_SETTINGS);
    setWorkItemStatus(ctx, summary.projects.kit as string, "cancelled", "Stopped");

    const flagged = Object.values(attention()).flat().map((row) => row.title);
    expect(flagged).not.toContain("GC-rich assembly kit");
    expect(flagged).not.toContain("Draft kit protocol");

    const snapshot = getPortfolioSnapshot(db);
    const after = computeKpis(snapshot, ANCHOR, DEFAULT_SETTINGS);
    expect(after.overdueMilestones).toBe(before.overdueMilestones - 1);
    expect(after.milestonesDueSoon).toBe(before.milestonesDueSoon - 1);
    expect(after.gatesAwaitingDecision).toBe(before.gatesAwaitingDecision - 1);
    expect(decisionsNeeded(snapshot, ANCHOR, DEFAULT_SETTINGS).map((item) => item.title)).not.toContain("Kit release review");
  });
});

describe("an empty database", () => {
  it("flags nothing, without failing", () => {
    const { db } = createTestDatabase();
    expect(buildAttention(getPortfolioSnapshot(db), ANCHOR, DEFAULT_SETTINGS)).toEqual({ schedule: [], resources: [], risks: [], freshness: [] });
  });
});

describe("approaches on the snapshot", () => {
  it("counts only evidence linked directly to the approach", () => {
    const { db, summary } = seeded();
    const row = getPortfolioSnapshot(db).approaches.filter((approach) => approach.objectiveId === summary.objectives.dna);
    expect(row.map((approach) => [approach.status, approach.evidenceDates.length]).sort()).toEqual([
      ["open", 0],
      ["refuted", 0],
      ["supported", 1],
    ]);
  });
});
