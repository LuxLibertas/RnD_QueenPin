import { asc, eq, isNull, max } from "drizzle-orm";
import type { ConditionStatus, ConfidenceRating, GateOutcome, HealthRating, MilestoneStatus, ObjectiveStatus, Priority, ProjectStatus, StrategicImportance } from "@/domain/vocabulary";
import type { CriterionFacts } from "@/domain/objective-progress";
import type { GateFacts, MilestoneFacts, PortfolioSnapshot, SignalFacts, WorkItemFacts } from "@/domain/portfolio";
import type { Db } from "@/server/db/client";
import {
  allocation,
  changeEvent,
  criterionMeasurement,
  criterionVersion,
  gate,
  gateCondition,
  gateDecision,
  milestone,
  milestoneGate,
  objective,
  objectiveVersion,
  person,
  progressSignal,
  project,
  projectObjective,
  requirement,
  unavailability,
  workItem,
} from "@/server/db/schema";

/**
 * Loads the active portfolio once, for the pure functions in src/domain to work from. Data volume is small.
 * Archived items drop out here, along with anything under them and any allocations to them: they're hidden from
 * active views, so an invisible item mustn't move a visible number. Their history stays in the database.
 */
export function getPortfolioSnapshot(db: Db): PortfolioSnapshot {
  const lastUpdates = new Map(
    db
      .select({ workItemId: changeEvent.workItemId, latest: max(changeEvent.occurredAt) })
      .from(changeEvent)
      .where(eq(changeEvent.isSignificant, 1))
      .groupBy(changeEvent.workItemId)
      .all()
      .map((row) => [row.workItemId, row.latest]),
  );

  const objectives = db
    .select({ item: workItem, detail: objective })
    .from(workItem)
    .innerJoin(objective, eq(objective.workItemId, workItem.id))
    .where(isNull(workItem.archivedAt))
    .all();
  const projects = db
    .select({ item: workItem, detail: project })
    .from(workItem)
    .innerJoin(project, eq(project.workItemId, workItem.id))
    .where(isNull(workItem.archivedAt))
    .all();

  const common = (item: (typeof workItem)["$inferSelect"]) => ({
    id: item.id,
    name: item.name,
    ownerId: item.ownerId,
    priority: item.priority as Priority,
    strategicImportance: item.strategicImportance as StrategicImportance,
    isCritical: item.isCritical === 1,
    createdAt: item.createdAt,
    lastUpdatedAt: lastUpdates.get(item.id) ?? null,
  });

  const workItems: WorkItemFacts[] = [
    ...objectives.map(({ item, detail }): WorkItemFacts => ({
      ...common(item),
      kind: "objective",
      status: item.status as ObjectiveStatus,
      targetDate: detail.targetDate,
      reviewDate: detail.reviewDate,
    })),
    ...projects.map(({ item, detail }): WorkItemFacts => ({
      ...common(item),
      kind: "project",
      status: item.status as ProjectStatus,
      baselineStartDate: detail.baselineStartDate,
      baselineEndDate: detail.baselineEndDate,
      forecastStartDate: detail.forecastStartDate,
      forecastEndDate: detail.forecastEndDate,
      actualStartDate: detail.actualStartDate,
      actualEndDate: detail.actualEndDate,
    })),
  ];
  const activeIds = new Set(workItems.map((item) => item.id));
  const isActive = (row: { workItemId: string }) => activeIds.has(row.workItemId);

  const milestones: MilestoneFacts[] = db
    .select()
    .from(milestone)
    .where(isNull(milestone.archivedAt))
    .all()
    .filter(isActive)
    .map((row) => ({
      id: row.id,
      workItemId: row.workItemId,
      name: row.name,
      ownerId: row.ownerId,
      isCritical: row.isCritical === 1,
      status: row.status as MilestoneStatus,
      baselineDate: row.baselineDate,
      forecastDate: row.forecastDate,
      actualDate: row.actualDate,
    }));

  const decisions = db.select().from(gateDecision).orderBy(asc(gateDecision.decidedOn), asc(gateDecision.createdAt)).all();
  const conditions = db.select().from(gateCondition).all();
  const links = db.select().from(milestoneGate).all();

  const gates: GateFacts[] = db
    .select()
    .from(gate)
    .where(isNull(gate.archivedAt))
    .all()
    .filter(isActive)
    .map((row) => {
      const gateDecisions = decisions.filter((decision) => decision.gateId === row.id);
      const decisionIds = new Set(gateDecisions.map((decision) => decision.id));
      return {
        id: row.id,
        workItemId: row.workItemId,
        name: row.name,
        decisionOwnerId: row.decisionOwnerId,
        baselineDate: row.baselineDate,
        forecastDate: row.forecastDate,
        decisions: gateDecisions.map((decision) => ({
          id: decision.id,
          outcome: decision.outcome as GateOutcome,
          decidedOn: decision.decidedOn,
          nextReviewDate: decision.nextReviewDate,
          supersedesId: decision.supersedesId,
          createdAt: decision.createdAt,
        })),
        conditions: conditions
          .filter((condition) => decisionIds.has(condition.decisionId))
          .map((condition) => ({
            id: condition.id,
            decisionId: condition.decisionId,
            description: condition.description,
            status: condition.status as ConditionStatus,
            dueDate: condition.dueDate,
          })),
        linkedMilestoneIds: links.filter((link) => link.gateId === row.id).map((link) => link.milestoneId),
      };
    });

  const signals: SignalFacts[] = db
    .select()
    .from(progressSignal)
    .all()
    .filter(isActive)
    .map((row) => ({
      workItemId: row.workItemId,
      rating: row.rating as HealthRating | ConfidenceRating,
      note: row.note,
      signalOn: row.signalOn,
      createdAt: row.createdAt,
    }));

  const people = db
    .select()
    .from(person)
    .where(isNull(person.archivedAt))
    .orderBy(asc(person.name))
    .all()
    .map((row) => ({ id: row.id, name: row.name, role: row.role, capacityMfte: row.capacityMfte }));
  const personIds = new Set(people.map((row) => row.id));

  return {
    people,
    workItems,
    milestones,
    gates,
    signals,
    criteria: loadCurrentCriteria(db),
    projectObjectiveLinks: db.select().from(projectObjective).all(),
    archivedPeopleNames: Object.fromEntries(
      db
        .select({ id: person.id, name: person.name, archivedAt: person.archivedAt })
        .from(person)
        .all()
        .filter((row) => row.archivedAt !== null)
        .map((row) => [row.id, row.name]),
    ),
    allocations: db
      .select()
      .from(allocation)
      .where(isNull(allocation.scenarioId))
      .all()
      .filter((row) => isActive(row) && personIds.has(row.personId))
      .map((row) => ({ personId: row.personId, workItemId: row.workItemId, start: row.startDate, end: row.endDate, mfte: row.mfte })),
    unavailability: db
      .select()
      .from(unavailability)
      .all()
      .filter((row) => personIds.has(row.personId))
      .map((row) => ({ personId: row.personId, start: row.startDate, end: row.endDate, capacityLostPermille: row.capacityLostPermille })),
    requirements: db
      .select()
      .from(requirement)
      .all()
      .filter(isActive)
      .map((row) => ({ workItemId: row.workItemId, skillId: row.skillId, start: row.startDate, end: row.endDate, mfte: row.mfte })),
  };
}

