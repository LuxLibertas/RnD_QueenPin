// Read models for the detail pages. Unlike the portfolio snapshot these include archived records,
// because archived work and its history must stay reachable.
import { and, asc, desc, eq, inArray, isNotNull, isNull, or } from "drizzle-orm";
import type { CalendarDate } from "@/domain/calendar-date";
import { isCurrentWork, type WorkItemFacts } from "@/domain/portfolio";
import { workItemResources, type WorkItemResources } from "@/domain/resource-summary";
import type { SearchEntry } from "@/domain/search";
import { nextDaysWindow } from "@/domain/utilisation";
import type { ConditionStatus, DecisionCategory, EvidenceKind, GateOutcome, HypothesisStatus, MilestoneStatus, ObjectiveStatus, Priority, ProjectStatus, StrategicImportance } from "@/domain/vocabulary";
import { formRevision } from "@/server/revision";
import type { Db } from "@/server/db/client";
import {
  allocation,
  changeEvent,
  criterionVersion,
  decisionLog,
  dependency,
  evidence,
  evidenceLink,
  gate,
  gateCondition,
  gateCriterion,
  gateDecision,
  hypothesis,
  hypothesisGate,
  hypothesisProject,
  milestone,
  milestoneGate,
  objective,
  objectiveVersion,
  person,
  personSkill,
  progressSignal,
  project,
  projectObjective,
  rebaseline,
  requirement,
  risk,
  skill,
  unavailability,
  workItem,
} from "@/server/db/schema";

export interface Named {
  id: string;
  name: string;
}

export interface WorkItemRef extends Named {
  kind: "objective" | "project";
  status: ObjectiveStatus | ProjectStatus;
  isArchived: boolean;
}

/** Everything a dependency can point at: current work, and milestones on it. */
export function listDependencyTargets(db: Db): { value: string; label: string }[] {
  const items = db.select().from(workItem).where(isNull(workItem.archivedAt)).orderBy(asc(workItem.name)).all();
  const names = new Map(items.map((item) => [item.id, item.name]));
  const milestones = db
    .select()
    .from(milestone)
    .where(isNull(milestone.archivedAt))
    .orderBy(asc(milestone.name))
    .all()
    .filter((row) => names.has(row.workItemId))
    .map((row) => ({ value: `milestone:${row.id}`, label: `Milestone: ${row.name} (${names.get(row.workItemId)})` }));
  return [...items.map((item) => ({ value: `workItem:${item.id}`, label: `${item.kind === "objective" ? "Objective" : "Project"}: ${item.name}` })), ...milestones];
}

export function listPeopleOptions(db: Db): Named[] {
  return db.select({ id: person.id, name: person.name }).from(person).where(isNull(person.archivedAt)).orderBy(asc(person.name)).all();
}

/** Everyone, archived too, with their capacity: past bookings still show who did the work. */
export function listPeopleCapacity(db: Db): { id: string; name: string; capacityMfte: number }[] {
  return db.select({ id: person.id, name: person.name, capacityMfte: person.capacityMfte }).from(person).orderBy(asc(person.name)).all();
}

function toRef(row: typeof workItem.$inferSelect): WorkItemRef {
  return { id: row.id, name: row.name, kind: row.kind as WorkItemRef["kind"], status: row.status as WorkItemRef["status"], isArchived: row.archivedAt !== null };
}

export function listWorkItemRefs(db: Db, kind?: WorkItemRef["kind"]): WorkItemRef[] {
  const rows = db
    .select()
    .from(workItem)
    .where(kind ? and(eq(workItem.kind, kind), isNull(workItem.archivedAt)) : isNull(workItem.archivedAt))
    .orderBy(asc(workItem.name))
    .all();
  return rows.map(toRef);
}

export function listArchivedWorkItems(db: Db, kind: WorkItemRef["kind"]): (WorkItemRef & { archivedAt: string })[] {
  return db
    .select()
    .from(workItem)
    .where(eq(workItem.kind, kind))
    .orderBy(asc(workItem.name))
    .all()
    .filter((row) => row.archivedAt !== null)
    .map((row) => ({ ...toRef(row), archivedAt: row.archivedAt as string }));
}

export function listArchivedPeople(db: Db): (Named & { archivedAt: string })[] {
  return db
    .select({ id: person.id, name: person.name, archivedAt: person.archivedAt })
    .from(person)
    .orderBy(asc(person.name))
    .all()
    .filter((row): row is Named & { archivedAt: string } => row.archivedAt !== null);
}

function personName(db: Db, id: string | null): string | null {
  if (id === null) return null;
  return db.select({ name: person.name }).from(person).where(eq(person.id, id)).get()?.name ?? null;
}

export function workItemRef(db: Db, id: string): WorkItemRef | null {
  const row = db.select().from(workItem).where(eq(workItem.id, id)).get();
  return row ? toRef(row) : null;
}

