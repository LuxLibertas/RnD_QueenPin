// QueenPin's search and its objectives, projects and approaches lists, in one place that hands out ids.
import { z } from "zod";
import { approachesFor, isCurrentApproach } from "@/domain/approach-evidence";
import { buildPortfolioRows, isActiveWork, isCurrentWork, personNameOf, type WorkItemFacts } from "@/domain/portfolio";
import { searchEntries, type SearchEntry } from "@/domain/search";
import { PRIORITIES } from "@/domain/vocabulary";
import { getSearchIndex } from "@/server/queries/details";
import { HYPOTHESIS_LABELS, OUTCOME_LABELS } from "@/ui/labels";
import { checkFilter, idOfEntry, page, paging, readTool, type Session } from "./shared.mts";
import { gateView, milestoneView, refView, workRowView } from "./views.mts";

const TYPES = ["objective", "project", "milestone", "gate", "person", "approach"] as const;
type ItemType = (typeof TYPES)[number];
const STATES = ["current", "active", "finished", "archived", "any"] as const;
type State = (typeof STATES)[number];

/** The filter on the app's lists. It lives in a screen (WorkItemList.tsx) there, so a test compares the two. */
export function matchesState(state: State): (item: WorkItemFacts) => boolean {
  switch (state) {
    case "current":
      return isCurrentWork;
    case "active":
      return isActiveWork;
    case "finished":
      return (item) => !isCurrentWork(item);
    case "archived":
      return () => false;
    case "any":
      return () => true;
  }
}

/** What's worth knowing about a found item without opening it. Archived ones aren't in the snapshot, so they stay short. */
function describer(session: Session) {
  const { snapshot, settings, today } = session;
  const rows = buildPortfolioRows(snapshot, today, settings, () => true);
  const byId = new Map([...rows.objectives, ...rows.projects].map((row) => [row.id, row]));
  const parentOf = (workItemId: string) => {
    const parent = snapshot.workItems.find((item) => item.id === workItemId);
    return parent === undefined ? null : refView(parent);
  };
  const describe = (type: ItemType, id: string): object => {
    const row = byId.get(id);
    if (row !== undefined) return workRowView(session, row);
    const milestone = type === "milestone" ? snapshot.milestones.find((item) => item.id === id) : undefined;
    if (milestone !== undefined) return { ...milestoneView(milestone, today), belongsTo: parentOf(milestone.workItemId) };
    const gate = type === "gate" ? snapshot.gates.find((item) => item.id === id) : undefined;
    if (gate !== undefined) return { ...gateView(gate, today), belongsTo: parentOf(gate.workItemId) };
    const person = type === "person" ? snapshot.people.find((item) => item.id === id) : undefined;
    return person === undefined ? {} : { role: person.role };
  };
  return { rows, describe };
}

/** An objective's approaches, as on the Approaches and evidence tab. */
function approachItems({ snapshot }: Session, words: readonly string[], state: State) {
  return snapshot.workItems
    .filter((item) => item.kind === "objective" && (state === "any" || isCurrentWork(item)))
    .flatMap((objective) =>
      approachesFor(snapshot.approaches, snapshot.gates, objective.id).map((approach) => ({
        type: "approach" as const,
        id: approach.id,
        name: approach.statement,
        status: HYPOTHESIS_LABELS[approach.status],
        isCurrent: isCurrentApproach(approach.status),
        objective: refView(objective),
        evidenceRecords: approach.evidenceCount,
        latestEvidenceOn: approach.latestEvidenceOn,
        latestDecisionAtLinkedGate: approach.latestOutcome === null ? null : { outcome: OUTCOME_LABELS[approach.latestOutcome], decidedOn: approach.latestOutcomeOn },
      })),
    )
    .filter((approach) => words.every((word) => `${approach.name} approach`.toLowerCase().includes(word)));
}

