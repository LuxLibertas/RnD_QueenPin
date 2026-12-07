// The timeline as a design structure matrix (ADR 0009): the same rows and links, arranged so structure shows.
import { daysBetween, type CalendarDate } from "./calendar-date";
import type { DependencyEnd, LinkFacts, LinkState } from "./dependencies";
import type { TimelineMarker, TimelineRow } from "./timeline";

export type DsmOrder = "plan" | "date" | "flow";

export const DSM_ORDERS: readonly DsmOrder[] = ["plan", "date", "flow"];

export interface DsmElement {
  /** `workItem:<id>` or `milestone:<id>`, the same key the dependency analysis uses. */
  key: string;
  end: DependencyEnd;
  kind: "objective" | "project" | "milestone";
  name: string;
  /** The work item it belongs to: itself, or a milestone's parent. */
  groupId: string;
  isChild: boolean;
  start: CalendarDate | null;
  finish: CalendarDate | null;
  isOpenEnded: boolean;
  /** What its strip shows: a work item's gates and critical milestones, or the milestone itself. */
  markers: readonly TimelineMarker[];
  /** Milestones with dates, which expanding it would show. */
  childCount: number;
  isExpanded: boolean;
  /** Links between it and its own milestones while it's collapsed, which can't be drawn off the diagonal. */
  internalLinks: number;
  /** 0 for what waits on nothing on show, otherwise one more than the deepest thing it waits on. */
  level: number;
  /** Shared by elements that wait on each other, however indirectly. Null for anything not in a loop. */
  coupledGroup: number | null;
}

export interface DsmCell {
  /** The index of the element that waits. */
  row: number;
  /** The index of the element it waits on. */
  col: number;
  links: readonly LinkFacts[];
  /** The most serious state among its links. */
  state: LinkState;
}

export interface DsmSummary {
  links: number;
  knockOns: number;
  stopped: number;
  /** Links above the diagonal: something waits on what comes after it in this arrangement. */
  againstOrder: number;
  /** Links between different work items. */
  crossWork: number;
  coupledGroups: number;
  /** Stages in the longest chain of waiting, a loop counting as one: the levels of the flow order. 0 when nothing is linked. */
  stages: number;
  /** The element the most others wait on directly. Null unless something is waited on by two or more. */
  mostWaitedOn: { key: string; name: string; count: number } | null;
}

export interface DsmModel {
  elements: readonly DsmElement[];
  cells: readonly DsmCell[];
  window: { start: CalendarDate; end: CalendarDate };
  summary: DsmSummary;
}

export interface DsmInput {
  rows: readonly TimelineRow[];
  links: readonly LinkFacts[];
  /** Every milestone's work item, so a milestone without a row of its own can roll up to its parent's. */
  milestoneParents: ReadonlyMap<string, string>;
  expanded: ReadonlySet<string>;
  order: DsmOrder;
  onlyLinked: boolean;
  today: CalendarDate;
}

export function endKey(end: DependencyEnd): string {
  return `${end.kind}:${end.id}`;
}

export function cellKey(row: number, col: number): string {
  return `${row}:${col}`;
}

const SEVERITY: Readonly<Record<LinkState, number>> = { met: 0, pending: 1, knock_on: 2, stopped: 3 };

export function worstState(links: readonly LinkFacts[]): LinkState {
  return links.reduce<LinkState>((worst, link) => (SEVERITY[link.state] > SEVERITY[worst] ? link.state : worst), "met");
}

/** The element that stands for an end: its own, or for a milestone without one, its work item's. Null if neither is on show. */
export function resolveEnd(present: ReadonlySet<string>, milestoneParents: ReadonlyMap<string, string>, end: DependencyEnd): string | null {
  const key = endKey(end);
  if (present.has(key)) return key;
  if (end.kind !== "milestone") return null;
  const parent = milestoneParents.get(end.id);
  const parentKey = parent === undefined ? null : endKey({ kind: "workItem", id: parent });
  return parentKey !== null && present.has(parentKey) ? parentKey : null;
}

type Draft = Omit<DsmElement, "level" | "coupledGroup" | "internalLinks">;

