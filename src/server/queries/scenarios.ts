import { asc, desc, eq } from "drizzle-orm";
import type { ScenarioRow } from "@/domain/scenario";
import type { ScenarioStatus } from "@/domain/vocabulary";
import type { Db } from "@/server/db/client";
import { allocation, person, scenario, workItem } from "@/server/db/schema";

export interface ScenarioLine extends ScenarioRow {
  personName: string;
  workItemName: string;
  workItemKind: "objective" | "project";
  note: string;
}

export interface ScenarioRecord {
  id: string;
  name: string;
  description: string;
  status: ScenarioStatus;
  createdAt: string;
  resolvedAt: string | null;
}

export interface ScenarioSummary extends ScenarioRecord {
  lineCount: number;
}

function toRecord(row: typeof scenario.$inferSelect): ScenarioRecord {
  return { id: row.id, name: row.name, description: row.description, status: row.status as ScenarioStatus, createdAt: row.createdAt, resolvedAt: row.resolvedAt };
}

export function loadScenarioRows(db: Db, scenarioId: string): ScenarioLine[] {
  return db
    .select({ row: allocation, personName: person.name, workItemName: workItem.name, workItemKind: workItem.kind })
    .from(allocation)
    .innerJoin(person, eq(person.id, allocation.personId))
    .innerJoin(workItem, eq(workItem.id, allocation.workItemId))
    .where(eq(allocation.scenarioId, scenarioId))
    .orderBy(asc(person.name), asc(workItem.name), asc(allocation.startDate))
    .all()
    .map(({ row, personName, workItemName, workItemKind }) => ({
      id: row.id,
      personId: row.personId,
      workItemId: row.workItemId,
      startDate: row.startDate,
      endDate: row.endDate,
      mfte: row.mfte,
      note: row.note,
      personName,
      workItemName,
      workItemKind: workItemKind as ScenarioLine["workItemKind"],
    }));
}

/** Newest first, with any still open ahead of those already settled. */
export function listScenarios(db: Db): ScenarioSummary[] {
  const rows = db.select().from(scenario).orderBy(desc(scenario.createdAt)).all();
  const lines = db.select({ scenarioId: allocation.scenarioId }).from(allocation).all();
  return rows
    .map((row) => ({ ...toRecord(row), lineCount: lines.filter((line) => line.scenarioId === row.id).length }))
    .sort((a, b) => Number(a.status !== "open") - Number(b.status !== "open"));
}

export function getScenario(db: Db, id: string): (ScenarioRecord & { lines: ScenarioLine[] }) | null {
  const row = db.select().from(scenario).where(eq(scenario.id, id)).get();
  return row ? { ...toRecord(row), lines: loadScenarioRows(db, id) } : null;
}
