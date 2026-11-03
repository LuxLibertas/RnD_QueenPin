import { and, eq, gt, isNull } from "drizzle-orm";
import { paintPeriod, planChangeFromToday, type RowChange } from "@/domain/allocation-change";
import { formatCalendarDate as day } from "@/domain/calendar-date";
import { formatFte } from "@/domain/capacity";
import { allocation, person, requirement, scenario, workItem } from "@/server/db/schema";
import { DomainError, inTransaction, logChange, type ServiceContext } from "./context";
import { ensureSkill } from "./people";

export interface CreateAllocationInput {
  personId: string;
  workItemId: string;
  scenarioId?: string | null;
  startDate: string;
  endDate: string | null;
  mfte: number;
  note?: string;
}

export function createAllocation(ctx: ServiceContext, input: CreateAllocationInput): string {
  return inTransaction(ctx, (tx) => {
    const who = tx.db.select({ name: person.name }).from(person).where(eq(person.id, input.personId)).get();
    const what = tx.db.select({ name: workItem.name }).from(workItem).where(eq(workItem.id, input.workItemId)).get();
    if (!who) throw new DomainError(`Person ${input.personId} not found`);
    if (!what) throw new DomainError(`Work item ${input.workItemId} not found`);

    const scenarioName = input.scenarioId ? tx.db.select({ name: scenario.name }).from(scenario).where(eq(scenario.id, input.scenarioId)).get()?.name : undefined;
    if (input.scenarioId && scenarioName === undefined) throw new DomainError(`Scenario ${input.scenarioId} not found`);

    const id = tx.newId();
    tx.db
      .insert(allocation)
      .values({
        id,
        personId: input.personId,
        workItemId: input.workItemId,
        scenarioId: input.scenarioId ?? null,
        startDate: input.startDate,
        endDate: input.endDate,
        mfte: input.mfte,
        note: input.note ?? "",
        createdAt: tx.now(),
      })
      .run();
    const allocated = `${who.name} to "${what.name}" at ${formatFte(input.mfte)} from ${day(input.startDate)}`;
    logChange(tx, {
      entityType: "allocation",
      entityId: id,
      workItemId: input.workItemId,
      action: "created",
      // What-if rows mustn't read like the real plan in an item's history.
      summary: scenarioName === undefined ? `Allocated ${allocated}` : `In scenario "${scenarioName}": allocated ${allocated}`,
      isSignificant: input.scenarioId === undefined || input.scenarioId === null,
    });
    return id;
  });
}

/** Ending an allocation keeps its history, unlike deleting it. */
export function endAllocation(ctx: ServiceContext, allocationId: string, endDate: string, why: string): void {
  inTransaction(ctx, (tx) => {
    const row = tx.db.select().from(allocation).where(eq(allocation.id, allocationId)).get();
    if (!row) throw new DomainError(`Allocation ${allocationId} not found`);
    tx.db.update(allocation).set({ endDate }).where(eq(allocation.id, allocationId)).run();
    logChange(tx, {
      entityType: "allocation",
      entityId: allocationId,
      workItemId: row.workItemId,
      action: "ended",
      summary: `Allocation ended on ${day(endDate)}: ${why}`,
    });
  });
}

export function createRequirement(
  ctx: ServiceContext,
  input: { workItemId: string; skill?: string; startDate: string; endDate: string | null; mfte: number; note?: string },
): string {
  return inTransaction(ctx, (tx) => {
    const id = tx.newId();
    tx.db
      .insert(requirement)
      .values({
        id,
        workItemId: input.workItemId,
        skillId: input.skill ? ensureSkill(tx, input.skill) : null,
        startDate: input.startDate,
        endDate: input.endDate,
        mfte: input.mfte,
        note: input.note ?? "",
        createdAt: tx.now(),
      })
      .run();
    logChange(tx, {
      entityType: "requirement",
      entityId: id,
      workItemId: input.workItemId,
      action: "created",
      summary: `Set a requirement of ${formatFte(input.mfte)} from ${day(input.startDate)}`,
    });
    return id;
  });
}

export function createScenario(ctx: ServiceContext, input: { name: string; description?: string }): string {
  return inTransaction(ctx, (tx) => {
    const id = tx.newId();
    tx.db
      .insert(scenario)
      .values({ id, name: input.name, description: input.description ?? "", createdAt: tx.now() })
      .run();
    logChange(tx, {
      entityType: "scenario",
      entityId: id,
      workItemId: null,
      action: "created",
      summary: `Created scenario "${input.name}"`,
    });
    return id;
  });
}

