// What waits on what: the timeline's knock-ons, the dependency matrix and the slip preview.
import { z } from "zod";
import { waitingReasons } from "@/domain/attention";
import { analyseDependencies as analyse, describeLinks, type DependencyEnd, type KnockOn } from "@/domain/dependencies";
import { buildDsm, DSM_ORDERS, endKey, traceFrom, type DsmModel } from "@/domain/dsm";
import { rippleOf } from "@/domain/ripple";
import { buildTimelineRows } from "@/domain/timeline";
import { DEPENDENCY_TYPE_VERBS, LINK_STATE_LABELS } from "@/ui/labels";
import { checkFilter, page, paging, readTool, ToolInputError, unknownId, WORK, type Session } from "./shared.mts";
import { endView } from "./views.mts";

interface Query {
  itemId?: string | undefined;
  days: number;
  order: (typeof DSM_ORDERS)[number];
  showMilestones: boolean;
  paged: { limit: number; offset: number };
}

/** What a dependency can join. An archived one still counts, because something may be waiting on it. */
const LINKABLE = [...WORK, "Milestone"] as const;

/** An item stands for its own milestones, as a collapsed row does in the matrix. */
function touches({ snapshot }: Session, itemId: string | undefined): (end: DependencyEnd) => boolean {
  if (itemId === undefined) return () => true;
  const own = new Set([itemId, ...snapshot.milestones.filter((row) => row.workItemId === itemId).map((row) => row.id)]);
  return (end) => own.has(end.id);
}

function resolveEnd({ db, snapshot }: Session, itemId: string | undefined, why: string): DependencyEnd {
  if (itemId === undefined) throw new ToolInputError(`${why} needs itemId: the objective, project or milestone to start from.`);
  if (snapshot.milestones.some((row) => row.id === itemId)) return { kind: "milestone", id: itemId };
  if (snapshot.workItems.some((row) => row.id === itemId)) return { kind: "workItem", id: itemId };
  throw unknownId(db, itemId, "current objective, project or milestone");
}

function waiting(session: Session, { itemId, paged }: Query) {
  const { snapshot, today } = session;
  checkFilter(session.db, itemId, LINKABLE, { hasArchived: true });
  const isWanted = touches(session, itemId);
  const seriousness = (knockOn: KnockOn) => (knockOn.stoppedBlockers.length > 0 ? 2 : 0) + (knockOn.couldSlipTo === null ? 0 : 1);
  // The analysis has an entry for anything with a dependency, met ones included.
  const items = [...analyse(snapshot, today).values()]
    .filter((knockOn) => knockOn.blockers.length > 0 || knockOn.stoppedBlockers.length > 0)
    .filter((knockOn) => isWanted(knockOn.end) || knockOn.blockers.some((blocker) => isWanted(blocker.end)) || knockOn.stoppedBlockers.some((blocker) => isWanted(blocker.end)))
    .sort((a, b) => seriousness(b) - seriousness(a) || b.daysLater - a.daysLater || a.name.localeCompare(b.name));
  return page(
    items.map((knockOn) => ({
      ...endView(snapshot, knockOn.end),
      ownDate: knockOn.ownDate,
      couldSlipTo: knockOn.couldSlipTo,
      daysLater: knockOn.daysLater,
      waitsFor: knockOn.blockers.map((blocker) => ({ ...endView(snapshot, blocker.end), expected: blocker.expectedDate, daysLate: blocker.slipDays })),
      stoppedBlockers: knockOn.stoppedBlockers.map((blocker) => ({ ...endView(snapshot, blocker.end, blocker.name), was: blocker.stoppedAs })),
      warnings: waitingReasons(knockOn),
    })),
    paged,
  );
}

function links(session: Session, { itemId, paged }: Query) {
  const { snapshot, today } = session;
  checkFilter(session.db, itemId, LINKABLE, { hasArchived: true });
  const isWanted = touches(session, itemId);
  const records = new Map(snapshot.dependencies.map((row) => [row.id, row]));
  return page(
    describeLinks(snapshot, analyse(snapshot, today))
      .filter((link) => isWanted(link.blocker) || isWanted(link.blocked))
      .map((link) => {
        const record = records.get(link.id);
        return { id: link.id, waiting: endView(snapshot, link.blocked), waitsFor: endView(snapshot, link.blocker, record?.blockerArchivedName), until: `It must ${DEPENDENCY_TYPE_VERBS[link.type]} first`, state: LINK_STATE_LABELS[link.state], note: record?.note ?? "" };
      }),
    paged,
  );
}

function traceView(model: DsmModel, key: string) {
  const trace = traceFrom(model, key);
  const named = (keys: ReadonlySet<string>) => model.elements.filter((element) => keys.has(element.key)).map((element) => ({ type: element.kind, id: element.end.id, name: element.name }));
  return { waitsOnDirectlyOrNot: named(trace.upstream), waitingOnItDirectlyOrNot: named(trace.downstream) };
}