export interface ChangeEntry {
  id: string;
  occurredAt: string;
  summary: string;
  isSignificant: boolean;
  /** Made by an AI through the MCP extension. */
  isByAi: boolean;
}

function toChange(row: typeof changeEvent.$inferSelect): ChangeEntry {
  return { id: row.id, occurredAt: row.occurredAt, summary: row.summary, isSignificant: row.isSignificant === 1, isByAi: row.origin === "ai" };
}

export interface EvidenceEntry {
  id: string;
  kind: EvidenceKind;
  title: string;
  uri: string | null;
  summary: string;
  recordedOn: string;
  isArchived: boolean;
  /** The objective version current when this was recorded, to show if the goalposts have since moved. */
  versionNo: number | null;
  supports: string[];
}

function loadEvidence(db: Db, links: readonly (typeof evidenceLink.$inferSelect)[]): EvidenceEntry[] {
  const ids = [...new Set(links.map((link) => link.evidenceId))];
  if (ids.length === 0) return [];
  const allLinks = db.select().from(evidenceLink).where(inArray(evidenceLink.evidenceId, ids)).all();
  const labelFor = (link: typeof evidenceLink.$inferSelect): string | null => {
    if (link.workItemId) return db.select({ name: workItem.name }).from(workItem).where(eq(workItem.id, link.workItemId)).get()?.name ?? null;
    if (link.gateId) return db.select({ name: gate.name }).from(gate).where(eq(gate.id, link.gateId)).get()?.name ?? null;
    if (link.milestoneId) return db.select({ name: milestone.name }).from(milestone).where(eq(milestone.id, link.milestoneId)).get()?.name ?? null;
    if (link.hypothesisId) return db.select({ name: hypothesis.statement }).from(hypothesis).where(eq(hypothesis.id, link.hypothesisId)).get()?.name ?? null;
    return null;
  };
  return db
    .select({ row: evidence, versionNo: objectiveVersion.versionNo })
    .from(evidence)
    .leftJoin(objectiveVersion, eq(objectiveVersion.id, evidence.objectiveVersionId))
    .where(inArray(evidence.id, ids))
    .orderBy(desc(evidence.recordedOn))
    .all()
    .map(({ row, versionNo }) => ({
      id: row.id,
      kind: row.kind as EvidenceKind,
      title: row.title,
      uri: row.uri,
      summary: row.summary,
      recordedOn: row.recordedOn,
      isArchived: row.archivedAt !== null,
      versionNo,
      supports: allLinks.filter((link) => link.evidenceId === row.id).flatMap((link) => labelFor(link) ?? []),
    }));
}

export interface DecisionEntry {
  id: string;
  /** Null for a gate decision, which is corrected on its gate. */
  revision: string | null;
  kind: "gate" | "log";
  decidedOn: string;
  createdAt: string;
  decidedById: string | null;
  decidedBy: string | null;
  title: string;
  /** The work it concerns, through the gate when it's a gate decision. */
  workItem: WorkItemRef | null;
  workItemName: string | null;
  /** The gate or the work has since been archived. The record stays. */
  isArchivedSource: boolean;
  outcome: GateOutcome | null;
  category: DecisionCategory | null;
  rationale: string;
  gateId: string | null;
  isCorrected: boolean;
  correctionReason: string | null;
}

/** Gate decisions and other decisions read together, with no copies (ADR 0004). */
function loadDecisions(db: Db, workItemId: string, gateIds: readonly string[]): DecisionEntry[] {
  const logged = db.select().from(decisionLog).where(eq(decisionLog.workItemId, workItemId)).all();
  const atGates = gateIds.length > 0 ? db.select().from(gateDecision).where(inArray(gateDecision.gateId, [...gateIds])).all() : [];
  return toDecisionEntries(db, logged, atGates);
}

