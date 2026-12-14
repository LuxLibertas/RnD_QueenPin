import { describe, expect, it } from "vitest";
import { NO_MONEY } from "./finance";
import { addDays } from "./calendar-date";
import { capacityMix } from "./capacity-mix";
import type { PortfolioSnapshot, ProjectFacts } from "./portfolio";
import { personResourceRows } from "./resource-views";
import { applyScenarioOverlay, comparisonWindows, moveShare, planPromotion, scenarioImpact, segmentsOf, type ScenarioRow } from "./scenario";
import { DEFAULT_SETTINGS } from "./settings";

const TODAY = "2026-11-16";

function project(id: string, overrides: Partial<ProjectFacts> = {}): ProjectFacts {
  return { id, kind: "project", name: id, ownerId: null, priority: "medium", strategicImportance: "medium", isCritical: false, createdAt: "2026-01-01T00:00:00.000Z", lastUpdatedAt: null, status: "active", baselineStartDate: null, baselineEndDate: null, forecastStartDate: null, forecastEndDate: null, actualStartDate: null, actualEndDate: null, ...overrides };
}

function snapshot(overrides: Partial<PortfolioSnapshot> = {}): PortfolioSnapshot {
  return {
    people: [{ id: "a", name: "Anika", role: "", capacityMfte: 1000 }, { id: "c", name: "Chiara", role: "", capacityMfte: 1000 }],
    workItems: [project("dna"), project("kit")],
    milestones: [],
    gates: [],
    signals: [],
    criteria: {},
    projectObjectiveLinks: [],
    archivedPeopleNames: {},
    risks: [],
    dependencies: [],
    personSkills: [],
    requiredSkills: [],
    approaches: [],
    allocations: [
      { personId: "a", workItemId: "dna", start: "2026-01-01", end: null, mfte: 600 },
      { personId: "a", workItemId: "kit", start: "2026-01-01", end: null, mfte: 300 },
      { personId: "c", workItemId: "kit", start: "2026-01-01", end: null, mfte: 200 },
    ],
    unavailability: [],
    requirements: [], money: NO_MONEY,
    ...overrides,
  };
}

function scenarioRow(personId: string, workItemId: string, overrides: Partial<ScenarioRow> = {}): ScenarioRow {
  return { id: `${personId}-${workItemId}`, personId, workItemId, startDate: "2026-12-01", endDate: "2027-02-28", mfte: 800, ...overrides };
}

function valueOn(plan: PortfolioSnapshot, personId: string, workItemId: string, day: string): number {
  return plan.allocations.filter((row) => row.personId === personId && row.workItemId === workItemId && row.start <= day && (row.end === null || row.end >= day)).reduce((total, row) => total + row.mfte, 0);
}

describe("applyScenarioOverlay", () => {
  it("has the scenario's value win on its dates and the real value elsewhere, with no overlaps", () => {
    const plan = snapshot();
    const overlaid = applyScenarioOverlay(plan, [scenarioRow("a", "dna")]);
    for (let day = "2026-11-01"; day <= "2027-04-30"; day = addDays(day, 1)) {
      const isInside = day >= "2026-12-01" && day <= "2027-02-28";
      expect(valueOn(overlaid, "a", "dna", day)).toBe(isInside ? 800 : 600);
      expect(valueOn(overlaid, "a", "kit", day)).toBe(300);
      expect(valueOn(overlaid, "c", "kit", day)).toBe(200);
    }
  });

  it("takes a zero row as removed", () => {
    const overlaid = applyScenarioOverlay(snapshot(), [scenarioRow("c", "kit", { mfte: 0 })]);
    expect(valueOn(overlaid, "c", "kit", "2027-01-15")).toBe(0);
    expect(valueOn(overlaid, "c", "kit", "2026-11-30")).toBe(200);
    expect(valueOn(overlaid, "c", "kit", "2027-03-01")).toBe(200);
  });

  it("adds time where the real plan has none", () => {
    const overlaid = applyScenarioOverlay(snapshot(), [scenarioRow("c", "dna", { mfte: 100 })]);
    expect(valueOn(overlaid, "c", "dna", "2027-01-15")).toBe(100);
    expect(valueOn(overlaid, "c", "dna", "2027-03-01")).toBe(0);
  });

  it("handles an open-ended row, and several rows on one pair", () => {
    const overlaid = applyScenarioOverlay(snapshot(), [scenarioRow("a", "dna", { id: "1", endDate: "2026-12-31", mfte: 700 }), scenarioRow("a", "dna", { id: "2", startDate: "2027-01-01", endDate: null, mfte: 900 })]);
    expect(valueOn(overlaid, "a", "dna", "2026-11-30")).toBe(600);
    expect(valueOn(overlaid, "a", "dna", "2026-12-31")).toBe(700);
    expect(valueOn(overlaid, "a", "dna", "2030-01-01")).toBe(900);
  });

  it("changes nothing when the scenario is empty, and doesn't touch the plan it was given", () => {
    const plan = snapshot();
    expect(applyScenarioOverlay(plan, []).allocations).toEqual(plan.allocations);
    applyScenarioOverlay(plan, [scenarioRow("a", "dna")]);
    expect(valueOn(plan, "a", "dna", "2027-01-15")).toBe(600);
  });

  it("ignores rows about stopped work, archived work and archived people, which never reach the load", () => {
    const plan = snapshot({ workItems: [project("dna"), project("kit", { status: "cancelled" })] });
    const rows = [scenarioRow("a", "kit"), scenarioRow("a", "gone"), scenarioRow("nobody", "dna")];
    expect(applyScenarioOverlay(plan, rows).allocations).toEqual(plan.allocations);
  });
});

