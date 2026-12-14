// The read model every screen computes from: plain facts loaded once, and derived rows built from them.
import { countApproaches, type ApproachCounts, type ApproachFacts } from "./approach-evidence";
import { daysBetween, type CalendarDate } from "./calendar-date";
import type { DependencyFacts } from "./dependencies";
import type { MoneyFacts } from "./finance";
import { ageInDays, isStale } from "./freshness";
import type { ConditionFacts, GateDates } from "./gate-status";
import type { MilestoneDates } from "./milestone-status";
import { openEvents, type PortfolioEvent } from "./next-event";
import { objectiveProgress, type CriterionFacts, type ObjectiveProgress } from "./objective-progress";
import { workItemResources, type RequirementRange, type WorkItemResources } from "./resource-summary";
import type { RiskFacts } from "./risks";
import { schedulePosition, type SchedulePosition } from "./schedule-position";
import type { AppSettings } from "./settings";
import { nextDaysWindow, personLoad, type MfteRange, type PersonLoad, type UnavailabilityRange } from "./utilisation";
import type { ConfidenceRating, HealthRating, ObjectiveStatus, Priority, ProjectStatus, StrategicImportance } from "./vocabulary";

export interface PersonFacts {
  id: string;
  name: string;
  role: string;
  capacityMfte: number;
}

interface WorkItemBase {
  id: string;
  name: string;
  ownerId: string | null;
  priority: Priority;
  strategicImportance: StrategicImportance;
  isCritical: boolean;
  createdAt: string;
  lastUpdatedAt: string | null;
}

export interface ObjectiveFacts extends WorkItemBase {
  kind: "objective";
  status: ObjectiveStatus;
  targetDate: CalendarDate | null;
  reviewDate: CalendarDate | null;
}

export interface ProjectFacts extends WorkItemBase {
  kind: "project";
  status: ProjectStatus;
  baselineStartDate: CalendarDate | null;
  baselineEndDate: CalendarDate | null;
  forecastStartDate: CalendarDate | null;
  forecastEndDate: CalendarDate | null;
  actualStartDate: CalendarDate | null;
  actualEndDate: CalendarDate | null;
}

export type WorkItemFacts = ObjectiveFacts | ProjectFacts;

export interface MilestoneFacts extends MilestoneDates {
  id: string;
  workItemId: string;
  name: string;
  ownerId: string | null;
  isCritical: boolean;
}

export interface GateFacts extends GateDates {
  id: string;
  workItemId: string;
  name: string;
  decisionOwnerId: string | null;
  conditions: readonly ConditionFacts[];
  linkedMilestoneIds: readonly string[];
}

export interface SignalFacts {
  workItemId: string;
  rating: HealthRating | ConfidenceRating;
  note: string;
  signalOn: CalendarDate;
  createdAt: string;
}

export interface PortfolioSnapshot {
  people: readonly PersonFacts[];
  workItems: readonly WorkItemFacts[];
  milestones: readonly MilestoneFacts[];
  gates: readonly GateFacts[];
  signals: readonly SignalFacts[];
  /** Current-version criteria per objective. */
  criteria: Readonly<Record<string, readonly CriterionFacts[]>>;
  projectObjectiveLinks: readonly { projectId: string; objectiveId: string }[];
  /** Archived people aren't on the team, but work can still name them as its owner. */
  archivedPeopleNames: Readonly<Record<string, string>>;
  risks: readonly RiskFacts[];
  dependencies: readonly DependencyFacts[];
  personSkills: readonly { personId: string; skillId: string }[];
  /** Skills work needs, from its required skills and any skill-specific requirement. */
  requiredSkills: readonly { workItemId: string; skillId: string; skillName: string }[];
  approaches: readonly ApproachFacts[];
  /** Real plan only: a what-if scenario isn't the plan. */
  allocations: readonly (MfteRange & { personId: string; workItemId: string })[];
  unavailability: readonly (UnavailabilityRange & { personId: string })[];
  requirements: readonly (RequirementRange & { workItemId: string })[];
  /** Cost lines, rates, recorded actuals and budgets. People cost comes from `allocations` above. */
  money: MoneyFacts;
}

