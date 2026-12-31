import fs from "node:fs";
import { z } from "zod";
import { openSqlite, type Sqlite } from "@/server/db/client";
import { applyMigrations, migrationTags, schemaVersion } from "@/server/db/migrate";
import type { ReplaceDatabaseOptions } from "./backup";
import { replaceDatabaseFile, stagedPath } from "./replace-database";
import { columnNames, dataTableNames, isDatabaseEmpty, tablesInDependencyOrder } from "./tables";

const EXPORT_FORMAT = "rnd-portfolio-export";
const EXPORT_FORMAT_VERSION = 1;

type CellValue = string | number | null;
type Row = Record<string, CellValue>;

export class ImportRejectedError extends Error {}

const exportFileSchema = z.object({
  format: z.literal(EXPORT_FORMAT),
  formatVersion: z.literal(EXPORT_FORMAT_VERSION),
  schemaVersion: z.string().min(1),
  exportedAt: z.string(),
  tables: z.record(z.string(), z.array(z.record(z.string(), z.union([z.string(), z.number(), z.null()])))),
});

export type ExportFile = z.infer<typeof exportFileSchema>;

/**
 * Full-fidelity snapshot. Rows are read in rowid order, which keeps insertion order for append-only
 * history and means a re-import exports identically.
 */
export function exportDatabase(sqlite: Sqlite, migrationsDirectory: string): ExportFile {
  const version = schemaVersion(sqlite, migrationsDirectory);
  if (version === null) throw new Error("Cannot export a database with no schema");

  const tables: ExportFile["tables"] = {};
  for (const table of dataTableNames(sqlite)) {
    const rows = sqlite.prepare(`SELECT * FROM "${table}" ORDER BY rowid`).all() as Record<string, unknown>[];
    for (const row of rows) {
      for (const [column, value] of Object.entries(row)) {
        if (value !== null && typeof value !== "string" && typeof value !== "number") {
          throw new Error(`${table}.${column} holds a value JSON can't carry (${typeof value}); export would lose data`);
        }
      }
    }
    tables[table] = rows as Row[];
  }

  return {
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    schemaVersion: version,
    exportedAt: new Date().toISOString(),
    tables,
  };
}

export function serialiseExport(file: ExportFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

export function parseExport(text: string): ExportFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new ImportRejectedError(`Not valid JSON: ${(error as Error).message}`);
  }
  const result = exportFileSchema.safeParse(raw);
  if (!result.success) {
    throw new ImportRejectedError(`Not an export from this app: ${z.prettifyError(result.error)}`);
  }
  return result.data;
}

/** Table and column names come from the database; the file's names are only checked against them. */
function insertRows(sqlite: Sqlite, file: ExportFile): void {
  const expected = dataTableNames(sqlite);
  const supplied = Object.keys(file.tables);
  const missing = expected.filter((table) => !supplied.includes(table));
  const unknown = supplied.filter((table) => !expected.includes(table));
  if (missing.length > 0 || unknown.length > 0) {
    throw new ImportRejectedError(
      `Export doesn't match schema ${file.schemaVersion} (missing: ${missing.join(", ") || "none"}; unknown: ${unknown.join(", ") || "none"})`,
    );
  }

  sqlite.transaction(() => {
    sqlite.pragma("defer_foreign_keys = ON");
    for (const table of tablesInDependencyOrder(sqlite)) {
      const rows = file.tables[table] ?? [];
      if (rows.length === 0) continue;
      const columns = columnNames(sqlite, table);
      const columnList = columns.map((column) => `"${column}"`).join(", ");
      const placeholders = columns.map(() => "?").join(", ");
      const statement = sqlite.prepare(`INSERT INTO "${table}" (${columnList}) VALUES (${placeholders})`);
      for (const row of rows) {
        const rowColumns = Object.keys(row);
        if (rowColumns.length !== columns.length || !rowColumns.every((column) => columns.includes(column))) {
          throw new ImportRejectedError(`A row in ${table} doesn't match its columns (${rowColumns.join(", ")})`);
        }
        statement.run(columns.map((column) => row[column] ?? null));
      }
    }
  })();
}

/**
 * Imports into an empty database only, so an import can never merge with or overwrite real data.
 * It builds a new file at the export's schema version, migrates that forward, and swaps it in only
 * once every check has passed. Any failure leaves the current database untouched.
 */
export function importIntoEmptyDatabase(file: ExportFile, options: ReplaceDatabaseOptions): void {
  if (!migrationTags(options.migrationsDir).includes(file.schemaVersion)) {
    throw new ImportRejectedError(`Export is from a newer version of this app (schema ${file.schemaVersion})`);
  }

  const refuseIfNotEmpty = (current: Sqlite) => {
    if (!isDatabaseEmpty(current)) throw new ImportRejectedError("Import needs an empty database. Reset first, or restore from a backup instead.");
  };
  if (fs.existsSync(options.dbPath)) {
    const current = openSqlite(options.dbPath);
    try {
      refuseIfNotEmpty(current);
    } finally {
      current.close();
    }
  }

  const staged = stagedPath(options.dbPath, "importing");
  const target = openSqlite(staged);
  try {
    applyMigrations(target, options.migrationsDir, file.schemaVersion);
    try {
      insertRows(target, file);
    } catch (error) {
      if (error instanceof ImportRejectedError) throw error;
      throw new ImportRejectedError(`Export failed the database's integrity rules: ${(error as Error).message}`);
    }
    applyMigrations(target, options.migrationsDir);
    const integrity = target.pragma("integrity_check", { simple: true });
    if (integrity !== "ok") throw new ImportRejectedError(`Integrity check failed: ${String(integrity)}`);
  } catch (error) {
    target.close();
    fs.rmSync(staged, { force: true });
    throw error;
  }
  target.close();

  try {
    // Checked again, in case something was added while the file was being built.
    replaceDatabaseFile(staged, options, refuseIfNotEmpty);
  } finally {
    fs.rmSync(staged, { force: true });
  }
}
