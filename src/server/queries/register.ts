// Read models for Risks & Decisions, across the whole portfolio.
import { count, desc, eq } from "drizzle-orm";
import type { RiskFacts } from "@/domain/risks";
import type { ChangeOrigin, RiskStatus } from "@/domain/vocabulary";
import type { Db } from "@/server/db/client";
import { changeEvent, decisionLog, gateDecision, person, risk } from "@/server/db/schema";
import { formRevision } from "@/server/revision";
import { toDecisionEntries, type DecisionEntry, type WorkItemRef, workItemRef } from "./details";

export interface RiskRegisterRow extends RiskFacts {
  revision: string;
  ownerName: string | null;
  mitigation: string;
  workItem: WorkItemRef;
  isArchived: boolean;
}

/** Risks whose work has been archived stay on that item's own page, and leave the register with it. */
export function getRiskRegister(db: Db): RiskRegisterRow[] {
  const people = new Map(db.select({ id: person.id, name: person.name }).from(person).all().map((row) => [row.id, row.name]));
  return db
    .select()
    .from(risk)
    .all()
    .flatMap((row): RiskRegisterRow[] => {
      const parent = workItemRef(db, row.workItemId);
      if (!parent || parent.isArchived) return [];
      return [
        {
          id: row.id,
          revision: formRevision(db, "risk", row.id),
          workItemId: row.workItemId,
          description: row.description,
          probability: row.probability,
          impact: row.impact,
          ownerId: row.ownerId,
          ownerName: row.ownerId === null ? null : (people.get(row.ownerId) ?? null),
          mitigation: row.mitigation,
          status: row.status as RiskStatus,
          reviewDate: row.reviewDate,
          workItem: parent,
          isArchived: row.archivedAt !== null,
        },
      ];
    });
}

/** Every decision, gate or otherwise, archived work included: history doesn't leave when work is restructured. */
export function getDecisionLog(db: Db): DecisionEntry[] {
  return toDecisionEntries(db, db.select().from(decisionLog).all(), db.select().from(gateDecision).all());
}

export interface ActivityEntry {
  id: string;
  occurredAt: string;
  entityType: string;
  entityId: string;
  summary: string;
  isByAi: boolean;
  workItem: WorkItemRef | null;
}

export interface ActivityPage {
  entries: ActivityEntry[];
  total: number;
}

/** Newest first. `origin` limits it to changes made by people or by an AI; null means both. */
export function getActivity(db: Db, limit: number, origin: ChangeOrigin | null = null): ActivityPage {
  const isWanted = origin === null ? undefined : eq(changeEvent.origin, origin);
  const rows = db.select().from(changeEvent).where(isWanted).orderBy(desc(changeEvent.occurredAt), desc(changeEvent.id)).limit(limit).all();
  return {
    total: db.select({ total: count() }).from(changeEvent).where(isWanted).get()?.total ?? 0,
    entries: rows.map((row) => ({
      id: row.id,
      occurredAt: row.occurredAt,
      entityType: row.entityType,
      entityId: row.entityId,
      summary: row.summary,
      isByAi: row.origin === "ai",
      workItem: row.workItemId === null ? null : workItemRef(db, row.workItemId),
    })),
  };
}