/** The allocation grid's edit: the new value applies from today, and the old one stays on record until yesterday. */
export function setAllocationFromToday(ctx: ServiceContext, input: { personId: string; workItemId: string; mfte: number; today: string }): void {
  inTransaction(ctx, (tx) => {
    const who = tx.db.select({ name: person.name }).from(person).where(eq(person.id, input.personId)).get();
    const what = tx.db.select({ name: workItem.name }).from(workItem).where(eq(workItem.id, input.workItemId)).get();
    if (!who) throw new DomainError(`Person ${input.personId} not found`);
    if (!what) throw new DomainError(`Work item ${input.workItemId} not found`);

    const rows = tx.db
      .select()
      .from(allocation)
      .where(and(eq(allocation.personId, input.personId), eq(allocation.workItemId, input.workItemId), isNull(allocation.scenarioId)))
      .all();
    const changes = planChangeFromToday(rows, input.mfte, input.today);
    if (changes.length === 0) return;

    for (const change of changes) {
      switch (change.type) {
        case "end":
          tx.db.update(allocation).set({ endDate: change.endDate }).where(eq(allocation.id, change.id)).run();
          break;
        case "update":
          tx.db.update(allocation).set({ mfte: change.mfte }).where(eq(allocation.id, change.id)).run();
          break;
        case "delete":
          tx.db.delete(allocation).where(eq(allocation.id, change.id)).run();
          break;
        case "create":
          tx.db
            .insert(allocation)
            .values({
              id: tx.newId(),
              personId: input.personId,
              workItemId: input.workItemId,
              startDate: change.startDate,
              endDate: change.endDate,
              mfte: change.mfte,
              createdAt: tx.now(),
            })
            .run();
          break;
      }
    }
    logChange(tx, {
      entityType: "allocation",
      entityId: input.personId,
      workItemId: input.workItemId,
      action: "changed",
      summary: `${who.name} on "${what.name}" set to ${formatFte(input.mfte)} from ${day(input.today)}`,
    });
  });
}

/** Saves a plan worked out from `rows`, for one person, work item and scenario or the real plan. */
export function applyAllocationChanges(ctx: ServiceContext, changes: readonly RowChange[], rows: readonly (typeof allocation.$inferSelect)[], target: { personId: string; workItemId: string; scenarioId: string | null }): void {
  for (const change of changes) {
    switch (change.type) {
      case "end":
        ctx.db.update(allocation).set({ endDate: change.endDate }).where(eq(allocation.id, change.id)).run();
        break;
      case "update":
        ctx.db.update(allocation).set({ mfte: change.mfte }).where(eq(allocation.id, change.id)).run();
        break;
      case "delete":
        ctx.db.delete(allocation).where(eq(allocation.id, change.id)).run();
        break;
      case "create":
        ctx.db
          .insert(allocation)
          .values({
            id: ctx.newId(),
            ...target,
            startDate: change.startDate,
            endDate: change.endDate,
            mfte: change.mfte,
            note: rows.find((row) => row.id === change.fromId)?.note ?? "",
            createdAt: ctx.now(),
          })
          .run();
        break;
    }
  }
}

export function requireFromToday(startDate: string, endDate: string | null, today: string): void {
  if (startDate < today) throw new DomainError(`A change can't start before today, ${day(today)}. Earlier dates stay as the plan stood.`);
  if (endDate !== null && endDate < startDate) throw new DomainError("The period ends before it starts.");
}

export function periodWords(startDate: string, endDate: string | null): string {
  return endDate === null ? `from ${day(startDate)}` : `from ${day(startDate)} to ${day(endDate)}`;
}

/** Records one value over a period of the real plan, however it falls across what's there. The past isn't reachable. */
export function setAllocationPeriod(ctx: ServiceContext, input: { personId: string; workItemId: string; startDate: string; endDate: string | null; mfte: number; today: string }): void {
  inTransaction(ctx, (tx) => {
    requireFromToday(input.startDate, input.endDate, input.today);
    const who = tx.db.select({ name: person.name, archivedAt: person.archivedAt }).from(person).where(eq(person.id, input.personId)).get();
    const what = tx.db.select({ name: workItem.name, archivedAt: workItem.archivedAt }).from(workItem).where(eq(workItem.id, input.workItemId)).get();
    if (!who) throw new DomainError(`Person ${input.personId} not found`);
    if (!what) throw new DomainError(`Work item ${input.workItemId} not found`);
    if (who.archivedAt !== null) throw new DomainError(`${who.name} is archived. Bring them back to plan their time.`);
    if (what.archivedAt !== null) throw new DomainError(`"${what.name}" is archived. Bring it back to plan time on it.`);

    const rows = tx.db
      .select()
      .from(allocation)
      .where(and(eq(allocation.personId, input.personId), eq(allocation.workItemId, input.workItemId), isNull(allocation.scenarioId)))
      .all();
    const changes = paintPeriod(rows, input);
    if (changes.length === 0) return;
    applyAllocationChanges(tx, changes, rows, { personId: input.personId, workItemId: input.workItemId, scenarioId: null });
    logChange(tx, {
      entityType: "allocation",
      entityId: input.personId,
      workItemId: input.workItemId,
      action: "changed",
      summary: `${who.name} on "${what.name}" set to ${formatFte(input.mfte)} ${periodWords(input.startDate, input.endDate)}`,
    });
  });
}