export function toDecisionEntries(db: Db, logged: readonly (typeof decisionLog.$inferSelect)[], atGates: readonly (typeof gateDecision.$inferSelect)[]): DecisionEntry[] {
  const correctedIds = new Set([...logged, ...atGates].map((row) => row.supersedesId).filter((id) => id !== null));
  const gateOf = (id: string) => db.select({ name: gate.name, workItemId: gate.workItemId, archivedAt: gate.archivedAt }).from(gate).where(eq(gate.id, id)).get();
  const refOf = (id: string | null | undefined) => (id ? workItemRef(db, id) : null);

  return [
    ...logged.map(
      (row): DecisionEntry => {
        const parent = refOf(row.workItemId);
        return {
        id: row.id,
        revision: formRevision(db, "loggedDecision", row.id),
        kind: "log",
        decidedOn: row.decidedOn,
        createdAt: row.createdAt,
        decidedById: row.decidedById,
        decidedBy: personName(db, row.decidedById),
        title: row.title,
        workItem: parent,
        workItemName: parent?.name ?? null,
        isArchivedSource: parent?.isArchived ?? false,
        outcome: null,
        category: row.category as DecisionCategory,
        rationale: row.rationale,
        gateId: null,
        isCorrected: correctedIds.has(row.id),
        correctionReason: row.correctionReason,
        };
      },
    ),
    ...atGates.map(
      (row): DecisionEntry => {
        const source = gateOf(row.gateId);
        const parent = refOf(source?.workItemId);
        return {
        id: row.id,
        revision: null,
        kind: "gate",
        decidedOn: row.decidedOn,
        createdAt: row.createdAt,
        decidedById: row.decidedById,
        decidedBy: personName(db, row.decidedById),
        title: source?.name ?? "Gate",
        workItem: parent,
        workItemName: parent?.name ?? null,
        isArchivedSource: (source?.archivedAt ?? null) !== null || (parent?.isArchived ?? false),
        outcome: row.outcome as GateOutcome,
        category: null,
        rationale: row.rationale,
        gateId: row.gateId,
        isCorrected: correctedIds.has(row.id),
        correctionReason: row.correctionReason,
        };
      },
    ),
  ].sort((a, b) => b.decidedOn.localeCompare(a.decidedOn) || b.createdAt.localeCompare(a.createdAt));
}

export interface MilestoneRow {
  id: string;
  workItemId: string;
  name: string;
  ownerId: string | null;
  ownerName: string | null;
  isCritical: boolean;
  status: MilestoneStatus;
  baselineDate: string | null;
  forecastDate: string | null;
  actualDate: string | null;
  isArchived: boolean;
}

function toMilestoneRow(db: Db, row: typeof milestone.$inferSelect): MilestoneRow {
  return {
    id: row.id,
    workItemId: row.workItemId,
    name: row.name,
    ownerId: row.ownerId,
    ownerName: personName(db, row.ownerId),
    isCritical: row.isCritical === 1,
    status: row.status as MilestoneStatus,
    baselineDate: row.baselineDate,
    forecastDate: row.forecastDate,
    actualDate: row.actualDate,
    isArchived: row.archivedAt !== null,
  };
}

export interface GateDecisionRow {
  id: string;
  revision: string;
  outcome: GateOutcome;
  rationale: string;
  resourcesAuthorised: string;
  nextReviewDate: string | null;
  decidedBy: string | null;
  decidedById: string | null;
  decidedOn: string;
  supersedesId: string | null;
  correctionReason: string | null;
  createdAt: string;
}

export interface GateConditionRow {
  id: string;
  decisionId: string;
  description: string;
  status: ConditionStatus;
  dueDate: string | null;
  resolvedOn: string | null;
  resolutionNote: string;
}

export interface GateRow {
  id: string;
  workItemId: string;
  name: string;
  decisionOwnerName: string | null;
  baselineDate: string | null;
  forecastDate: string | null;
  decisions: GateDecisionRow[];
  conditions: GateConditionRow[];
  isArchived: boolean;
}

function toGateRow(db: Db, row: typeof gate.$inferSelect): GateRow {
  const decisions = db.select().from(gateDecision).where(eq(gateDecision.gateId, row.id)).orderBy(asc(gateDecision.decidedOn), asc(gateDecision.createdAt)).all();
  const decisionIds = decisions.map((decision) => decision.id);
  return {
    id: row.id,
    workItemId: row.workItemId,
    name: row.name,
    decisionOwnerName: personName(db, row.decisionOwnerId),
    baselineDate: row.baselineDate,
    forecastDate: row.forecastDate,
    isArchived: row.archivedAt !== null,
    decisions: decisions.map((decision) => ({
      id: decision.id,
      outcome: decision.outcome as GateOutcome,
      rationale: decision.rationale,
      resourcesAuthorised: decision.resourcesAuthorised,
      nextReviewDate: decision.nextReviewDate,
      revision: formRevision(db, "gateDecision", decision.id),
      decidedBy: personName(db, decision.decidedById),
      decidedById: decision.decidedById,
      decidedOn: decision.decidedOn,
      supersedesId: decision.supersedesId,
      correctionReason: decision.correctionReason,
      createdAt: decision.createdAt,
    })),
    conditions:
      decisionIds.length === 0
        ? []
        : db
            .select()
            .from(gateCondition)
            .where(inArray(gateCondition.decisionId, decisionIds))
            .all()
            .map((condition) => ({
              id: condition.id,
              decisionId: condition.decisionId,
              description: condition.description,
              status: condition.status as ConditionStatus,
              dueDate: condition.dueDate,
              resolvedOn: condition.resolvedOn,
              resolutionNote: condition.resolutionNote,
            })),
  };
}