/** A person's name for display. Null means nobody is set, not that they've left. */
export function personNameOf(snapshot: Pick<PortfolioSnapshot, "people" | "archivedPeopleNames">, personId: string | null): string | null {
  if (personId === null) return null;
  const active = snapshot.people.find((person) => person.id === personId);
  if (active) return active.name;
  const archived = snapshot.archivedPeopleNames[personId];
  return archived === undefined ? null : `${archived} (archived)`;
}

const FINISHED_STATUSES: ReadonlySet<string> = new Set<ObjectiveStatus | ProjectStatus>(["achieved", "abandoned", "completed", "cancelled"]);

/** Current work: not finished or stopped, and so part of "what are we working on". */
export function isCurrentWork(item: Pick<WorkItemFacts, "status">): boolean {
  return !FINISHED_STATUSES.has(item.status);
}

/** The "active" figures on the dashboard: work actually under way, which includes work that's blocked. */
export function isActiveWork(item: Pick<WorkItemFacts, "kind" | "status">): boolean {
  return item.status === "active" || (item.kind === "project" && item.status === "blocked");
}

/**
 * False when an event's parent has finished or stopped, so its open dates are no longer anything to act on.
 * Archived parents never reach the snapshot, and their events go with them.
 */
export function isOnCurrentWork(snapshot: Pick<PortfolioSnapshot, "workItems">, event: { workItemId: string }): boolean {
  const parent = snapshot.workItems.find((item) => item.id === event.workItemId);
  return parent === undefined || isCurrentWork(parent);
}

/** What counts towards a person's load. Time still booked on work that has finished or stopped isn't being spent. */
export function allocationsOnCurrentWork(snapshot: Pick<PortfolioSnapshot, "allocations" | "workItems">): PortfolioSnapshot["allocations"] {
  return snapshot.allocations.filter((allocation) => isOnCurrentWork(snapshot, allocation));
}

export function latestSignal(signals: readonly SignalFacts[], workItemId: string): SignalFacts | null {
  return signals
    .filter((signal) => signal.workItemId === workItemId)
    .reduce<SignalFacts | null>((latest, signal) => {
      if (latest === null) return signal;
      const isNewer = signal.signalOn.localeCompare(latest.signalOn) || signal.createdAt.localeCompare(latest.createdAt);
      return isNewer > 0 ? signal : latest;
    }, null);
}

export type RowProgress =
  | { kind: "project"; health: SignalFacts | null; healthAgeDays: number | null; schedule: SchedulePosition }
  | { kind: "objective"; confidence: SignalFacts | null; confidenceAgeDays: number | null; progress: ObjectiveProgress; approaches: ApproachCounts };

export interface PortfolioRow {
  id: string;
  kind: WorkItemFacts["kind"];
  name: string;
  ownerName: string | null;
  status: WorkItemFacts["status"];
  priority: Priority;
  strategicImportance: StrategicImportance;
  isCritical: boolean;
  progress: RowProgress;
  nextEvent: PortfolioEvent | null;
  /** The linked project a next event comes from, when the objective has none of its own. */
  nextEventVia: string | null;
  targetDate: CalendarDate | null;
  resources: WorkItemResources;
  lastUpdatedAt: string | null;
  ageDays: number | null;
  isStale: boolean;
}

const PRIORITY_ORDER: Readonly<Record<Priority, number>> = { critical: 0, high: 1, medium: 2, low: 3 };
const IMPORTANCE_ORDER: Readonly<Record<StrategicImportance, number>> = { high: 0, medium: 1, low: 2 };

function compareRows(a: PortfolioRow, b: PortfolioRow): number {
  return (
    PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] ||
    IMPORTANCE_ORDER[a.strategicImportance] - IMPORTANCE_ORDER[b.strategicImportance] ||
    a.name.localeCompare(b.name)
  );
}

