// The other side of every parity test: the same workspace read with the app's own functions, never the extension's.
import { localCalendarDate, type CalendarDate } from "@/domain/calendar-date";
import { formatCapacity } from "@/domain/capacity";
import type { PortfolioSnapshot } from "@/domain/portfolio";
import type { AppSettings } from "@/domain/settings";
import { withConnection, type Db, type Sqlite } from "@/server/db/client";
import { getPortfolioSnapshot } from "@/server/queries/portfolio";
import { getSettings } from "@/server/queries/settings";
import { createDatabase } from "../../src/server/db/client";
import type { Template } from "./global-setup.mts";
import { call, direct, workspace, type TestWorkspace } from "./helpers.mts";

/** Answers are compared field by field, so tests read them loosely, as an agent would. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Loose = any;

export interface Sides extends TestWorkspace {
  sqlite: Sqlite;
  db: Db;
  snapshot: PortfolioSnapshot;
  settings: AppSettings;
  today: CalendarDate;
  capacity: (mfte: number) => string;
  ask: (name: string, input?: Record<string, unknown>) => Promise<Loose>;
  /** Runs one of the app's pages on this workspace. */
  onPage: <T>(work: () => T | Promise<T>) => Promise<T>;
}

export function bothSides(template: Template): Sides {
  const place = workspace(template);
  const sqlite = direct(place.file);
  const db = createDatabase(sqlite);
  const settings = getSettings(db);
  return {
    ...place,
    sqlite,
    db,
    settings,
    snapshot: getPortfolioSnapshot(db),
    today: localCalendarDate(new Date()),
    capacity: (mfte) => formatCapacity(mfte, settings.capacityDisplay, settings.standardHoursPerWeek),
    ask: (name, input = {}) => call<Loose>(place.location, name, name.startsWith("list_") || ["find_items", "get_resources", "get_register", "analyse_dependencies"].includes(name) ? { limit: 100, ...input } : input),
    onPage: async (work) => withConnection({ sqlite, db, filePath: place.file }, async () => work()),
  };
}

export const TEMPLATES = ["demo", "empty", "awkward"] as const;
export const idsOf = (rows: readonly { id: string }[]) => rows.map((row) => row.id);
