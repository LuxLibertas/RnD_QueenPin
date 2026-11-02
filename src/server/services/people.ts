import { eq } from "drizzle-orm";
import type { UnavailabilityKind } from "@/domain/vocabulary";
import { person, personSkill, skill, unavailability } from "@/server/db/schema";
import { inTransaction, logChange, type ServiceContext } from "./context";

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
      summary: `Recorded ${input.kind} from ${input.startDate}`,
    });
    return id;
  });
}
