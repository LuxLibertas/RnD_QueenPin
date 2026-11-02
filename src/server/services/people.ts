import { eq } from "drizzle-orm";
import { formatCalendarDate as day } from "@/domain/calendar-date";
import { formatFte } from "@/domain/capacity";
import type { UnavailabilityKind } from "@/domain/vocabulary";
import { person, personSkill, skill, unavailability } from "@/server/db/schema";
import { UNAVAILABILITY_LABELS } from "@/ui/labels";
import { DomainError, inTransaction, logChange, type ServiceContext } from "./context";

export function ensureSkill(ctx: ServiceContext, name: string): string {
  const existing = ctx.db.select({ id: skill.id }).from(skill).where(eq(skill.name, name)).get();
  if (existing) return existing.id;
  const id = ctx.newId();
  ctx.db.insert(skill).values({ id, name }).run();
  return id;
}

export interface CreatePersonInput {
  name: string;
  role: string;
  capacityMfte: number;
  skills?: string[];
  notes?: string;
}

export function createPerson(ctx: ServiceContext, input: CreatePersonInput): string {
  return inTransaction(ctx, (tx) => {
    const id = tx.newId();
    tx.db
      .insert(person)
      .values({
        id,
        name: input.name,
        role: input.role,
        capacityMfte: input.capacityMfte,
        notes: input.notes ?? "",
        createdAt: tx.now(),
      })
      .run();
    for (const name of input.skills ?? []) {
      tx.db.insert(personSkill).values({ personId: id, skillId: ensureSkill(tx, name) }).run();
    }
    logChange(tx, {
      entityType: "person",
      entityId: id,
      workItemId: null,
      action: "created",
      summary: `Added ${input.name} (${input.role})`,
    });
    return id;
  });
}

export interface AddUnavailabilityInput {
  personId: string;
  kind: UnavailabilityKind;
  startDate: string;
  endDate: string | null;
  capacityLostPermille?: number;
  note?: string;
}

export function addUnavailability(ctx: ServiceContext, input: AddUnavailabilityInput): string {
  return inTransaction(ctx, (tx) => {
    const id = tx.newId();
    tx.db
      .insert(unavailability)
      .values({
        id,
        personId: input.personId,
        kind: input.kind,
        startDate: input.startDate,
        endDate: input.endDate,
        capacityLostPermille: input.capacityLostPermille ?? 1000,
        note: input.note ?? "",
        createdAt: tx.now(),
      })
      .run();
    logChange(tx, {
      entityType: "unavailability",
      entityId: id,
      workItemId: null,
      action: "created",
      summary: `Recorded ${UNAVAILABILITY_LABELS[input.kind]} from ${day(input.startDate)}`,
    });
    return id;
  });
}

export interface PersonEdit {
  name: string;
  role: string;
  capacityMfte: number;
  notes: string;
  skills: readonly string[];
}

export function updatePerson(ctx: ServiceContext, personId: string, edit: PersonEdit): void {
  inTransaction(ctx, (tx) => {
    const current = tx.db.select().from(person).where(eq(person.id, personId)).get();
    if (!current) throw new DomainError(`Person ${personId} not found`);
    tx.db.update(person).set({ name: edit.name, role: edit.role, capacityMfte: edit.capacityMfte, notes: edit.notes }).where(eq(person.id, personId)).run();
    tx.db.delete(personSkill).where(eq(personSkill.personId, personId)).run();
    for (const name of new Set(edit.skills)) {
      tx.db.insert(personSkill).values({ personId, skillId: ensureSkill(tx, name) }).run();
    }
    logChange(tx, {
      entityType: "person",
      entityId: personId,
      workItemId: null,
      action: "edited",
      summary: current.capacityMfte === edit.capacityMfte ? `Edited ${edit.name}` : `${edit.name}'s capacity changed from ${formatFte(current.capacityMfte)} to ${formatFte(edit.capacityMfte)}`,
    });
  });
}

export function archivePerson(ctx: ServiceContext, personId: string, why: string): void {
  inTransaction(ctx, (tx) => {
    const current = tx.db.select().from(person).where(eq(person.id, personId)).get();
    if (!current) throw new DomainError(`Person ${personId} not found`);
    tx.db.update(person).set({ archivedAt: tx.now() }).where(eq(person.id, personId)).run();
    logChange(tx, { entityType: "person", entityId: personId, workItemId: null, action: "archived", summary: `Archived ${current.name}: ${why}` });
  });
}

export function unarchivePerson(ctx: ServiceContext, personId: string): void {
  inTransaction(ctx, (tx) => {
    const current = tx.db.select().from(person).where(eq(person.id, personId)).get();
    if (!current) throw new DomainError(`Person ${personId} not found`);
    tx.db.update(person).set({ archivedAt: null }).where(eq(person.id, personId)).run();
    logChange(tx, { entityType: "person", entityId: personId, workItemId: null, action: "unarchived", summary: `Brought ${current.name} back from the archive` });
  });
}

export function removeUnavailability(ctx: ServiceContext, unavailabilityId: string): void {
  inTransaction(ctx, (tx) => {
    const row = tx.db.select().from(unavailability).where(eq(unavailability.id, unavailabilityId)).get();
    if (!row) throw new DomainError(`Unavailability ${unavailabilityId} not found`);
    tx.db.delete(unavailability).where(eq(unavailability.id, unavailabilityId)).run();
    logChange(tx, { entityType: "unavailability", entityId: unavailabilityId, workItemId: null, action: "removed", summary: `Removed ${UNAVAILABILITY_LABELS[row.kind as UnavailabilityKind]} from ${day(row.startDate)}` });
  });
}