function draftsFor(rows: readonly TimelineRow[], expanded: ReadonlySet<string>): Draft[] {
  return rows.flatMap((row): Draft[] => {
    const milestones = row.markers.filter((marker) => marker.kind === "milestone");
    const isExpanded = expanded.has(row.id) && milestones.length > 0;
    const parent: Draft = {
      key: endKey({ kind: "workItem", id: row.id }),
      end: { kind: "workItem", id: row.id },
      kind: row.kind,
      name: row.name,
      groupId: row.id,
      isChild: false,
      start: row.barStart,
      finish: row.barEnd,
      isOpenEnded: row.isOpenEnded,
      markers: row.markers.filter((marker) => marker.kind === "gate" || marker.isCritical),
      childCount: milestones.length,
      isExpanded,
    };
    if (!isExpanded) return [parent];
    return [
      parent,
      ...milestones.map(
        (marker): Draft => ({
          key: endKey({ kind: "milestone", id: marker.id }),
          end: { kind: "milestone", id: marker.id },
          kind: "milestone",
          name: marker.name,
          groupId: row.id,
          isChild: true,
          start: marker.date,
          finish: marker.date,
          isOpenEnded: false,
          markers: [marker],
          childCount: 0,
          isExpanded: false,
        }),
      ),
    ];
  });
}

interface Edge {
  receiver: string;
  provider: string;
  link: LinkFacts;
}

/** Strongly connected components, by Tarjan's algorithm. Each node maps to its component's number. */
function components(nodes: readonly string[], providersOf: ReadonlyMap<string, readonly string[]>): Map<string, number> {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const result = new Map<string, number>();
  let counter = 0;
  let component = 0;

  const visit = (node: string) => {
    index.set(node, counter);
    low.set(node, counter);
    counter += 1;
    stack.push(node);
    onStack.add(node);
    for (const next of providersOf.get(node) ?? []) {
      if (!index.has(next)) {
        visit(next);
        low.set(node, Math.min(low.get(node) as number, low.get(next) as number));
      } else if (onStack.has(next)) {
        low.set(node, Math.min(low.get(node) as number, index.get(next) as number));
      }
    }
    if (low.get(node) === index.get(node)) {
      let member: string | undefined;
      do {
        member = stack.pop() as string;
        onStack.delete(member);
        result.set(member, component);
      } while (member !== node);
      component += 1;
    }
  };

  for (const node of nodes) if (!index.has(node)) visit(node);
  return result;
}

/** The date an element is sorted by: when it starts, or failing that when it ends. Undated sorts last. */
function sortDate(element: Pick<DsmElement, "start" | "finish">): string {
  return element.start ?? element.finish ?? "9999-12-31";
}

function byDateThenName(a: Pick<DsmElement, "start" | "finish" | "name">, b: Pick<DsmElement, "start" | "finish" | "name">): number {
  return sortDate(a).localeCompare(sortDate(b)) || a.name.localeCompare(b.name);
}

/**
 * The matrix for what's on the timeline. A link appears in the row of what waits and the column of what it waits on.
 * A milestone without a row of its own counts as its work item, so a collapsed item stands for everything in it.
 * Links whose ends aren't on show are left out, as on the Gantt.
 */
