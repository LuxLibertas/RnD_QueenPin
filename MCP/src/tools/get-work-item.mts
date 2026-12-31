// One objective or project: what its page shows, a section at a time.
import { z } from "zod";
import { buildAttention, waitingReasons } from "@/domain/attention";
import { analyseDependencies, knockOnFor } from "@/domain/dependencies";
import { openEvents } from "@/domain/next-event";
import { objectiveProgress } from "@/domain/objective-progress";
import { workItemResources } from "@/domain/resource-summary";
import { schedulePosition } from "@/domain/schedule-position";
import { nextDaysWindow } from "@/domain/utilisation";
import { diffHistory, type VersionDiff } from "@/domain/version-diff";
import { getObjectiveDetail, getProjectDetail, type ObjectiveDetail, type ProjectDetail } from "@/server/queries/details";
import { loadCurrentCriteria } from "@/server/queries/portfolio";
import { formatMeasure } from "@/ui/format";
import { HYPOTHESIS_LABELS, IMPORTANCE_LABELS, PRIORITY_LABELS, STATUS_LABELS } from "@/ui/labels";
import { limited, readTool, revisionFor, unknownId, visibleHistory, type Session } from "./shared.mts";
import { allocationView, criterionView, decisionView, dependencyViews, evidenceView, flagsOn, gateView, historyView, localTime, milestoneView, ratingView, rebaselineView, refView, resourcesView, riskView, scheduleView } from "./views.mts";

const SECTIONS = ["progress", "approaches", "milestones_and_gates", "team", "risks", "decisions", "evidence", "dependencies", "versions", "history"] as const;
type Section = (typeof SECTIONS)[number];
type Detail = ObjectiveDetail | ProjectDetail;

const isObjective = (detail: Detail): detail is ObjectiveDetail => detail.ref.kind === "objective";

function versionChanges(diff: VersionDiff) {
  const measure = (value: number | null, unit: string) => (value === null ? "None" : formatMeasure(value, unit));
  return {
    text: diff.textChanges.map((change) => ({ field: { description: "Description", rationale: "Rationale", targetOutcome: "Target outcome" }[change.field], before: change.before, after: change.after })),
    criteriaAdded: diff.addedCriteria.map((criterion) => criterion.metric),
    criteriaRemoved: diff.removedCriteria.map((criterion) => criterion.metric),
    criteriaChanged: diff.changedCriteria.map((change) => ({
      metric: change.metric,
      ...(change.previousMetric === null ? {} : { previousName: change.previousMetric }),
      ...(change.baseline === null ? {} : { baseline: { before: measure(change.baseline.before, change.previousUnit), after: measure(change.baseline.after, change.unit) } }),
      ...(change.target === null ? {} : { target: { before: measure(change.target.before, change.previousUnit), after: measure(change.target.after, change.unit) } }),
    })),
    targetMoved: diff.targetMoved,
  };
}

function objectiveFacts(detail: ObjectiveDetail) {
  const current = detail.versions.at(-1);
  return {
    targetDate: detail.targetDate,
    reviewDate: detail.reviewDate,
    version: current?.versionNo ?? null,
    description: current?.description ?? "",
    rationale: current?.rationale ?? "",
    targetOutcome: current?.targetOutcome ?? "",
    projects: detail.projects.map((project) => ({ ...refView(project), status: STATUS_LABELS[project.status], ...(project.isArchived ? { isArchived: true } : {}) })),
  };
}

function projectFacts(detail: ProjectDetail) {
  return {
    description: detail.description,
    deliverables: detail.deliverables,
    dates: {
      baseline: { start: detail.baselineStartDate, end: detail.baselineEndDate },
      forecast: { start: detail.forecastStartDate, end: detail.forecastEndDate },
      actual: { start: detail.actualStartDate, end: detail.actualEndDate },
    },
    objectives: detail.objectives.map((objective) => ({ ...refView(objective), ...(objective.isArchived ? { isArchived: true } : {}) })),
  };
}

