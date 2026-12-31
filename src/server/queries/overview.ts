import { and, count, eq, isNull, type SQL } from "drizzle-orm";
import type { SQLiteTable } from "drizzle-orm/sqlite-core";
import { schemaVersion } from "@/server/db/migrate";
import { schemaDifferences } from "@/server/db/schema-check";
import type { Db, Sqlite } from "@/server/db/client";
import { allocation, gate, gateDecision, milestone, person, risk, workItem } from "@/server/db/schema";
import { migrationsDir } from "@/server/paths";
import { tableRowCounts } from "@/server/data-transfer/tables";

export interface PortfolioCounts {
  objectives: number;
  projects: number;
  milestones: number;
  gates: number;
  gateDecisions: number;
  people: number;
  allocations: number;
  risks: number;
}

function countRows(db: Db, table: SQLiteTable, where?: SQL): number {
  return db.select({ value: count() }).from(table).where(where).get()?.value ?? 0;
}

/** Live records only: archived items stay in the database but out of active views. */
export function getPortfolioCounts(db: Db): PortfolioCounts {
  return {
    objectives: countRows(db, workItem, and(eq(workItem.kind, "objective"), isNull(workItem.archivedAt))),
    projects: countRows(db, workItem, and(eq(workItem.kind, "project"), isNull(workItem.archivedAt))),
    milestones: countRows(db, milestone, isNull(milestone.archivedAt)),
    gates: countRows(db, gate, isNull(gate.archivedAt)),
    gateDecisions: countRows(db, gateDecision),
    people: countRows(db, person, isNull(person.archivedAt)),
    allocations: countRows(db, allocation, isNull(allocation.scenarioId)),
    risks: countRows(db, risk, isNull(risk.archivedAt)),
  };
}

export interface DatabaseStatus {
  filePath: string;
  schemaVersion: string | null;
  totalRecords: number;
  isEmpty: boolean;
  /** How its structure differs from the one this version creates. Not empty means some rules may be missing. */
  schemaDifferences: string[];
}

export function getDatabaseStatus(sqlite: Sqlite, filePath: string): DatabaseStatus {
  const totalRecords = Object.values(tableRowCounts(sqlite)).reduce((total, rows) => total + rows, 0);
  return {
    filePath,
    schemaVersion: schemaVersion(sqlite, migrationsDir()),
    totalRecords,
    isEmpty: totalRecords === 0,
    schemaDifferences: schemaDifferences(sqlite, migrationsDir()),
  };
}