function rowProgress(item: WorkItemFacts, snapshot: PortfolioSnapshot, today: CalendarDate): RowProgress {
  const signal = latestSignal(snapshot.signals, item.id);
  const signalAge = signal === null ? null : daysBetween(signal.signalOn, today);
  if (item.kind === "project") {
    const milestones = snapshot.milestones.filter((milestone) => milestone.workItemId === item.id);
    return { kind: "project", health: signal, healthAgeDays: signalAge, schedule: schedulePosition(item, milestones, today) };
  }
  return { kind: "objective", confidence: signal, confidenceAgeDays: signalAge, progress: objectiveProgress(snapshot.criteria[item.id] ?? []), approaches: countApproaches(snapshot.approaches, item.id) };
}

/**
 * An item's own next event comes first. An objective with none falls back to its current linked projects,
 * so one served entirely through projects doesn't read as having nothing coming.
 */
function nextEventFor(item: WorkItemFacts, snapshot: PortfolioSnapshot, events: readonly PortfolioEvent[]): { event: PortfolioEvent | null; via: string | null } {
  const own = events.find((event) => event.workItemId === item.id) ?? null;
  if (own !== null || item.kind === "project") return { event: own, via: null };

  const linkedIds = new Set(snapshot.projectObjectiveLinks.filter((link) => link.objectiveId === item.id).map((link) => link.projectId));
  const linked = snapshot.workItems.filter((candidate) => linkedIds.has(candidate.id) && isCurrentWork(candidate));
  const event = events.find((candidate) => linked.some((project) => project.id === candidate.workItemId)) ?? null;
  return { event, via: event === null ? null : (linked.find((project) => project.id === event.workItemId)?.name ?? null) };
}

export function portfolioRow(item: WorkItemFacts, snapshot: PortfolioSnapshot, today: CalendarDate, settings: AppSettings, events: readonly PortfolioEvent[]): PortfolioRow {
  const window = nextDaysWindow(today, settings.utilisationWindowDays);
  const next = nextEventFor(item, snapshot, events);
  return {
    id: item.id,
    kind: item.kind,
    name: item.name,
    ownerName: personNameOf(snapshot, item.ownerId),
    status: item.status,
    priority: item.priority,
    strategicImportance: item.strategicImportance,
    isCritical: item.isCritical,
    progress: rowProgress(item, snapshot, today),
    nextEvent: next.event,
    nextEventVia: next.via,
    targetDate: item.kind === "project" ? (item.forecastEndDate ?? item.baselineEndDate) : (item.targetDate ?? item.reviewDate),
    resources: workItemResources(
      snapshot.allocations.filter((allocation) => allocation.workItemId === item.id),
      snapshot.requirements.filter((requirement) => requirement.workItemId === item.id),
      window,
    ),
    lastUpdatedAt: item.lastUpdatedAt,
    ageDays: ageInDays(item.lastUpdatedAt, today),
    isStale: isStale(item.lastUpdatedAt, today, settings.staleAfterDays),
  };
}

export interface PortfolioRows {
  objectives: PortfolioRow[];
  projects: PortfolioRow[];
}

/** Rows most important first, with objectives and projects kept apart. Current work unless told otherwise. */
export function buildPortfolioRows(
  snapshot: PortfolioSnapshot,
  today: CalendarDate,
  settings: AppSettings,
  include: (item: WorkItemFacts) => boolean = isCurrentWork,
): PortfolioRows {
  const events = openEvents(snapshot.milestones, snapshot.gates, today);
  const rows = snapshot.workItems.filter(include).map((item) => portfolioRow(item, snapshot, today, settings, events));
  return {
    objectives: rows.filter((row) => row.kind === "objective").sort(compareRows),
    projects: rows.filter((row) => row.kind === "project").sort(compareRows),
  };
}

export function personLoads(snapshot: PortfolioSnapshot, today: CalendarDate, settings: AppSettings): Map<string, PersonLoad> {
  const window = nextDaysWindow(today, settings.utilisationWindowDays);
  const counted = allocationsOnCurrentWork(snapshot);
  return new Map(
    snapshot.people.map((person) => [
      person.id,
      personLoad(
        person.capacityMfte,
        counted.filter((allocation) => allocation.personId === person.id),
        snapshot.unavailability.filter((range) => range.personId === person.id),
        window,
      ),
    ]),
  );
}