/** Same for what a work item needs. Skill-specific requirements are separate and left alone. */
export function setRequirementPeriod(ctx: ServiceContext, input: { workItemId: string; startDate: string; endDate: string | null; mfte: number; today: string }): void {
  inTransaction(ctx, (tx) => {
    requireFromToday(input.startDate, input.endDate, input.today);
    const what = tx.db.select({ name: workItem.name }).from(workItem).where(eq(workItem.id, input.workItemId)).get();
    if (!what) throw new DomainError(`Work item ${input.workItemId} not found`);

    const rows = tx.db
      .select()
      .from(requirement)
      .where(and(eq(requirement.workItemId, input.workItemId), isNull(requirement.skillId)))
      .all();
    const changes = paintPeriod(rows, input);
    if (changes.length === 0) return;
    for (const change of changes) {
      switch (change.type) {
        case "end":
          tx.db.update(requirement).set({ endDate: change.endDate }).where(eq(requirement.id, change.id)).run();
          break;
        case "update":
          tx.db.update(requirement).set({ mfte: change.mfte }).where(eq(requirement.id, change.id)).run();
          break;
        case "delete":
          tx.db.delete(requirement).where(eq(requirement.id, change.id)).run();
          break;
        case "create":
          tx.db
            .insert(requirement)
            .values({
              id: tx.newId(),
              workItemId: input.workItemId,
              startDate: change.startDate,
              endDate: change.endDate,
              mfte: change.mfte,
              note: rows.find((row) => row.id === change.fromId)?.note ?? "",
              createdAt: tx.now(),
            })
            .run();
          break;
      }
    }
    logChange(tx, {
      entityType: "requirement",
      entityId: input.workItemId,
      workItemId: input.workItemId,
      action: "changed",
      summary: `Requirement on "${what.name}" set to ${formatFte(input.mfte)} ${periodWords(input.startDate, input.endDate)}`,
    });
  });
}

/** Same rule for what a work item needs. Skill-specific requirements are separate and left alone. */
export function setRequirementFromToday(ctx: ServiceContext, input: { workItemId: string; mfte: number; today: string }): void {
  inTransaction(ctx, (tx) => {
    const rows = tx.db
      .select()
      .from(requirement)
      .where(and(eq(requirement.workItemId, input.workItemId), isNull(requirement.skillId)))
      .all();
    const changes = planChangeFromToday(rows, input.mfte, input.today);
    if (changes.length === 0) return;
    for (const change of changes) {
      switch (change.type) {
        case "end":
          tx.db.update(requirement).set({ endDate: change.endDate }).where(eq(requirement.id, change.id)).run();
          break;
        case "update":
          tx.db.update(requirement).set({ mfte: change.mfte }).where(eq(requirement.id, change.id)).run();
          break;
        case "delete":
          tx.db.delete(requirement).where(eq(requirement.id, change.id)).run();
          break;
        case "create":
          tx.db
            .insert(requirement)
            .values({ id: tx.newId(), workItemId: input.workItemId, startDate: change.startDate, endDate: change.endDate, mfte: change.mfte, createdAt: tx.now() })
            .run();
          break;
      }
    }
    logChange(tx, {
      entityType: "requirement",
      entityId: input.workItemId,
      workItemId: input.workItemId,
      action: "changed",
      summary: `Requirement set to ${formatFte(input.mfte)} from ${day(input.today)}`,
    });
  });
}

/** The follow-up to a NO-GO or PIVOT: everyone's time comes off this item from today. Returns how many people. */
export function releaseAllocations(ctx: ServiceContext, workItemId: string, today: string): number {
  return inTransaction(ctx, (tx) => {
    const what = tx.db.select({ name: workItem.name }).from(workItem).where(eq(workItem.id, workItemId)).get();
    if (!what) throw new DomainError(`Work item ${workItemId} not found`);
    const realPlan = and(eq(allocation.workItemId, workItemId), isNull(allocation.scenarioId));
    const people = new Set(tx.db.select({ personId: allocation.personId }).from(allocation).where(realPlan).all().map((row) => row.personId));
    const released = new Set<string>();

    // Time that hasn't started yet goes altogether, so this is the only record there'll be of it.
    const planned = tx.db
      .select({ row: allocation, name: person.name })
      .from(allocation)
      .innerJoin(person, eq(person.id, allocation.personId))
      .where(and(realPlan, gt(allocation.startDate, today)))
      .all();
    for (const { row, name } of planned) {
      tx.db.delete(allocation).where(eq(allocation.id, row.id)).run();
      logChange(tx, {
        entityType: "allocation",
        entityId: row.personId,
        workItemId,
        action: "released",
        summary: `Released ${name} from "${what.name}": ${formatFte(row.mfte)} planned from ${day(row.startDate)} removed`,
      });
      released.add(row.personId);
    }

    for (const personId of people) {
      const rows = tx.db.select().from(allocation).where(and(realPlan, eq(allocation.personId, personId))).all();
      if (planChangeFromToday(rows, 0, today).length === 0) continue;
      setAllocationFromToday(tx, { personId, workItemId, mfte: 0, today });
      released.add(personId);
    }
    return released.size;
  });
}
