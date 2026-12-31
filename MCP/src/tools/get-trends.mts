// How the portfolio has moved, from the snapshots QueenPin freezes as time goes by.
import { asc } from "drizzle-orm";
import { z } from "zod";
import { thresholdChanges, workTrends, type TrendWorkRow } from "@/domain/trend-metrics";
import { PRIORITIES, STRATEGIC_IMPORTANCE, type ConfidenceRating, type HealthRating } from "@/domain/vocabulary";
import { budgetBaseline } from "@/server/db/schema";
import { listTrendRecords } from "@/server/queries/trends";
import { formatPercent, pluralise } from "@/ui/format";
import { CONFIDENCE_LABELS, HEALTH_LABELS, IMPORTANCE_LABELS, PRIORITY_LABELS, STATUS_LABELS } from "@/ui/labels";
import { checkFilter, page, paging, readTool, ToolInputError, WORK, type Session } from "./shared.mts";
import { refView } from "./views.mts";

/** Frozen flag totals mix in over-budget flags, and those can only exist once there's a budget. */
function mayCountBudgetFlags({ db, config }: Session): (takenOn: string) => boolean {
  if (config.includeFinance) return () => false;
  const first = db.select({ setOn: budgetBaseline.setOn }).from(budgetBaseline).orderBy(asc(budgetBaseline.setOn)).limit(1).get()?.setOn;
  return (takenOn) => first !== undefined && takenOn >= first;
}

function workView({ capacity }: Session, row: TrendWorkRow | null, otherwise: string) {
  if (row === null) return otherwise;
  const labels = row.kind === "project" ? HEALTH_LABELS[row.rating as HealthRating] : CONFIDENCE_LABELS[row.rating as ConfidenceRating];
  return {
    status: STATUS_LABELS[row.status],
    rating: row.rating === null ? "Not rated" : labels,
    shortfall: row.requiredMfte === null ? "Not set" : row.requiredMfte > row.allocatedMfte ? capacity(row.requiredMfte - row.allocatedMfte) : "None",
    ...(row.kind === "project" ? { behindPlan: row.slipDays === null ? "Not set" : pluralise(row.slipDays, "day") } : {}),
  };
}

export const getTrends = readTool({
  name: "get_trends",
  title: "Trends over time",
  description:
    'How things have moved, from snapshots QueenPin takes as time goes by. "portfolio": utilisation, flags, overdue milestones, gates awaiting a decision and where capacity goes, newest snapshot first. "work": each item in the first snapshot against the latest. For individual changes, use get_changes.',
  input: z.strictObject({ view: z.enum(["portfolio", "work"]).optional().describe("Default: portfolio, or work if you give a workItemId"), workItemId: z.string().optional().describe("For work: only this item"), ...paging(12) }),
  withheld: "flag totals are left out of snapshots taken since the first budget was set, because they include over-budget flags.",
  run: (session, { workItemId, view = workItemId === undefined ? "portfolio" : "work", ...paged }) => {
    const { db, capacity, settings } = session;
    if (view === "portfolio" && workItemId !== undefined) throw new ToolInputError('"portfolio" covers the whole portfolio, so it takes no workItemId. For one item, use the view "work".');
    checkFilter(db, workItemId, WORK, { hasArchived: true });
    const records = listTrendRecords(db);
    const about = {
      view,
      snapshots: records.length,
      firstTakenOn: records[0]?.takenOn ?? null,
      latestTakenOn: records.at(-1)?.takenOn ?? null,
      takenEvery: `At least ${pluralise(settings.snapshotIntervalDays, "day")} apart, when QueenPin is opened`,
      ...(records.length === 1 ? { note: "A trend needs two snapshots, so this only shows where things stood." } : {}),
      thresholdsChangedOn: thresholdChanges(records),
    };
    if (view === "work") {
      const works = workTrends(records).filter((item) => workItemId === undefined || item.id === workItemId);
      return { ...about, ...page(works.map((item) => ({ ...refView(item), first: workView(session, item.first, "Not there yet"), latest: workView(session, item.latest, "Finished, stopped or archived since") })), paged) };
    }
    const isMixed = mayCountBudgetFlags(session);
    return {
      ...about,
      ...page(
        [...records].reverse().map(({ takenOn, isByAi, metrics }) => ({
          takenOn,
          ...(isByAi ? { takenBy: "AI" } : {}),
          teamUtilisation: formatPercent(metrics.kpis.teamUtilisationPercent),
          ...(isMixed(takenOn) ? {} : { flagsToActOn: metrics.flags.act, flagsToWatch: metrics.flags.watch }),
          overdueMilestones: metrics.kpis.overdueMilestones,
          gatesAwaitingDecision: metrics.kpis.gatesAwaitingDecision,
          allocatedByPriority: Object.fromEntries(PRIORITIES.map((priority) => [PRIORITY_LABELS[priority], capacity(metrics.capacity.byPriority[priority])])),
          allocatedByImportance: Object.fromEntries(STRATEGIC_IMPORTANCE.map((importance) => [IMPORTANCE_LABELS[importance], capacity(metrics.capacity.byImportance[importance])])),
        })),
        paged,
      ),
    };
  },
});