describe("segmentsOf", () => {
  const rows = [
    { id: "1", startDate: "2026-01-01", endDate: "2026-12-31", mfte: 500 },
    { id: "2", startDate: "2027-01-01", endDate: "2027-01-31", mfte: 800 },
    { id: "3", startDate: "2027-03-01", endDate: null, mfte: 800 },
  ];

  it("splits where the value changes, with zero in any gap", () => {
    expect(segmentsOf(rows, "2026-12-01", "2027-03-31")).toEqual([
      { startDate: "2026-12-01", endDate: "2026-12-31", mfte: 500 },
      { startDate: "2027-01-01", endDate: "2027-01-31", mfte: 800 },
      { startDate: "2027-02-01", endDate: "2027-02-28", mfte: 0 },
      { startDate: "2027-03-01", endDate: "2027-03-31", mfte: 800 },
    ]);
  });

  it("joins neighbouring records of the same value", () => {
    const joined = [
      { id: "1", startDate: "2026-01-01", endDate: "2026-12-31", mfte: 500 },
      { id: "2", startDate: "2027-01-01", endDate: null, mfte: 500 },
    ];
    expect(segmentsOf(joined, "2026-12-01", "2027-03-31")).toEqual([{ startDate: "2026-12-01", endDate: "2027-03-31", mfte: 500 }]);
  });

  it("stays open-ended when the period is", () => {
    expect(segmentsOf(rows, "2027-03-15", null)).toEqual([{ startDate: "2027-03-15", endDate: null, mfte: 800 }]);
  });

  it("is one zero run with no records", () => {
    expect(segmentsOf([], "2027-01-01", null)).toEqual([{ startDate: "2027-01-01", endDate: null, mfte: 0 }]);
  });
});

