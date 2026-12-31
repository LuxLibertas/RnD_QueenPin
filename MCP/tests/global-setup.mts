import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestProject } from "vitest/node";
import { addDays, localCalendarDate } from "@/domain/calendar-date";
import { applyMigrations } from "@/server/db/migrate";
import { seedDatabase } from "@/server/seed/seed";
import { createDatabase, openSqlite } from "../../src/server/db/client";
import { makeAwkward } from "./awkward.mts";

export type Template = "demo" | "empty" | "awkward";

declare module "vitest" {
  interface ProvidedContext {
    templates: Record<Template, string>;
  }
}

const MIGRATIONS = path.resolve(import.meta.dirname, "../../migrations");

/** The demo portfolio, an empty one, and the demo with awkward records added, made by the app's own code. Tests work on copies. */
export default function setup(project: TestProject): () => void {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "queenpin-mcp-templates-"));
  const at = (name: Template) => path.join(folder, `${name}.sqlite`);
  const templates: Record<Template, string> = { demo: at("demo"), empty: at("empty"), awkward: at("awkward") };
  const today = localCalendarDate(new Date());
  // QueenPin v0.1.0's demo data can't be made on the 31st of a month: one of its costs then lands twice in one month.
  const demoDay = today.endsWith("-31") ? addDays(today, -1) : today;
  for (const [kind, file] of Object.entries(templates)) {
    const sqlite = openSqlite(file);
    applyMigrations(sqlite, MIGRATIONS);
    if (kind !== "empty") seedDatabase(createDatabase(sqlite), demoDay);
    if (kind === "awkward") makeAwkward(createDatabase(sqlite), today);
    sqlite.close();
  }
  project.provide("templates", templates);
  return () => fs.rmSync(folder, { recursive: true, force: true });
}