export interface AllocationRow {
  id: string;
  personId: string;
  personName: string;
  /** Their booking stays on record, but no longer counts towards what the work has. */
  isPersonArchived: boolean;
  workItemId: string;
  workItemName: string;
  workItemKind: WorkItemRef["kind"];
  /** False once the work has finished, stopped or been archived, when the time no longer counts towards load. */
  isOnCurrentWork: boolean;
  startDate: string;
  endDate: string | null;
  mfte: number;
}

function loadAllocations(db: Db, where: ReturnType<typeof eq>): AllocationRow[] {
  return db
    .select({ row: allocation, personName: person.name, personArchivedAt: person.archivedAt, workItemName: workItem.name, workItemKind: workItem.kind, workItemStatus: workItem.status, workItemArchivedAt: workItem.archivedAt })
    .from(allocation)
    .innerJoin(person, eq(person.id, allocation.personId))
    .innerJoin(workItem, eq(workItem.id, allocation.workItemId))
    .where(and(where, isNull(allocation.scenarioId)))
    .orderBy(asc(allocation.startDate))
    .all()
    .map(({ row, personName: name, personArchivedAt, workItemName, workItemKind, workItemStatus, workItemArchivedAt }) => ({
      id: row.id,
      personId: row.personId,
      personName: name,
      isPersonArchived: personArchivedAt !== null,
      workItemId: row.workItemId,
      workItemName,
      workItemKind: workItemKind as WorkItemRef["kind"],
      isOnCurrentWork: workItemArchivedAt === null && isCurrentWork({ status: workItemStatus as WorkItemFacts["status"] }),
      startDate: row.startDate,
      endDate: row.endDate,
      mfte: row.mfte,
    }));
}

export interface RiskRow {
  id: string;
  description: string;
  probability: number;
  impact: number;
  ownerName: string | null;
  mitigation: string;
  status: string;
  reviewDate: string | null;
}

export interface DependencyRow {
  id: string;
  type: string;
  note: string;
  blocker: { kind: "workItem" | "milestone"; id: string; name: string };
  blocked: { kind: "workItem" | "milestone"; id: string; name: string };
}

function loadDependencies(db: Db, workItemIds: readonly string[], milestoneIds: readonly string[]): DependencyRow[] {
  const conditions = [];
  if (workItemIds.length > 0) conditions.push(inArray(dependency.blockerWorkItemId, [...workItemIds]), inArray(dependency.blockedWorkItemId, [...workItemIds]));
  if (milestoneIds.length > 0) conditions.push(inArray(dependency.blockerMilestoneId, [...milestoneIds]), inArray(dependency.blockedMilestoneId, [...milestoneIds]));
  if (conditions.length === 0) return [];

  const end = (workItemId: string | null, milestoneId: string | null): DependencyRow["blocker"] => {
    if (workItemId) return { kind: "workItem", id: workItemId, name: db.select({ name: workItem.name }).from(workItem).where(eq(workItem.id, workItemId)).get()?.name ?? "Unknown" };
    const id = milestoneId as string;
    return { kind: "milestone", id, name: db.select({ name: milestone.name }).from(milestone).where(eq(milestone.id, id)).get()?.name ?? "Unknown" };
  };
  return db
    .select()
    .from(dependency)
    .where(and(or(...conditions), isNull(dependency.archivedAt)))
    .all()
    .map((row) => ({
      id: row.id,
      type: row.type,
      note: row.note,
      blocker: end(row.blockerWorkItemId, row.blockerMilestoneId),
      blocked: end(row.blockedWorkItemId, row.blockedMilestoneId),
    }));
}

export interface RebaselineRow {
  id: string;
  field: string;
  oldDate: string;
  newDate: string;
  reason: string;
  createdAt: string;
}

export interface SignalRow {
  id: string;
  rating: string;
  note: string;
  signalOn: string;
}

export interface WorkItemDetailCommon {
  ref: WorkItemRef;
  ownerId: string | null;
  ownerName: string | null;
  priority: Priority;
  strategicImportance: StrategicImportance;
  isCritical: boolean;
  createdAt: string;
  archivedAt: string | null;
  milestones: MilestoneRow[];
  gates: GateRow[];
  allocations: AllocationRow[];
  requiredMfteRows: { startDate: string; endDate: string | null; mfte: number; skillName: string | null }[];
  risks: RiskRow[];
  evidence: EvidenceEntry[];
  decisions: DecisionEntry[];
  dependencies: DependencyRow[];
  signals: SignalRow[];
  changes: ChangeEntry[];
}