describe("moveShare", () => {
  const from = [{ id: "f", startDate: "2026-01-01", endDate: null, mfte: 300 }];
  const to = [{ id: "t", startDate: "2026-01-01", endDate: null, mfte: 600 }];
  const move = { startDate: "2026-12-01", endDate: "2027-02-28", mfte: 200 };

  it("takes the share off one side and adds it to the other, in absolute terms", () => {
    expect(moveShare(from, to, move)).toEqual({ ok: true, from: [{ startDate: "2026-12-01", endDate: "2027-02-28", mfte: 100 }], to: [{ startDate: "2026-12-01", endDate: "2027-02-28", mfte: 800 }] });
  });

  it("splits where either side's plan changes", () => {
    const stepped = [
      { id: "1", startDate: "2026-01-01", endDate: "2026-12-31", mfte: 600 },
      { id: "2", startDate: "2027-01-01", endDate: null, mfte: 400 },
    ];
    expect(moveShare(from, stepped, move)).toEqual({
      ok: true,
      from: [{ startDate: "2026-12-01", endDate: "2027-02-28", mfte: 100 }],
      to: [
        { startDate: "2026-12-01", endDate: "2026-12-31", mfte: 800 },
        { startDate: "2027-01-01", endDate: "2027-02-28", mfte: 600 },
      ],
    });
  });

  it("can take everything, which leaves a zero the scenario keeps as removed", () => {
    expect(moveShare(from, to, { ...move, mfte: 300 })).toMatchObject({ ok: true, from: [{ mfte: 0 }] });
  });

  it("works when the destination has nothing yet", () => {
    expect(moveShare(from, [], move)).toMatchObject({ ok: true, to: [{ mfte: 200 }] });
  });

  it("refuses more than the source holds, and says when", () => {
    const shrinking = [
      { id: "1", startDate: "2026-01-01", endDate: "2026-12-31", mfte: 300 },
      { id: "2", startDate: "2027-01-01", endDate: null, mfte: 100 },
    ];
    expect(moveShare(shrinking, to, move)).toEqual({ ok: false, shortOn: "2027-01-01", holdsMfte: 100 });
    expect(moveShare([], to, move)).toEqual({ ok: false, shortOn: "2026-12-01", holdsMfte: 0 });
  });
});

describe("comparisonWindows", () => {
  it("starts with the app's own window, and runs on without gaps past the horizon's last day", () => {
    const windows = comparisonWindows(TODAY, DEFAULT_SETTINGS);
    expect(windows[0]).toEqual({ start: TODAY, end: "2026-12-13" });
    windows.forEach((window, index) => {
      const previous = windows[index - 1];
      if (previous) expect(window.start).toBe(addDays(previous.end, 1));
    });
    expect((windows.at(-1)?.end ?? "") >= "2027-04-30").toBe(true);
  });

  it("is capped, so a very short window can't make the page crawl", () => {
    expect(comparisonWindows(TODAY, { utilisationWindowDays: 1, planningHorizonMonths: 24 })).toHaveLength(26);
  });
});