function matrix(session: Session, { itemId, order, showMilestones, paged }: Query) {
  const { snapshot, today } = session;
  const rows = buildTimelineRows(snapshot, today);
  const start = itemId === undefined ? null : resolveEnd(session, itemId, "A trace");
  // A milestone has its own row only when milestones are shown, so tracing from one shows them.
  const expanded = new Set(showMilestones || start?.kind === "milestone" ? rows.map((row) => row.id) : []);
  const model = buildDsm({ rows, links: describeLinks(snapshot, analyse(snapshot, today)), milestoneParents: new Map(snapshot.milestones.map((row) => [row.id, row.workItemId])), expanded, order, onlyLinked: true, today });
  const { summary } = model;
  const nameAt = (index: number) => model.elements[index]?.name ?? "Unknown";
  return {
    order: { plan: "As the timeline lists them", date: "By start date", flow: "What waits comes after what it waits on" }[order],
    summary: {
      links: summary.links,
      couldPushADate: summary.knockOns,
      onStoppedWork: summary.stopped,
      betweenDifferentWork: summary.crossWork,
      againstThisOrder: summary.againstOrder,
      loops: summary.coupledGroups,
      stagesInLongestChain: summary.stages,
      mostWaitedOn: summary.mostWaitedOn === null ? null : { name: summary.mostWaitedOn.name, itemsWaiting: summary.mostWaitedOn.count },
    },
    ...(start === null ? {} : { trace: traceView(model, endKey(start)) }),
    ...page(
      model.elements.map((element, index) => ({
        position: index + 1,
        type: element.kind,
        id: element.end.id,
        name: element.name,
        stage: element.level + 1,
        ...(element.coupledGroup === null ? {} : { loop: element.coupledGroup }),
        ...(element.internalLinks === 0 ? {} : { linksWithinItself: element.internalLinks }),
        waitsFor: model.cells.filter((cell) => cell.row === index).map((cell) => ({ name: nameAt(cell.col), state: LINK_STATE_LABELS[cell.state] })),
      })),
      paged,
    ),
  };
}

function slip(session: Session, { itemId, days, paged }: Query) {
  const { snapshot, today } = session;
  const end = resolveEnd(session, itemId, "A slip preview");
  const milestone = snapshot.milestones.find((row) => row.id === end.id);
  const item = snapshot.workItems.find((row) => row.id === end.id);
  const slipping = endView(snapshot, end);
  if (milestone?.status === "completed" || (item?.kind === "project" && item.actualEndDate !== null)) throw new ToolInputError(`"${slipping.name}" has finished, so it can't slip.`);
  const effects = rippleOf(snapshot, end, days, today);
  const recorded = analyse(snapshot, today);
  return {
    question: `If "${slipping.name}" slipped by ${days} days, what else would move?`,
    slipping,
    // Three dates, named apart: late work can already be pushing an item past the date recorded for it.
    dates: "recordedDate is the item's own date in the plan. expectedNow is later than that where something late already holds it up. expectedAfterSlip adds this slip.",
    ...page(effects.map((effect) => ({ ...endView(snapshot, effect.end), recordedDate: recorded.get(endKey(effect.end))?.ownDate ?? null, expectedNow: effect.from, expectedAfterSlip: effect.to, daysLaterThanExpectedNow: effect.days })), paged),
    note: effects.length === 0 ? "Nothing that waits on it would land later. Either nothing does, or the slip still leaves enough room." : "This only previews. No date has changed, and QueenPin never moves dates by itself.",
  };
}

const VIEWS = { waiting, links, matrix, slip };

export const analyseDependencies = readTool({
  name: "analyse_dependencies",
  title: "Dependencies and slips",
  description: [
    "What waits on what, and what late work does to the rest. Choose a view:",
    "waiting: everything still waiting, worst first, with where it could slip to and why.",
    'slip: "if this slips by N days, what else moves?" Needs itemId and days. Changes nothing.',
    "links: every dependency and its state.",
    "matrix: linked work in order, with chains, loops and what the most items wait on. With itemId, also everything up and down its chain.",
  ].join("\n"),
  input: z.strictObject({
    view: z.enum(Object.keys(VIEWS) as [keyof typeof VIEWS, ...(keyof typeof VIEWS)[]]).default("waiting"),
    itemId: z.string().optional().describe("An objective, project or milestone. An objective or project includes its milestones"),
    days: z.int().min(1).max(365).default(14).describe("For slip: how many days later"),
    order: z.enum(DSM_ORDERS as [(typeof DSM_ORDERS)[number], ...(typeof DSM_ORDERS)[number][]]).default("flow").describe("For matrix"),
    showMilestones: z.boolean().default(false).describe("For matrix: give each milestone its own row"),
    ...paging(25),
  }),
  run: (session, { view, itemId, days, order, showMilestones, ...paged }) => ({ view, ...VIEWS[view](session, { itemId, days, order, showMilestones, paged }) }),
});