function loadCommon(db: Db, row: typeof workItem.$inferSelect): WorkItemDetailCommon {
  const milestones = db.select().from(milestone).where(eq(milestone.workItemId, row.id)).all().map((item) => toMilestoneRow(db, item));
  const gates = db.select().from(gate).where(eq(gate.workItemId, row.id)).all().map((item) => toGateRow(db, item));
  const gateIds = gates.map((item) => item.id);
  const milestoneIds = milestones.map((item) => item.id);

  const linkConditions = [eq(evidenceLink.workItemId, row.id)];
  if (gateIds.length > 0) linkConditions.push(inArray(evidenceLink.gateId, gateIds));
  if (milestoneIds.length > 0) linkConditions.push(inArray(evidenceLink.milestoneId, milestoneIds));
  const hypothesisIds = db.select({ id: hypothesis.id }).from(hypothesis).where(eq(hypothesis.objectiveId, row.id)).all().map((item) => item.id);
  if (hypothesisIds.length > 0) linkConditions.push(inArray(evidenceLink.hypothesisId, hypothesisIds));

  return {
    ref: toRef(row),
    ownerId: row.ownerId,
    ownerName: personName(db, row.ownerId),
    priority: row.priority as Priority,
    strategicImportance: row.strategicImportance as StrategicImportance,
    isCritical: row.isCritical === 1,
    createdAt: row.createdAt,
    archivedAt: row.archivedAt,
    milestones,
    gates,
    allocations: loadAllocations(db, eq(allocation.workItemId, row.id)),
    requiredMfteRows: db
      .select({ startDate: requirement.startDate, endDate: requirement.endDate, mfte: requirement.mfte, skillName: skill.name })
      .from(requirement)
      .leftJoin(skill, eq(skill.id, requirement.skillId))
      .where(eq(requirement.workItemId, row.id))
      .orderBy(asc(requirement.startDate))
      .all(),
    risks: db
      .select()
      .from(risk)
      .where(and(eq(risk.workItemId, row.id), isNull(risk.archivedAt)))
      .all()
      .map((item) => ({
        id: item.id,
        description: item.description,
        probability: item.probability,
        impact: item.impact,
        ownerName: personName(db, item.ownerId),
        mitigation: item.mitigation,
        status: item.status,
        reviewDate: item.reviewDate,
      }))
      .sort((a, b) => b.probability * b.impact - a.probability * a.impact),
    evidence: loadEvidence(db, db.select().from(evidenceLink).where(or(...linkConditions)).all()),
    decisions: loadDecisions(db, row.id, gateIds),
    dependencies: loadDependencies(db, [row.id], milestoneIds),
    signals: db
      .select()
      .from(progressSignal)
      .where(eq(progressSignal.workItemId, row.id))
      .orderBy(desc(progressSignal.signalOn), desc(progressSignal.createdAt))
      .all()
      .map((item) => ({ id: item.id, rating: item.rating, note: item.note, signalOn: item.signalOn })),
    changes: db.select().from(changeEvent).where(eq(changeEvent.workItemId, row.id)).orderBy(desc(changeEvent.occurredAt)).limit(50).all().map(toChange),
  };
}

/** The work's own page and the Projects list must agree, so both leave archived people out. */
export function detailResources(detail: Pick<WorkItemDetailCommon, "allocations" | "requiredMfteRows">, today: CalendarDate, windowDays: number): WorkItemResources {
  return workItemResources(
    detail.allocations.filter((row) => !row.isPersonArchived).map((row) => ({ personId: row.personId, start: row.startDate, end: row.endDate, mfte: row.mfte })),
    detail.requiredMfteRows.map((row) => ({ start: row.startDate, end: row.endDate, mfte: row.mfte, skillId: row.skillName })),
    nextDaysWindow(today, windowDays),
  );
}

export interface HypothesisRow {
  id: string;
  revision: string;
  statement: string;
  status: HypothesisStatus;
  statusReason: string;
  projects: Named[];
  gates: Named[];
}

export interface ObjectiveVersionRow {
  id: string;
  versionNo: number;
  description: string;
  rationale: string;
  targetOutcome: string;
  reason: string | null;
  createdAt: string;
  criteria: { criterionId: string; metric: string; unit: string; baselineValue: number | null; targetValue: number | null }[];
}

export interface ObjectiveDetail extends WorkItemDetailCommon {
  /** Sent back by the form that edits it, to notice a change made in between. */
  revision: string;
  /** The same for its current version, which Revise starts from. */
  versionRevision: string;
  targetDate: string | null;
  reviewDate: string | null;
  versions: ObjectiveVersionRow[];
  hypotheses: HypothesisRow[];
  projects: WorkItemRef[];
}