describe("scenarioImpact", () => {
  const settings = { ...DEFAULT_SETTINGS, utilisationWindowDays: 28, planningHorizonMonths: 2 };

  it("finds nothing changed when the scenario falls outside the horizon", () => {
    const impact = scenarioImpact(snapshot(), [scenarioRow("a", "dna", { startDate: "2030-01-01", endDate: null })], TODAY, settings);
    expect(impact.people.every((person) => !person.isChanged)).toBe(true);
    expect(impact.work.every((work) => !work.isChanged)).toBe(true);
    expect(impact.flagChanges).toEqual([]);
  });

  it("matches the People page exactly in the first period, before and after", () => {
    const plan = snapshot();
    const rows = [scenarioRow("a", "dna", { startDate: TODAY })];
    const impact = scenarioImpact(plan, rows, TODAY, settings);
    const fromPage = personResourceRows(plan, TODAY, settings).find((row) => row.id === "a");
    const overlaidPage = personResourceRows(applyScenarioOverlay(plan, rows), TODAY, settings).find((row) => row.id === "a");
    const anika = impact.people.find((person) => person.id === "a");
    expect(anika?.periods[0]?.plan).toEqual(fromPage?.load);
    expect(anika?.periods[0]?.scenario).toEqual(overlaidPage?.load);
  });

  it("only changes the period the scenario reaches", () => {
    const impact = scenarioImpact(snapshot(), [scenarioRow("a", "dna", { startDate: "2026-12-14", endDate: null })], TODAY, settings);
    const periods = impact.people.find((person) => person.id === "a")?.periods ?? [];
    expect(periods[0]?.scenario.allocatedMfte).toBe(900);
    expect(periods[1]?.scenario.allocatedMfte).toBe(1100);
    expect(periods[1]?.plan.allocatedMfte).toBe(900);
  });

  it("raises over capacity for the person a move overloads, and says why", () => {
    const impact = scenarioImpact(snapshot(), [scenarioRow("a", "dna", { startDate: TODAY, endDate: null })], TODAY, settings);
    const raised = impact.flagChanges.find((change) => change.key === "person:a");
    expect(raised).toMatchObject({ kind: "raised", title: "Anika", severity: "act", planReasons: [] });
    expect(raised?.scenarioReasons[0]).toContain("Over capacity at 110%");
    expect(impact.people.find((person) => person.id === "a")?.periods[0]).toMatchObject({ isPlanOver: false, isScenarioOver: true });
  });

  it("clears a flag the scenario solves", () => {
    const plan = snapshot({ allocations: [{ personId: "a", workItemId: "dna", start: "2026-01-01", end: null, mfte: 1200 }] });
    const impact = scenarioImpact(plan, [scenarioRow("a", "dna", { startDate: TODAY, endDate: null, mfte: 900 })], TODAY, settings);
    expect(impact.flagChanges).toMatchObject([{ key: "person:a", kind: "cleared", scenarioReasons: [] }]);
  });

  it("shows a worse figure as a change to an existing flag, with both readings", () => {
    const plan = snapshot({ allocations: [{ personId: "a", workItemId: "dna", start: "2026-01-01", end: null, mfte: 1200 }] });
    const impact = scenarioImpact(plan, [scenarioRow("a", "dna", { startDate: TODAY, endDate: null, mfte: 1500 })], TODAY, settings);
    const change = impact.flagChanges[0];
    expect(change?.kind).toBe("changed");
    expect(change?.planReasons[0]).toContain("120%");
    expect(change?.scenarioReasons[0]).toContain("150%");
  });

  it("leaves out reasons that hold either way, so a change shows only what changes", () => {
    const settingsWithLimit = { ...settings, maxSimultaneousPriorities: 1 };
    const plan = snapshot({
      allocations: [
        { personId: "a", workItemId: "dna", start: "2026-01-01", end: null, mfte: 800 },
        { personId: "a", workItemId: "kit", start: "2026-01-01", end: null, mfte: 400 },
      ],
    });
    const impact = scenarioImpact(plan, [scenarioRow("a", "kit", { startDate: TODAY, endDate: null, mfte: 500 })], TODAY, settingsWithLimit);
    const change = impact.flagChanges.find((item) => item.key === "person:a");
    expect(change?.planReasons).toHaveLength(1);
    expect(change?.planReasons[0]).toContain("120%");
    expect(change?.scenarioReasons).toHaveLength(1);
    expect(change?.scenarioReasons[0]).toContain("130%");
  });

  it("raises under-resourcing on the work a move takes people from", () => {
    const plan = snapshot({ requirements: [{ workItemId: "kit", skillId: null, start: "2026-01-01", end: null, mfte: 500 }] });
    const impact = scenarioImpact(plan, [scenarioRow("c", "kit", { startDate: TODAY, endDate: null, mfte: 0 })], TODAY, settings);
    expect(impact.flagChanges.find((change) => change.key === "workItem:kit")).toMatchObject({ kind: "raised", title: "kit" });
    expect(impact.work.find((work) => work.id === "kit")?.periods[0]?.scenario).toMatchObject({ allocatedMfte: 300, requiredMfte: 500, isUnderResourced: true, peopleCount: 1 });
  });

  it("raises a single point of failure when a move leaves critical work with one person", () => {
    const plan = snapshot({ workItems: [project("dna"), project("kit", { isCritical: true })] });
    const impact = scenarioImpact(plan, [scenarioRow("c", "kit", { startDate: TODAY, endDate: null, mfte: 0 })], TODAY, settings);
    expect(impact.flagChanges.find((change) => change.key === "workItem:kit")?.scenarioReasons).toContain("Critical work with only Anika on it");
  });

  it("merges a flag across neighbouring periods into one change with its span", () => {
    const impact = scenarioImpact(snapshot(), [scenarioRow("a", "dna", { startDate: TODAY, endDate: null })], TODAY, settings);
    const windows = impact.windows;
    expect(impact.flagChanges.filter((change) => change.key === "person:a")).toHaveLength(1);
    expect(impact.flagChanges[0]).toMatchObject({ from: windows[0]?.start, to: windows.at(-1)?.end });
  });

  it("lists new problems before ones solved", () => {
    const plan = snapshot({ allocations: [{ personId: "a", workItemId: "dna", start: "2026-01-01", end: null, mfte: 1200 }, { personId: "c", workItemId: "kit", start: "2026-01-01", end: null, mfte: 1000 }] });
    const impact = scenarioImpact(plan, [scenarioRow("a", "dna", { startDate: TODAY, endDate: null, mfte: 900 }), scenarioRow("c", "kit", { startDate: TODAY, endDate: null, mfte: 1300 })], TODAY, settings);
    expect(impact.flagChanges.map((change) => change.kind)).toEqual(["raised", "cleared"]);
  });

  it("handles leave and zero capacity without inventing a percentage", () => {
    const plan = snapshot({ people: [{ id: "a", name: "Anika", role: "", capacityMfte: 0 }] });
    const impact = scenarioImpact(plan, [scenarioRow("a", "dna", { startDate: TODAY, endDate: null })], TODAY, settings);
    expect(impact.people[0]?.periods[0]?.scenario.utilisationPercent).toBeNull();
    expect(impact.people[0]?.periods[0]?.isScenarioOver).toBe(true);
  });

  it("works with nobody and nothing", () => {
    const impact = scenarioImpact(snapshot({ people: [], workItems: [], allocations: [] }), [], TODAY, settings);
    expect(impact).toMatchObject({ people: [], work: [], flagChanges: [] });
  });

  it("reports capacity by priority before and after", () => {
    const plan = snapshot({ workItems: [project("dna", { priority: "critical", strategicImportance: "high" }), project("kit", { priority: "low", strategicImportance: "low" })] });
    const impact = scenarioImpact(plan, [scenarioRow("a", "dna", { startDate: TODAY, endDate: null })], TODAY, settings);
    expect(impact.mix[0]?.plan.byPriority).toMatchObject({ critical: 600, low: 500 });
    expect(impact.mix[0]?.scenario.byPriority).toMatchObject({ critical: 800, low: 500 });
    expect(impact.mix[0]?.scenario.byImportance).toMatchObject({ high: 800, low: 500 });
  });
});