/** The criteria in each objective's latest version, with their measurements and how their target has moved. */
export function loadCurrentCriteria(db: Db): Record<string, CriterionFacts[]> {
  const versions = db.select().from(objectiveVersion).orderBy(asc(objectiveVersion.versionNo)).all();
  const definitions = db.select().from(criterionVersion).all();
  const measurements = db.select().from(criterionMeasurement).all();

  const currentByObjective = new Map<string, string>();
  for (const version of versions) currentByObjective.set(version.objectiveId, version.id);

  const result: Record<string, CriterionFacts[]> = {};
  for (const [objectiveId, currentVersionId] of currentByObjective) {
    const versionOrder = versions.filter((version) => version.objectiveId === objectiveId).map((version) => version.id);
    result[objectiveId] = definitions
      .filter((definition) => definition.objectiveVersionId === currentVersionId)
      .map((definition) => ({
        id: definition.criterionId,
        metric: definition.metric,
        unit: definition.unit,
        baselineValue: definition.baselineValue,
        targetValue: definition.targetValue,
        measurements: measurements
          .filter((row) => row.criterionId === definition.criterionId)
          .map((row) => ({ value: row.value, measuredOn: row.measuredOn, createdAt: row.createdAt })),
        targetHistory: versionOrder.flatMap((versionId) =>
          definitions
            .filter((row) => row.objectiveVersionId === versionId && row.criterionId === definition.criterionId)
            .map((row) => row.targetValue),
        ),
      }));
  }
  return result;
}
