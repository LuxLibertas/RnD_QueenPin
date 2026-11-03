import { isNull } from "drizzle-orm";
import { isCurrentWork, type WorkItemFacts } from "@/domain/portfolio";
import type { ConsumptionFacts } from "@/domain/resource-consumption";
import type { WorkItemKind } from "@/domain/vocabulary";
import type { Db } from "@/server/db/client";
import { actualConsumption, allocation, person, requirement, workItem } from "@/server/db/schema";

/**
 * Everything the planned-against-actual report reads. Unlike the portfolio snapshot it keeps archived work and people,
 * because time spent on them was still spent.
 */
export function getConsumptionFacts(db: Db): ConsumptionFacts {
  return {
    people: db
      .select()
      .from(person)
      .all()
      .map((row) => ({ id: row.id, name: row.name, isArchived: row.archivedAt !== null })),
    workItems: db
      .select()
      .from(workItem)
      .all()
      .map((row) => ({ id: row.id, name: row.name, kind: row.kind as WorkItemKind, isArchived: row.archivedAt !== null, isCurrent: row.archivedAt === null && isCurrentWork({ status: row.status as WorkItemFacts["status"] }) })),
    allocations: db
      .select()
      .from(allocation)
      .where(isNull(allocation.scenarioId))
      .all()
      .map((row) => ({ personId: row.personId, workItemId: row.workItemId, start: row.startDate, end: row.endDate, mfte: row.mfte })),
    requirements: db
      .select()
      .from(requirement)
      .all()
      .map((row) => ({ workItemId: row.workItemId, skillId: row.skillId, start: row.startDate, end: row.endDate, mfte: row.mfte })),
    corrections: db.select().from(actualConsumption).all(),
  };
}
