// The dashboard as one answer. Every figure comes from the functions the dashboard itself uses.
import { z } from "zod";
import { buildAttention } from "@/domain/attention";
import { objectiveConfidenceMix, projectHealthMix, severityCounts, teamLoadRows } from "@/domain/dashboard-summary";
import { decisionsNeeded } from "@/domain/decisions-needed";
import { computeKpis } from "@/domain/kpis";
import { buildPortfolioRows, personLoads } from "@/domain/portfolio";
import { formatPercent } from "@/ui/format";
import { CONFIDENCE_LABELS, HEALTH_LABELS } from "@/ui/labels";
import { limited, readTool, type Session } from "./shared.mts";

const LIST_LIMIT = 15;

function buildOverview({ snapshot, settings, today }: Session) {
  const kpis = computeKpis(snapshot, today, settings);
  const { objectives, projects } = buildPortfolioRows(snapshot, today, settings);
  const attention = buildAttention(snapshot, today, settings);
  const team = teamLoadRows(snapshot.people, personLoads(snapshot, today, settings), settings.overAllocationTolerancePercent);

  return {
    isEmpty: snapshot.people.length === 0 && snapshot.workItems.length === 0,
    keyFigures: {
      activeObjectives: kpis.activeObjectives,
      activeProjects: kpis.activeProjects,
      milestonesDueSoon: { count: kpis.milestonesDueSoon, withinDays: settings.milestoneLookaheadDays },
      overdueMilestones: kpis.overdueMilestones,
      gatesAwaitingDecision: { count: kpis.gatesAwaitingDecision, withinDays: settings.gateLookaheadDays },
      teamUtilisation: {
        utilisation: formatPercent(kpis.teamUtilisationPercent),
        overNextDays: settings.utilisationWindowDays,
        basis: "Planned allocations against available capacity, not measured time",
      },
    },
    decisionsNeeded: limited(
      decisionsNeeded(snapshot, today, settings).map((decision) => ({
        kind: decision.kind === "gate" ? "gate decision" : "condition on a gate",
        what: decision.title,
        gate: decision.gateName,
        gateId: decision.gateId,
        workItem: decision.workItemName,
        workItemId: decision.workItemId,
        dueDate: decision.date,
        isOverdue: decision.isOverdue,
        why: decision.why,
      })),
      LIST_LIMIT,
      'Use list_attention with group "decisions" for the rest.',
    ),
    teamLoad: limited(
      team.map((row) => ({
        personId: row.personId,
        name: row.name,
        utilisation: formatPercent(row.utilisationPercent),
        isOverCapacity: row.isOverCapacity,
      })),
      LIST_LIMIT,
      'Use get_resources with view "people" for the rest.',
    ),
    flags: {
      total: severityCounts(Object.values(attention).flat()),
      schedule: severityCounts(attention.schedule),
      resources: severityCounts(attention.resources),
      risks: severityCounts(attention.risks),
      freshness: severityCounts(attention.freshness),
    },
    projectHealth: projectHealthMix(projects).map(({ band, count }) => ({ rating: band === "not_rated" ? "No health set" : HEALTH_LABELS[band], count })),
    objectiveConfidence: objectiveConfidenceMix(objectives).map(({ band, count }) => ({ rating: band === "not_rated" ? "No confidence set" : CONFIDENCE_LABELS[band], count })),
  };
}

export const portfolioOverview = readTool({
  name: "portfolio_overview",
  title: "Portfolio overview",
  description:
    "Start here for how the portfolio stands today: key figures, decisions the user needs to make, each person's load, counts of flags needing attention, and health and confidence ratings. Returns ids for follow-up.",
  input: z.strictObject({}),
  withheld: "over-budget flags are left out, and flag counts can be lower than on the QueenPin dashboard.",
  run: (session) => buildOverview(session),
});