export function getObjectiveDetail(db: Db, id: string): ObjectiveDetail | null {
  const row = db.select().from(workItem).where(and(eq(workItem.id, id), eq(workItem.kind, "objective"))).get();
  const detail = db.select().from(objective).where(eq(objective.workItemId, id)).get();
  if (!row || !detail) return null;

  const definitions = db.select().from(criterionVersion).all();
  const projectRows = db.select({ row: workItem }).from(projectObjective).innerJoin(workItem, eq(workItem.id, projectObjective.projectId)).where(eq(projectObjective.objectiveId, id)).orderBy(asc(workItem.name)).all();

  return {
    ...loadCommon(db, row),
    revision: formRevision(db, "objective", id),
    versionRevision: formRevision(db, "objectiveVersion", id),
    targetDate: detail.targetDate,
    reviewDate: detail.reviewDate,
    versions: db
      .select()
      .from(objectiveVersion)
      .where(eq(objectiveVersion.objectiveId, id))
      .orderBy(asc(objectiveVersion.versionNo))
      .all()
      .map((version) => ({
        id: version.id,
        versionNo: version.versionNo,
        description: version.description,
        rationale: version.rationale,
        targetOutcome: version.targetOutcome,
        reason: version.reason,
        createdAt: version.createdAt,
        criteria: definitions
          .filter((definition) => definition.objectiveVersionId === version.id)
          .map((definition) => ({
            criterionId: definition.criterionId,
            metric: definition.metric,
            unit: definition.unit,
            baselineValue: definition.baselineValue,
            targetValue: definition.targetValue,
          })),
      })),
    hypotheses: db
      .select()
      .from(hypothesis)
      .where(and(eq(hypothesis.objectiveId, id), isNull(hypothesis.archivedAt)))
      .all()
      .map((item) => ({
        id: item.id,
        revision: formRevision(db, "hypothesis", item.id),
        statement: item.statement,
        status: item.status as HypothesisStatus,
        statusReason: item.statusReason,
        projects: db.select({ id: workItem.id, name: workItem.name }).from(hypothesisProject).innerJoin(workItem, eq(workItem.id, hypothesisProject.projectId)).where(eq(hypothesisProject.hypothesisId, item.id)).all(),
        gates: db.select({ id: gate.id, name: gate.name }).from(hypothesisGate).innerJoin(gate, eq(gate.id, hypothesisGate.gateId)).where(eq(hypothesisGate.hypothesisId, item.id)).all(),
      })),
    projects: projectRows.map((link) => toRef(link.row)),
  };
}

export interface ProjectDetail extends WorkItemDetailCommon {
  /** Sent back by the form that edits it, to notice a change made in between. */
  revision: string;
  description: string;
  deliverables: string;
  baselineStartDate: string | null;
  baselineEndDate: string | null;
  forecastStartDate: string | null;
  forecastEndDate: string | null;
  actualStartDate: string | null;
  actualEndDate: string | null;
  objectives: WorkItemRef[];
  hypotheses: { id: string; statement: string; status: HypothesisStatus; objectiveId: string }[];
  rebaselines: RebaselineRow[];
}

export function getProjectDetail(db: Db, id: string): ProjectDetail | null {
  const row = db.select().from(workItem).where(and(eq(workItem.id, id), eq(workItem.kind, "project"))).get();
  const detail = db.select().from(project).where(eq(project.workItemId, id)).get();
  if (!row || !detail) return null;
  const objectiveRows = db.select({ row: workItem }).from(projectObjective).innerJoin(workItem, eq(workItem.id, projectObjective.objectiveId)).where(eq(projectObjective.projectId, id)).orderBy(asc(workItem.name)).all();
  return {
    ...loadCommon(db, row),
    revision: formRevision(db, "project", id),
    description: detail.description,
    deliverables: detail.deliverables,
    baselineStartDate: detail.baselineStartDate,
    baselineEndDate: detail.baselineEndDate,
    forecastStartDate: detail.forecastStartDate,
    forecastEndDate: detail.forecastEndDate,
    actualStartDate: detail.actualStartDate,
    actualEndDate: detail.actualEndDate,
    objectives: objectiveRows.map((link) => toRef(link.row)),
    hypotheses: db
      .select({ id: hypothesis.id, statement: hypothesis.statement, status: hypothesis.status, objectiveId: hypothesis.objectiveId })
      .from(hypothesisProject)
      .innerJoin(hypothesis, eq(hypothesis.id, hypothesisProject.hypothesisId))
      .where(eq(hypothesisProject.projectId, id))
      .all()
      .map((item) => ({ ...item, status: item.status as HypothesisStatus })),
    rebaselines: db.select().from(rebaseline).where(eq(rebaseline.projectId, id)).orderBy(desc(rebaseline.createdAt)).all(),
  };
}

export interface MilestoneDetail extends MilestoneRow {
  /** Sent back by the form that edits it, to notice a change made in between. */
  revision: string;
  description: string;
  archivedAt: string | null;
  parent: WorkItemRef | null;
  gates: Named[];
  dependencies: DependencyRow[];
  rebaselines: RebaselineRow[];
  evidence: EvidenceEntry[];
  changes: ChangeEntry[];
}

