// The Milestones & Gates page, and where the timeline says decisions pile up.
import { z } from "zod";
import { analyseDependencies, knockOnFor } from "@/domain/dependencies";
import { gateState } from "@/domain/gate-status";
import { gatesAwaitingDecision, milestonesDueSoon, overdueMilestones } from "@/domain/kpis";
import { effectiveDate } from "@/domain/milestone-status";
import { openEvents } from "@/domain/next-event";
import { isCurrentWork, personNameOf, type GateFacts, type MilestoneFacts } from "@/domain/portfolio";
import { findHotspots } from "@/domain/timeline";
import { STATUS_LABELS } from "@/ui/labels";
import { checkFilter, page, paging, readTool, WORK, type Session } from "./shared.mts";
import { gateView, milestoneView, refView } from "./views.mts";

const FILTERS = ["open", "due_soon", "overdue", "awaiting_decision", "all"] as const;
type Filter = (typeof FILTERS)[number];

/** The page's own filter. It lives in the screen there, so a test compares the two. */
export function selectEvents(filter: Filter, { snapshot, settings, today }: Pick<Session, "snapshot" | "settings" | "today">): { milestones: readonly MilestoneFacts[]; gates: readonly GateFacts[] } {
  switch (filter) {
    case "due_soon":
      return { milestones: milestonesDueSoon(snapshot, today, settings), gates: [] };
    case "overdue":
      return { milestones: overdueMilestones(snapshot, today), gates: [] };
    case "awaiting_decision":
      return { milestones: [], gates: gatesAwaitingDecision(snapshot, today, settings) };
    case "open":
      return { milestones: snapshot.milestones.filter((row) => row.status !== "completed"), gates: snapshot.gates.filter((row) => gateState(row, today).isAwaitingDecision) };
    case "all":
      return { milestones: snapshot.milestones, gates: snapshot.gates };
  }
}

export const listMilestonesAndGates = readTool({
  name: "list_milestones_and_gates",
  title: "Milestones and gates",
  description:
    'Milestones and decision gates in date order, with baseline, forecast and actual dates kept apart, what could slip, and when several fall close together. Filters match QueenPin\'s own page: "due_soon" and "overdue" list milestones only, and "awaiting_decision" lists gates overdue or due soon.',
  input: z.strictObject({
    filter: z.enum(FILTERS).default("open"),
    workItemId: z.string().optional().describe("Only those on this objective or project"),
    ownerId: z.string().optional().describe("Only milestones this person owns, or gates they decide"),
    ...paging(30),
  }),
  run: (session, { filter, workItemId, ownerId, ...paged }) => {
    const { db, snapshot, settings, today } = session;
    checkFilter(db, workItemId, WORK, { hasArchived: false });
    checkFilter(db, ownerId, ["Person"], { hasArchived: true });
    const analysis = analyseDependencies(snapshot, today);
    const parents = new Map(snapshot.workItems.map((item) => [item.id, item]));
    const belongsTo = (id: string) => {
      const parent = parents.get(id);
      return parent === undefined ? null : { ...refView(parent), status: STATUS_LABELS[parent.status] };
    };
    const { milestones, gates } = selectEvents(filter, session);
    const dated = [
      ...milestones.map((row) => ({
        date: effectiveDate(row),
        workItemId: row.workItemId,
        ownerId: row.ownerId,
        view: { ...milestoneView(row, today), owner: personNameOf(snapshot, row.ownerId), couldSlipTo: knockOnFor(analysis, { kind: "milestone", id: row.id })?.couldSlipTo ?? null, belongsTo: belongsTo(row.workItemId) },
      })),
      ...gates.map((row) => ({
        date: gateState(row, today).dueDate ?? row.forecastDate ?? row.baselineDate,
        workItemId: row.workItemId,
        ownerId: row.decisionOwnerId,
        view: { ...gateView(row, today), decisionOwner: personNameOf(snapshot, row.decisionOwnerId), belongsTo: belongsTo(row.workItemId) },
      })),
    ]
      .filter((row) => (workItemId === undefined || row.workItemId === workItemId) && (ownerId === undefined || row.ownerId === ownerId))
      .sort((a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999"));

    const current = new Set(snapshot.workItems.filter(isCurrentWork).map((item) => item.id));
    const events = openEvents(snapshot.milestones, snapshot.gates, today).filter((event) => current.has(event.workItemId));
    return {
      filter,
      dueSoonMeans: `Milestones within ${settings.milestoneLookaheadDays} days, gates within ${settings.gateLookaheadDays}`,
      ...page(dated.map((row) => row.view), paged),
      decisionCongestion: {
        covers: "The whole portfolio, whatever the filters above",
        periods: findHotspots(events, settings.hotspotMinEvents, settings.hotspotWindowDays).map((spot) => ({ from: spot.start, to: spot.end, gatesAndCriticalMilestones: spot.count })),
      },
    };
  },
});