const activePeople = ({ snapshot }: Session) => new Set(snapshot.people.map((person) => person.id));

/** The builders run only for the sections asked for, and the summary counts the rest. */
function sectionsOf(session: Session, detail: Detail, limit: number): Record<Section, { count: number; build: () => object }> {
  const { db, snapshot, today } = session;
  const { ref } = detail;
  const cut = <T,>(items: readonly T[]) => limited(items, limit, "Raise the limit to see more.");
  const criteria = isObjective(detail) ? objectiveProgress(loadCurrentCriteria(db)[ref.id] ?? []).criteria : [];
  const milestones = detail.milestones.filter((row) => !row.isArchived);
  const gates = detail.gates.filter((row) => !row.isArchived);
  const archivedEvents = [...detail.milestones, ...detail.gates].filter((row) => row.isArchived).map(({ id, name }) => ({ id, name }));
  const history = visibleHistory(session, detail.changes);
  const active = activePeople(session);
  const when = (row: { personId: string; startDate: string; endDate: string | null }) =>
    !active.has(row.personId) ? "Archived person, so not counted" : row.startDate > today ? "Future" : row.endDate !== null && row.endDate < today ? "Past" : "Now";

  return {
    progress: {
      count: isObjective(detail) ? criteria.length : detail.signals.length,
      build: () => ({
        ...(isObjective(detail) ? { successCriteria: criteria.map(criterionView) } : {}),
        [isObjective(detail) ? "confidenceOverTime" : "healthOverTime"]: cut(detail.signals.map((signal) => ratingView(ref.kind, signal))),
      }),
    },
    approaches: {
      count: detail.hypotheses.length,
      build: () =>
        isObjective(detail)
          ? detail.hypotheses.map((row) => ({ id: row.id, statement: row.statement, status: HYPOTHESIS_LABELS[row.status], reason: row.statusReason, testedByProjects: row.projects, testedAtGates: row.gates }))
          : detail.hypotheses.map((row) => ({ id: row.id, statement: row.statement, status: HYPOTHESIS_LABELS[row.status], objectiveId: row.objectiveId })),
    },
    milestones_and_gates: {
      count: milestones.length + gates.length,
      build: () => ({
        milestones: cut(milestones.map((row) => ({ ...milestoneView(row, today), owner: row.ownerName }))),
        gates: cut(gates.map((row) => ({ ...gateView(row, today), decisionOwner: row.decisionOwnerName }))),
        ...(archivedEvents.length === 0 ? {} : { archived: archivedEvents }),
      }),
    },
    team: {
      count: detail.allocations.length,
      build: () => ({
        allocations: cut(detail.allocations.map((row) => ({ ...allocationView(session, row), when: when(row) }))),
        requirements: detail.requiredMfteRows.map((row) => ({ needs: session.capacity(row.mfte), skill: row.skillName, from: row.startDate, to: row.endDate })),
      }),
    },
    risks: { count: detail.risks.length, build: () => cut(detail.risks.map((risk) => ({ ...riskView(session, risk), ...revisionFor(session, "risk", risk.id) }))) },
    decisions: { count: detail.decisions.length, build: () => cut(detail.decisions.map(decisionView)) },
    evidence: { count: detail.evidence.length, build: () => cut(detail.evidence.map((row) => ({ ...evidenceView(row), supports: row.supports, ...revisionFor(session, "evidence", row.id) }))) },
    dependencies: {
      count: detail.dependencies.length,
      build: () => ({
        links: dependencyViews(session, detail.dependencies),
        warnings: waitingReasons(knockOnFor(analyseDependencies(snapshot, today), { kind: "workItem", id: ref.id })),
      }),
    },
    versions: {
      count: isObjective(detail) ? detail.versions.length : detail.rebaselines.length,
      build: () => {
        if (!isObjective(detail)) return { baselineChanges: detail.rebaselines.map(rebaselineView) };
        const diffs = new Map(diffHistory(detail.versions).map((diff) => [diff.toVersion, diff]));
        return cut(
          [...detail.versions].reverse().map((version) => {
            const diff = diffs.get(version.versionNo);
            return { version: version.versionNo, from: localTime(version.createdAt), reason: version.reason, ...(diff === undefined ? { note: "The first version" } : { changes: versionChanges(diff) }) };
          }),
        );
      },
    },
    history: { count: history.length, build: () => limited(history.map(historyView), limit, `Use get_changes with itemId "${ref.id}" for more.`) },
  };
}

