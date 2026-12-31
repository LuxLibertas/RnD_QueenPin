import { randomUUID } from "node:crypto";
import type { AppDatabase, Db } from "@/server/db/client";
import { changeEvent } from "@/server/db/schema";
import type { ChangeEntityType, ChangeOrigin } from "@/domain/vocabulary";

/** A rule of the domain was broken by the request. The message is safe to show to the user. */
export class DomainError extends Error {}

/** Everything a service needs from outside. Injecting the clock and ids lets the seed replay history. */
export interface ServiceContext {
  db: Db;
  now: () => string;
  newId: () => string;
  /** Kept with every history entry, for good. */
  origin: ChangeOrigin;
}

export function createServiceContext(db: AppDatabase, origin: ChangeOrigin = "person"): ServiceContext {
  return { db, now: () => new Date().toISOString(), newId: () => randomUUID(), origin };
}

export function inTransaction<T>(ctx: ServiceContext, work: (tx: ServiceContext) => T): T {
  return ctx.db.transaction((db) => work({ ...ctx, db }));
}

export interface ChangeInput {
  entityType: ChangeEntityType;
  entityId: string;
  workItemId: string | null;
  action: string;
  summary: string;
  /** False for edits that shouldn't reset an item's "last updated" age. */
  isSignificant?: boolean;
}

export function logChange(ctx: ServiceContext, change: ChangeInput): void {
  ctx.db
    .insert(changeEvent)
    .values({
      id: ctx.newId(),
      occurredAt: ctx.now(),
      entityType: change.entityType,
      entityId: change.entityId,
      workItemId: change.workItemId,
      action: change.action,
      summary: change.summary,
      isSignificant: change.isSignificant === false ? 0 : 1,
      origin: ctx.origin,
    })
    .run();
}
