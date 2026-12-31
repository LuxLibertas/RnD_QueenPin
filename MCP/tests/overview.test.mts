// Every figure must equal what the dashboard's own functions give for the same data and day.
import { describe, expect, it } from "vitest";
import { buildAttention } from "@/domain/attention";
import { localCalendarDate } from "@/domain/calendar-date";
import { objectiveConfidenceMix, projectHealthMix, teamLoadRows } from "@/domain/dashboard-summary";
import { decisionsNeeded } from "@/domain/decisions-needed";
import { computeKpis } from "@/domain/kpis";
import { buildPortfolioRows, personLoads } from "@/domain/portfolio";
import { getPortfolioSnapshot } from "@/server/queries/portfolio";
import { getSettings } from "@/server/queries/settings";
import { formatPercent } from "@/ui/format";
import { createDatabase } from "../../src/server/db/client";

import type { Loose } from "./app-side.mts";
import { call, direct, workspace } from "./helpers.mts";

function dashboard(file: string) {
  const db = createDatabase(direct(file));
  const [snapshot, settings, today] = [getPortfolioSnapshot(db), getSettings(db), localCalendarDate(new Date())];
  const rows = buildPortfolioRows(snapshot, today, settings);
  return {
    kpis: computeKpis(snapshot, today, settings),
    decisions: decisionsNeeded(snapshot, today, settings),
    team: teamLoadRows(snapshot.people, personLoads(snapshot, today, settings), settings.overAllocationTolerancePercent),
    flags: Object.values(buildAttention(snapshot, today, settings)).flat(),
    health: projectHealthMix(rows.projects),
    confidence: objectiveConfidenceMix(rows.objectives),
  };
}

describe("portfolio_overview", () => {
  it.each(["demo", "empty", "awkward"] as const)("matches the dashboard on the %s workspace", async (template) => {
    const { location, file } = workspace(template);
    const overview = await call<Loose>(location, "portfolio_overview");
    const expected = dashboard(file);

    expect(overview.isEmpty).toBe(template === "empty");
    expect(overview.keyFigures).toMatchObject({
      activeObjectives: expected.kpis.activeObjectives,
      activeProjects: expected.kpis.activeProjects,
      overdueMilestones: expected.kpis.overdueMilestones,
      milestonesDueSoon: { count: expected.kpis.milestonesDueSoon },
      gatesAwaitingDecision: { count: expected.kpis.gatesAwaitingDecision },
      teamUtilisation: { utilisation: formatPercent(expected.kpis.teamUtilisationPercent) },
    });
    expect(overview.decisionsNeeded.items.map((item: Loose) => [item.gateId, item.dueDate, item.why])).toEqual(expected.decisions.map((item) => [item.gateId, item.date, item.why]));
    expect(overview.teamLoad.items.map((row: Loose) => [row.personId, row.utilisation, row.isOverCapacity])).toEqual(expected.team.map((row) => [row.personId, formatPercent(row.utilisationPercent), row.isOverCapacity]));
    expect(overview.flags.total.act).toBe(expected.flags.filter((flag) => flag.severity === "act").length);
    expect(overview.flags.total.watch).toBe(expected.flags.filter((flag) => flag.severity === "watch").length);
    expect(overview.projectHealth.map((band: Loose) => band.count)).toEqual(expected.health.map((band) => band.count));
    expect(overview.objectiveConfidence.map((band: Loose) => band.count)).toEqual(expected.confidence.map((band) => band.count));
    expect(overview.withheld).toBeUndefined();
  });

  it("with finance off, leaves out exactly the flags that exist only because of a budget, and says so", async () => {
    const { location, file } = workspace();
    const flags = dashboard(file).flags;
    const onlyBudget = flags.filter((flag) => flag.reasons.every((reason) => reason.startsWith("Over budget")));
    expect(onlyBudget.length).toBeGreaterThan(0);
    const overview = await call<Loose>(location, "portfolio_overview", {}, false);
    expect(overview.flags.total.act + overview.flags.total.watch).toBe(flags.length - onlyBudget.length);
    expect(overview.withheld).toMatch(/Finance is switched off/);
    expect(JSON.stringify({ ...overview, withheld: null })).not.toMatch(/budget|cost/i);
  });

  it("says when a list is cut short", async () => {
    const { location, file } = workspace();
    const sqlite = direct(file);
    const add = sqlite.prepare(`INSERT INTO person (id, name, role, capacity_mfte, created_at) VALUES (?, ?, '', 1000, '2026-01-01T00:00:00.000Z')`);
    for (let index = 0; index < 20; index++) add.run(`extra-${index}`, `Extra ${index}`);
    const { teamLoad } = await call<Loose>(location, "portfolio_overview", {}, false);
    expect(teamLoad).toMatchObject({ total: 27, shown: 15, more: expect.stringContaining("get_resources") });
    expect(teamLoad.items).toHaveLength(15);
  });
});