export const getWorkItem = readTool({
  name: "get_work_item",
  title: "One objective or project",
  description:
    'Everything about one objective or project. Without "sections" you get a summary: purpose, owner, dates, rating, schedule position, resources, flags, next event, and how many records each section holds. Ask for sections by name for the detail. "versions" shows how an objective\'s aims or a project\'s baseline changed, and why.',
  input: z.strictObject({
    id: z.string().describe("From find_items or another tool"),
    sections: z.array(z.enum(SECTIONS)).optional().describe("Sections to include in full"),
    limit: z.int().min(1).max(100).default(20).describe("Most records in each section"),
  }),
  withheld: "costs, budgets, over-budget flags and history about them are left out.",
  run: (session, { id, sections = [], limit }) => {
    const { db, snapshot, settings, today } = session;
    const detail: Detail | null = getObjectiveDetail(db, id) ?? getProjectDetail(db, id);
    if (detail === null) throw unknownId(db, id, "objective or project");

    const milestones = detail.milestones.filter((row) => !row.isArchived);
    const gates = detail.gates.filter((row) => !row.isArchived);
    const next = openEvents(milestones, gates, today)[0];
    // Worked out here, so an archived item, which the snapshot leaves out, still has its figures. The app's own item page
    // counts archived people too, unlike its lists, dashboard and flags. This follows the majority, so answers agree.
    const active = activePeople(session);
    const resources = workItemResources(
      detail.allocations.filter((row) => active.has(row.personId)).map((row) => ({ personId: row.personId, start: row.startDate, end: row.endDate, mfte: row.mfte })),
      detail.requiredMfteRows.map((row) => ({ start: row.startDate, end: row.endDate, mfte: row.mfte, skillId: row.skillName })),
      nextDaysWindow(today, settings.utilisationWindowDays),
    );
    const built = sectionsOf(session, detail, limit);
    return {
      ...refView(detail.ref),
      ...revisionFor(session, detail.ref.kind, id),
      status: STATUS_LABELS[detail.ref.status],
      ...(detail.archivedAt === null ? {} : { archivedOn: localTime(detail.archivedAt) }),
      priority: PRIORITY_LABELS[detail.priority],
      importance: IMPORTANCE_LABELS[detail.strategicImportance],
      isCritical: detail.isCritical,
      owner: detail.ownerId === null ? null : { id: detail.ownerId, name: detail.ownerName },
      [detail.ref.kind === "objective" ? "confidence" : "health"]: ratingView(detail.ref.kind, detail.signals[0] ?? null),
      ...(isObjective(detail) ? objectiveFacts(detail) : { ...projectFacts(detail), schedule: scheduleView(schedulePosition(detail, milestones, today)) }),
      resources: resourcesView(session, resources),
      nextEvent: next === undefined ? null : { type: next.kind, id: next.id, name: next.name, date: next.date, isOverdue: next.isOverdue },
      flags: flagsOn(buildAttention(snapshot, today, settings), [`workItem:${id}`, `stale:${id}`]),
      recordsInEachSection: Object.fromEntries(SECTIONS.map((name) => [name, built[name].count])),
      ...Object.fromEntries(sections.map((name) => [name, built[name].build()])),
    };
  },
});