export function getMilestoneDetail(db: Db, id: string): MilestoneDetail | null {
  const row = db.select().from(milestone).where(eq(milestone.id, id)).get();
  if (!row) return null;
  return {
    ...toMilestoneRow(db, row),
    revision: formRevision(db, "milestone", id),
    description: row.description,
    archivedAt: row.archivedAt,
    parent: workItemRef(db, row.workItemId),
    gates: db.select({ id: gate.id, name: gate.name }).from(milestoneGate).innerJoin(gate, eq(gate.id, milestoneGate.gateId)).where(eq(milestoneGate.milestoneId, id)).all(),
    dependencies: loadDependencies(db, [], [id]),
    rebaselines: db.select().from(rebaseline).where(eq(rebaseline.milestoneId, id)).orderBy(desc(rebaseline.createdAt)).all(),
    evidence: loadEvidence(db, db.select().from(evidenceLink).where(eq(evidenceLink.milestoneId, id)).all()),
    changes: db.select().from(changeEvent).where(and(eq(changeEvent.entityType, "milestone"), eq(changeEvent.entityId, id))).orderBy(desc(changeEvent.occurredAt)).all().map(toChange),
  };
}

export interface GateCriterionRow {
  id: string;
  description: string;
  supersedesId: string | null;
  isWithdrawn: boolean;
  isPostHoc: boolean;
  postHocReason: string | null;
  createdAt: string;
}

export interface GateDetail extends GateRow {
  /** Sent back by the form that edits it, to notice a change made in between. */
  revision: string;
  /** The same for its links to milestones. */
  milestonesRevision: string;
  decisionOwnerId: string | null;
  scientificQuestion: string;
  originalHypothesis: string;
  evidenceRequired: string;
  keyUncertainties: string;
  ownerRecommendation: string;
  criteriaLockedAt: string | null;
  createdAt: string;
  archivedAt: string | null;
  parent: WorkItemRef | null;
  /** The objective version this gate was set against, and the one current now. */
  versionNo: number | null;
  currentVersionNo: number | null;
  criteria: GateCriterionRow[];
  milestones: Named[];
  hypotheses: { id: string; revision: string; statement: string; status: HypothesisStatus; objectiveId: string }[];
  /** What can be linked: the work's current milestones, plus any archived one already linked. */
  siblingMilestones: (Named & { isArchived: boolean })[];
  evidence: EvidenceEntry[];
  rebaselines: RebaselineRow[];
  changes: ChangeEntry[];
  /** For the follow-up after a NO-GO or PIVOT. */
  allocationsToday: number;
}

export function getGateDetail(db: Db, id: string, today: string): GateDetail | null {
  const row = db.select().from(gate).where(eq(gate.id, id)).get();
  if (!row) return null;
  const parent = workItemRef(db, row.workItemId);
  const version = row.objectiveVersionId ? db.select().from(objectiveVersion).where(eq(objectiveVersion.id, row.objectiveVersionId)).get() : undefined;
  const latest = version
    ? db.select({ versionNo: objectiveVersion.versionNo }).from(objectiveVersion).where(eq(objectiveVersion.objectiveId, version.objectiveId)).orderBy(desc(objectiveVersion.versionNo)).limit(1).get()
    : undefined;

  return {
    ...toGateRow(db, row),
    revision: formRevision(db, "gate", id),
    milestonesRevision: formRevision(db, "gateMilestones", id),
    decisionOwnerId: row.decisionOwnerId,
    scientificQuestion: row.scientificQuestion,
    originalHypothesis: row.originalHypothesis,
    evidenceRequired: row.evidenceRequired,
    keyUncertainties: row.keyUncertainties,
    ownerRecommendation: row.ownerRecommendation,
    criteriaLockedAt: row.criteriaLockedAt,
    createdAt: row.createdAt,
    archivedAt: row.archivedAt,
    parent,
    versionNo: version?.versionNo ?? null,
    currentVersionNo: latest?.versionNo ?? null,
    criteria: db
      .select()
      .from(gateCriterion)
      .where(eq(gateCriterion.gateId, id))
      .orderBy(asc(gateCriterion.createdAt))
      .all()
      .map((criterion) => ({
        id: criterion.id,
        description: criterion.description,
        supersedesId: criterion.supersedesId,
        isWithdrawn: criterion.isWithdrawn === 1,
        isPostHoc: criterion.isPostHoc === 1,
        postHocReason: criterion.postHocReason,
        createdAt: criterion.createdAt,
      })),
    milestones: db.select({ id: milestone.id, name: milestone.name }).from(milestoneGate).innerJoin(milestone, eq(milestone.id, milestoneGate.milestoneId)).where(eq(milestoneGate.gateId, id)).all(),
    hypotheses: db
      .select({ id: hypothesis.id, statement: hypothesis.statement, status: hypothesis.status, objectiveId: hypothesis.objectiveId })
      .from(hypothesisGate)
      .innerJoin(hypothesis, eq(hypothesis.id, hypothesisGate.hypothesisId))
      .where(eq(hypothesisGate.gateId, id))
      .all()
      .map((item) => ({ ...item, revision: formRevision(db, "hypothesis", item.id), status: item.status as HypothesisStatus })),
    siblingMilestones: db
      .select({ id: milestone.id, name: milestone.name, archivedAt: milestone.archivedAt, linkedGateId: milestoneGate.gateId })
      .from(milestone)
      .leftJoin(milestoneGate, and(eq(milestoneGate.milestoneId, milestone.id), eq(milestoneGate.gateId, id)))
      .where(and(eq(milestone.workItemId, row.workItemId), or(isNull(milestone.archivedAt), isNotNull(milestoneGate.gateId))))
      .orderBy(asc(milestone.name))
      .all()
      .map((item) => ({ id: item.id, name: item.name, isArchived: item.archivedAt !== null })),
    evidence: loadEvidence(db, db.select().from(evidenceLink).where(eq(evidenceLink.gateId, id)).all()),
    rebaselines: db.select().from(rebaseline).where(eq(rebaseline.gateId, id)).orderBy(desc(rebaseline.createdAt)).all(),
    changes: db.select().from(changeEvent).where(and(eq(changeEvent.entityType, "gate"), eq(changeEvent.entityId, id))).orderBy(desc(changeEvent.occurredAt)).all().map(toChange),
    allocationsToday: loadAllocations(db, eq(allocation.workItemId, row.workItemId)).filter((item) => item.startDate <= today && (item.endDate === null || item.endDate >= today)).length,
  };
}