export function buildDsm(input: DsmInput): DsmModel {
  const drafts = draftsFor(input.rows, input.expanded);
  const present = new Set(drafts.map((draft) => draft.key));

  const resolve = (end: DependencyEnd) => resolveEnd(present, input.milestoneParents, end);

  const edges: Edge[] = [];
  const internal = new Map<string, number>();
  for (const link of input.links) {
    const receiver = resolve(link.blocked);
    const provider = resolve(link.blocker);
    if (receiver === null || provider === null) continue;
    if (receiver === provider) internal.set(receiver, (internal.get(receiver) ?? 0) + 1);
    else edges.push({ receiver, provider, link });
  }

  const linked = new Set(edges.flatMap((edge) => [edge.receiver, edge.provider]));
  const keptGroups = new Set(drafts.filter((draft) => linked.has(draft.key)).map((draft) => draft.groupId));
  const kept = input.onlyLinked ? drafts.filter((draft) => linked.has(draft.key) || (!draft.isChild && keptGroups.has(draft.groupId))) : drafts;

  const providersOf = new Map<string, string[]>();
  for (const edge of edges) providersOf.set(edge.receiver, [...(providersOf.get(edge.receiver) ?? []), edge.provider]);
  const nodes = kept.map((draft) => draft.key);
  const componentOf = components(nodes, providersOf);
  const componentSize = new Map<number, number>();
  for (const component of componentOf.values()) componentSize.set(component, (componentSize.get(component) ?? 0) + 1);

  // Level on the graph of components, so a loop shares one level and nothing recurses forever.
  const levelMemo = new Map<number, number>();
  const membersOf = new Map<number, string[]>();
  for (const [node, component] of componentOf) membersOf.set(component, [...(membersOf.get(component) ?? []), node]);
  const levelOf = (component: number): number => {
    const known = levelMemo.get(component);
    if (known !== undefined) return known;
    let level = 0;
    for (const member of membersOf.get(component) ?? []) {
      for (const provider of providersOf.get(member) ?? []) {
        const providerComponent = componentOf.get(provider);
        if (providerComponent !== undefined && providerComponent !== component) level = Math.max(level, levelOf(providerComponent) + 1);
      }
    }
    levelMemo.set(component, level);
    return level;
  };

  // Loops numbered in the order they're first met, so the labels read 1, 2, 3 down the page.
  const coupledNumbers = new Map<number, number>();
  const unordered: DsmElement[] = kept.map((draft) => {
    const component = componentOf.get(draft.key) as number;
    const isCoupled = (componentSize.get(component) ?? 0) > 1;
    return { ...draft, internalLinks: internal.get(draft.key) ?? 0, level: levelOf(component), coupledGroup: isCoupled ? component : null };
  });

  const elements = orderElements(unordered, input.order, componentOf).map((element) => {
    if (element.coupledGroup === null) return element;
    if (!coupledNumbers.has(element.coupledGroup)) coupledNumbers.set(element.coupledGroup, coupledNumbers.size + 1);
    return { ...element, coupledGroup: coupledNumbers.get(element.coupledGroup) ?? null };
  });

  const position = new Map(elements.map((element, index) => [element.key, index]));
  const grouped = new Map<string, { row: number; col: number; links: LinkFacts[] }>();
  for (const edge of edges) {
    const row = position.get(edge.receiver);
    const col = position.get(edge.provider);
    if (row === undefined || col === undefined) continue;
    const key = cellKey(row, col);
    const cell = grouped.get(key) ?? { row, col, links: [] };
    cell.links.push(edge.link);
    grouped.set(key, cell);
  }
  const cells: DsmCell[] = [...grouped.values()].map((cell) => ({ ...cell, state: worstState(cell.links) })).sort((a, b) => a.row - b.row || a.col - b.col);

  return { elements, cells, window: timeWindow(elements, input.today), summary: summarise(elements, cells) };
}

function orderElements(elements: readonly DsmElement[], order: DsmOrder, componentOf: ReadonlyMap<string, number>): DsmElement[] {
  if (order === "plan") return [...elements];
  if (order === "date") return [...elements].sort(byDateThenName);
  // By flow: level first, so everything waits on what's above it. A loop stays together, placed by its earliest member.
  const earliest = new Map<number, string>();
  for (const element of elements) {
    const component = componentOf.get(element.key) as number;
    const date = sortDate(element);
    const current = earliest.get(component);
    if (current === undefined || date < current) earliest.set(component, date);
  }
  return [...elements].sort((a, b) => {
    const componentA = componentOf.get(a.key) as number;
    const componentB = componentOf.get(b.key) as number;
    return a.level - b.level || (earliest.get(componentA) ?? "").localeCompare(earliest.get(componentB) ?? "") || componentA - componentB || byDateThenName(a, b);
  });
}

function summarise(elements: readonly DsmElement[], cells: readonly DsmCell[]): DsmSummary {
  const links = cells.flatMap((cell) => cell.links.map((link) => ({ cell, link })));
  const waitedOn = new Map<number, number>();
  for (const cell of cells) waitedOn.set(cell.col, (waitedOn.get(cell.col) ?? 0) + 1);
  let most: DsmSummary["mostWaitedOn"] = null;
  // In column order, and only a higher count replaces: a tie goes to whichever comes first. One is no bottleneck.
  for (const [col, count] of [...waitedOn].sort(([a], [b]) => a - b)) {
    const element = elements[col];
    if (element && count > 1 && (most === null || count > most.count)) most = { key: element.key, name: element.name, count };
  }
  const isLinked = new Set(cells.flatMap((cell) => [cell.row, cell.col]));
  return {
    links: links.length,
    knockOns: links.filter(({ link }) => link.state === "knock_on").length,
    stopped: links.filter(({ link }) => link.state === "stopped").length,
    againstOrder: links.filter(({ cell }) => cell.col > cell.row).length,
    crossWork: links.filter(({ cell }) => elements[cell.row]?.groupId !== elements[cell.col]?.groupId).length,
    coupledGroups: new Set(elements.flatMap((element) => (element.coupledGroup === null ? [] : [element.coupledGroup]))).size,
    stages: isLinked.size === 0 ? 0 : Math.max(...elements.filter((_, index) => isLinked.has(index)).map((element) => element.level)) + 1,
    mostWaitedOn: most,
  };
}