/** An empty list alone leaves an agent unsure whether it looked in the right place, so it goes on searching. */
function nothingFound(isFiltered: boolean): string {
  const covered = isFiltered ? "This searched only what your filters allow." : "This searched the names of objectives, projects, milestones, gates and people, archived ones included, and of approaches on objectives that aren't archived.";
  return `No name has every word. ${covered} Descriptions and notes aren't searched. For words in risks, decisions or evidence, use get_register.`;
}

export const findItems = readTool({
  name: "find_items",
  title: "Find items",
  description:
    "Find objectives, projects, milestones, gates, people and approaches (lines of attack on an objective, with their evidence), and get their ids. Searches names; every word must match. Without a query it lists what's there, most important first, with status, owner, health or confidence, schedule and resources. If several items match a name the user gave, ask which one they mean.",
  input: z.strictObject({
    query: z.string().trim().optional().describe("Words from the name"),
    types: z.array(z.enum(TYPES)).nonempty().optional().describe("Only these types. Leave out for all"),
    state: z
      .enum(STATES)
      .optional()
      .describe("current: not finished or archived. active: under way, blocked included. finished: completed, achieved, cancelled or abandoned. active and finished apply only to objectives and projects. Default: any with a query, otherwise current"),
    priority: z.enum(PRIORITIES).optional().describe("Only objectives and projects with this priority"),
    ownerId: z.string().optional().describe("Only objectives and projects this person owns"),
    ...paging(25),
  }),
  run: (session, { query = "", types = [...TYPES], state = query === "" ? "current" : "any", priority, ownerId, ...paged }) => {
    const { snapshot, db } = session;
    checkFilter(db, ownerId, ["Person"], { hasArchived: true });
    const { rows, describe } = describer(session);
    const facts = new Map(snapshot.workItems.map((item) => [item.id, item]));
    const isWorkOnly = state === "active" || state === "finished" || priority !== undefined || ownerId !== undefined;

    const isWanted = (entry: SearchEntry): boolean => {
      const type = entry.type.toLowerCase() as ItemType;
      if (!types.includes(type)) return false;
      if (entry.isArchived) return (state === "archived" || state === "any") && priority === undefined && ownerId === undefined;
      if (type !== "objective" && type !== "project") return state !== "archived" && !isWorkOnly;
      const item = facts.get(idOfEntry(entry));
      return item !== undefined && matchesState(state)(item) && (priority === undefined || item.priority === priority) && (ownerId === undefined || item.ownerId === ownerId);
    };

    const entries = getSearchIndex(db).filter(isWanted);
    // Without a query, the order is the lists' own: most important first, then milestones, gates and people by name.
    const order = new Map([...rows.objectives, ...rows.projects].map((row, index) => [row.id, index]));
    const typeOrder = (entry: SearchEntry) => TYPES.indexOf(entry.type.toLowerCase() as ItemType);
    const found =
      query === ""
        ? entries.sort((a, b) => Number(a.isArchived) - Number(b.isArchived) || typeOrder(a) - typeOrder(b) || (order.get(idOfEntry(a)) ?? 0) - (order.get(idOfEntry(b)) ?? 0) || a.name.localeCompare(b.name))
        : searchEntries(entries, query, entries.length);

    const items = found.map((entry) => {
      const type = entry.type.toLowerCase() as ItemType;
      return { type, id: idOfEntry(entry), name: entry.name, ...(entry.isArchived ? { isArchived: true } : describe(type, idOfEntry(entry))) };
    });
    const approaches = types.includes("approach") && !isWorkOnly && state !== "archived" ? approachItems(session, query.toLowerCase().split(/\s+/).filter(Boolean), state) : [];
    const all = [...items, ...approaches];
    const isFiltered = isWorkOnly || state !== "any" || types.length < TYPES.length;
    return {
      state,
      ...(ownerId === undefined ? {} : { owner: personNameOf(snapshot, ownerId) }),
      ...page(all, paged),
      ...(all.length === 0 && query !== "" ? { note: nothingFound(isFiltered) } : {}),
    };
  },
});