export interface UnavailabilityRow {
  id: string;
  kind: string;
  startDate: string;
  endDate: string | null;
  capacityLostPermille: number;
  note: string;
}

export interface PersonDetail {
  id: string;
  /** Sent back by the form that edits it, to notice a change made in between. */
  revision: string;
  name: string;
  role: string;
  capacityMfte: number;
  notes: string;
  archivedAt: string | null;
  skills: string[];
  unavailability: UnavailabilityRow[];
  allocations: AllocationRow[];
  owned: WorkItemRef[];
  changes: ChangeEntry[];
}

export function getPersonDetail(db: Db, id: string): PersonDetail | null {
  const row = db.select().from(person).where(eq(person.id, id)).get();
  if (!row) return null;
  return {
    id: row.id,
    revision: formRevision(db, "person", id),
    name: row.name,
    role: row.role,
    capacityMfte: row.capacityMfte,
    notes: row.notes,
    archivedAt: row.archivedAt,
    skills: db.select({ name: skill.name }).from(personSkill).innerJoin(skill, eq(skill.id, personSkill.skillId)).where(eq(personSkill.personId, id)).orderBy(asc(skill.name)).all().map((item) => item.name),
    unavailability: db.select().from(unavailability).where(eq(unavailability.personId, id)).orderBy(asc(unavailability.startDate)).all(),
    allocations: loadAllocations(db, eq(allocation.personId, id)),
    owned: db.select().from(workItem).where(and(eq(workItem.ownerId, id), isNull(workItem.archivedAt))).orderBy(asc(workItem.name)).all().map(toRef),
    // Changes to their monthly cost are theirs too, logged against the person rather than any work.
    changes: db
      .select()
      .from(changeEvent)
      .where(and(inArray(changeEvent.entityType, ["person", "cost_rate"]), eq(changeEvent.entityId, id)))
      .orderBy(desc(changeEvent.occurredAt))
      .all()
      .map(toChange),
  };
}

/** Everything the command palette can jump to, archived records included, because history must stay reachable. */
export function getSearchIndex(db: Db): SearchEntry[] {
  const items = db.select().from(workItem).all();
  return [
    ...items.map(
      (row): SearchEntry => ({
        type: row.kind === "objective" ? "Objective" : "Project",
        name: row.name,
        href: `/${row.kind === "objective" ? "objectives" : "projects"}/${row.id}`,
        isArchived: row.archivedAt !== null,
      }),
    ),
    ...db.select().from(milestone).all().map((row): SearchEntry => ({ type: "Milestone", name: row.name, href: `/milestones/${row.id}`, isArchived: row.archivedAt !== null })),
    ...db.select().from(gate).all().map((row): SearchEntry => ({ type: "Gate", name: row.name, href: `/gates/${row.id}`, isArchived: row.archivedAt !== null })),
    ...db.select().from(person).all().map((row): SearchEntry => ({ type: "Person", name: row.name, href: `/people/${row.id}`, isArchived: row.archivedAt !== null })),
  ];
}