/** The span every strip shares: everything on show, and today. */
export function timeWindow(elements: readonly DsmElement[], today: CalendarDate): { start: CalendarDate; end: CalendarDate } {
  const dates = [today, ...elements.flatMap((element) => [element.start, element.finish, ...element.markers.map((marker) => marker.date)])].filter((date) => date !== null);
  const start = dates.reduce((lowest, date) => (date < lowest ? date : lowest));
  const end = dates.reduce((highest, date) => (date > highest ? date : highest));
  return { start, end };
}

/** Where a date falls in the window, from 0 to 1. */
export function positionIn(window: { start: CalendarDate; end: CalendarDate }, date: CalendarDate): number {
  const span = daysBetween(window.start, window.end);
  if (span <= 0) return 0.5;
  return Math.min(1, Math.max(0, daysBetween(window.start, date) / span));
}

export interface Trace {
  /** Everything the element waits on, directly or through others. */
  upstream: ReadonlySet<string>;
  /** Everything that waits on the element, directly or through others. */
  downstream: ReadonlySet<string>;
}

function reach(start: number, next: ReadonlyMap<number, readonly number[]>, elements: readonly DsmElement[]): Set<string> {
  const seen = new Set<number>();
  const stack = [...(next.get(start) ?? [])];
  while (stack.length > 0) {
    const current = stack.pop() as number;
    if (seen.has(current) || current === start) continue;
    seen.add(current);
    stack.push(...(next.get(current) ?? []));
  }
  return new Set([...seen].map((index) => elements[index]?.key).filter((key) => key !== undefined));
}

/** What an element waits on and what waits on it, through chains, among what's on show. */
export function traceFrom(model: Pick<DsmModel, "elements" | "cells">, key: string): Trace {
  const start = model.elements.findIndex((element) => element.key === key);
  if (start < 0) return { upstream: new Set(), downstream: new Set() };
  const providers = new Map<number, number[]>();
  const receivers = new Map<number, number[]>();
  for (const cell of model.cells) {
    providers.set(cell.row, [...(providers.get(cell.row) ?? []), cell.col]);
    receivers.set(cell.col, [...(receivers.get(cell.col) ?? []), cell.row]);
  }
  return { upstream: reach(start, providers, model.elements), downstream: reach(start, receivers, model.elements) };
}

/**
 * How much later each element on show would land, from a ripple's effects. An effect on a milestone without a row
 * counts for its work item, which takes the largest delay among its parts. The slipped element itself is left out.
 */
export function rippleOnShow(elements: readonly Pick<DsmElement, "key">[], milestoneParents: ReadonlyMap<string, string>, effects: readonly { end: DependencyEnd; days: number }[], slippedKey: string): Map<string, number> {
  const present = new Set(elements.map((element) => element.key));
  const days = new Map<string, number>();
  for (const effect of effects) {
    const key = resolveEnd(present, milestoneParents, effect.end);
    if (key !== null && key !== slippedKey) days.set(key, Math.max(days.get(key) ?? 0, effect.days));
  }
  return days;
}

/** Whether a cell's links lie on a chain through the selected element, upstream or downstream. */
export function isOnTrace(rowKey: string, colKey: string, selectedKey: string, trace: Trace): boolean {
  const feedsSelected = (rowKey === selectedKey || trace.upstream.has(rowKey)) && trace.upstream.has(colKey);
  const waitsOnSelected = trace.downstream.has(rowKey) && (colKey === selectedKey || trace.downstream.has(colKey));
  return feedsSelected || waitsOnSelected;
}