describe("capacityMix", () => {
  it("leaves out stopped work, and adds up to the total", () => {
    const mix = capacityMix(
      {
        workItems: [project("a", { priority: "high" }), project("b", { priority: "high" }), project("c", { priority: "low", status: "completed" })],
        allocations: [
          { personId: "p", workItemId: "a", start: "2026-01-01", end: null, mfte: 300 },
          { personId: "p", workItemId: "b", start: "2026-01-01", end: null, mfte: 200 },
          { personId: "p", workItemId: "c", start: "2026-01-01", end: null, mfte: 400 },
        ],
      },
      { start: TODAY, end: addDays(TODAY, 27) },
    );
    expect(mix).toMatchObject({ totalMfte: 500, byPriority: { high: 500, low: 0, critical: 0, medium: 0 } });
  });
});

describe("planPromotion", () => {
  const rows = (...overrides: Partial<ScenarioRow>[]) => overrides.map((row, index) => scenarioRow("a", "dna", { id: String(index), ...row }));

  it("plans each row from today on, with what it replaces", () => {
    const plan = planPromotion(snapshot(), rows({}), TODAY);
    expect(plan.steps).toHaveLength(1);
    expect(plan.steps[0]).toMatchObject({ startDate: "2026-12-01", endDate: "2027-02-28", mfte: 800, isChange: true, isClipped: false, current: [{ mfte: 600 }] });
  });

  it("clips a row that began in the past, and drops one wholly over", () => {
    const plan = planPromotion(snapshot(), rows({ startDate: "2026-11-01", endDate: "2026-12-31" }, { startDate: "2026-10-01", endDate: "2026-10-31" }), TODAY);
    expect(plan.steps[0]).toMatchObject({ startDate: TODAY, isClipped: true });
    expect(plan.past.map((row) => row.endDate)).toEqual(["2026-10-31"]);
  });

  it("keeps a row ending today", () => {
    expect(planPromotion(snapshot(), rows({ startDate: "2026-11-01", endDate: TODAY }), TODAY).steps).toHaveLength(1);
  });

  it("sets aside stopped work and archived people, so the preview can list them", () => {
    const plan = planPromotion(snapshot({ workItems: [project("dna", { status: "cancelled" }), project("kit")] }), rows({}), TODAY);
    expect(plan.steps).toEqual([]);
    expect(plan.notApplicable).toHaveLength(1);
  });

  it("marks a row the plan already agrees with", () => {
    expect(planPromotion(snapshot(), rows({ mfte: 600 }), TODAY).steps[0]?.isChange).toBe(false);
  });
});
