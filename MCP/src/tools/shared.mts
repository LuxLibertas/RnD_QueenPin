// What every read tool is built from: the session it works on, the way it's registered, and the way lists are cut.
import { inArray } from "drizzle-orm";
import { z } from "zod";
import type { CalendarDate } from "@/domain/calendar-date";
import { formatCapacity } from "@/domain/capacity";
import type { PortfolioSnapshot } from "@/domain/portfolio";
import type { SearchEntry } from "@/domain/search";
import type { AppSettings } from "@/domain/settings";
import { getConnection, type Db, type Sqlite } from "@/server/db/client";
import { changeEvent } from "@/server/db/schema";
import { getSearchIndex } from "@/server/queries/details";
import { getPageData } from "@/server/queries/page-data";
import type { ExtensionConfig } from "../config.mts";
import { FINANCE_ENTITY_TYPES, withoutFinance } from "../finance-switch.mts";
import { revisionOf, type RecordKind } from "../revision.mts";
import type { WorkspaceLocation } from "../workspace.mts";

export interface ToolContext {
  config: ExtensionConfig;
  location: WorkspaceLocation;
  /** Writes to stderr, where the host keeps its log. Standard output carries only protocol messages. */
  log: (message: string) => void;
}

/** The agent asked for something that can't be answered. The message says what to do instead. */
export class ToolInputError extends Error {}

/** One moment's view of the workspace. With finance off, the snapshot holds no money to begin with. */
export interface Session {
  config: Pick<ExtensionConfig, "includeFinance" | "allowChanges" | "askBeforePermanent">;
  db: Db;
  sqlite: Sqlite;
  filePath: string;
  snapshot: PortfolioSnapshot;
  settings: AppSettings;
  today: CalendarDate;
  /** "80% FTE" or "32 h/week", in the unit chosen in Settings. */
  capacity: (mfte: number) => string;
}

/** Runs inside readWorkspace, which supplies the connection that getPageData asks for. */
export function openSession(config: Session["config"]): Session {
  const { db, sqlite, filePath } = getConnection();
  const { snapshot, settings, today } = getPageData();
  return {
    config,
    db,
    sqlite,
    filePath,
    settings,
    today,
    snapshot: config.includeFinance ? snapshot : withoutFinance(snapshot),
    capacity: (mfte) => formatCapacity(mfte, settings.capacityDisplay, settings.standardHoursPerWeek),
  };
}

export interface ReadTool<Input extends z.ZodObject = z.ZodObject> {
  name: string;
  title: string;
  description: string;
  input: Input;
  /** Offered only with finance on. */
  isFinance?: boolean;
  /** What this tool leaves out with finance off, said in every answer it affects. */
  withheld?: string;
  run: (session: Session, input: z.output<Input>) => object;
}

/** Checks the arguments' types against the schema, then forgets them so that tools can sit in one list. */
export function readTool<Input extends z.ZodObject>(tool: ReadTool<Input>): ReadTool {
  return { ...tool, run: (session, input) => tool.run(session, tool.input.parse(input)) } satisfies ReadTool;
}

const FINANCE_OFF = "Finance is switched off for this session, so";
const HOW_TO_SWITCH = "The user can change this in the extension's settings.";

/** Every answer carries its day, and says when something was left out. */
export function runTool(tool: ReadTool, config: Session["config"], input: Record<string, unknown> = {}): Record<string, unknown> {
  const session = openSession(config);
  const result = tool.run(session, input);
  const withheld = tool.withheld !== undefined && !config.includeFinance ? { withheld: `${FINANCE_OFF} ${tool.withheld} ${HOW_TO_SWITCH}` } : {};
  return { asOf: session.today, ...result, ...withheld };
}

export function paging(defaultLimit: number) {
  return {
    limit: z.int().min(1).max(100).default(defaultLimit).describe("Most items to return"),
    offset: z.int().min(0).default(0).describe("Items to skip, to continue a list that was cut short"),
  };
}

export interface Listed<T> {
  total: number;
  shown: number;
  items: T[];
  more?: string;
}

/** One page of a list. It says when there's more, rather than letting a short list look complete. */
export function page<T>(items: readonly T[], { limit, offset }: { limit: number; offset: number }): Listed<T> {
  const kept = items.slice(offset, offset + limit);
  const next = offset + kept.length;
  return { total: items.length, shown: kept.length, items: kept, ...(kept.length > 0 && next < items.length ? { more: `Call again with offset ${next} for the next ones.` } : {}) };
}

/** The start of a list that has no offset of its own, with where to find the rest. */
export function limited<T>(items: readonly T[], limit: number, howToSeeMore: string): Listed<T> {
  const kept = items.slice(0, limit);
  return { total: items.length, shown: kept.length, items: kept, ...(kept.length < items.length ? { more: howToSeeMore } : {}) };
}

/** What a change to this record has to send back. Only worth its space when something can be done with it. */
export function revisionFor({ config, sqlite }: Pick<Session, "config" | "sqlite">, kind: RecordKind, id: string): { revision?: string | null } {
  return config.allowChanges ? { revision: revisionOf(sqlite, kind, id) } : {};
}

const TOOL_FOR = { Objective: "get_work_item", Project: "get_work_item", Milestone: "get_milestone_or_gate", Gate: "get_milestone_or_gate", Person: "get_person" } as const;

export function idOfEntry(entry: { href: string }): string {
  return entry.href.slice(entry.href.lastIndexOf("/") + 1);
}

/** Says what an id really belongs to, so a mix-up costs one more call rather than a dead end. */
export function unknownId(db: Db, id: string, wanted: string): ToolInputError {
  const found = getSearchIndex(db).find((entry) => idOfEntry(entry) === id);
  if (found !== undefined && found.type !== "Section") {
    return new ToolInputError(`There is no ${wanted} with that id. It belongs to the ${found.type.toLowerCase()} "${found.name}"${found.isArchived ? ", which is archived" : ""}. To read it, use ${TOOL_FOR[found.type]}.`);
  }
  return new ToolInputError(`There is no ${wanted} with that id. Use find_items to look up ids by name.`);
}

type ItemType = Exclude<SearchEntry["type"], "Section">;
export const WORK: readonly ItemType[] = ["Objective", "Project"];

/**
 * Refuses a filter whose id is wrong, because the empty list it would give reads as "there are none". The same goes for
 * an archived item where the list leaves those out.
 */
export function checkFilter(db: Db, id: string | undefined, types: readonly ItemType[], { hasArchived }: { hasArchived: boolean }): void {
  if (id === undefined) return;
  const found = getSearchIndex(db).find((entry) => idOfEntry(entry) === id && types.some((type) => type === entry.type));
  if (found === undefined) throw unknownId(db, id, types.map((type) => type.toLowerCase()).join(" or "));
  if (found.isArchived && !hasArchived) throw new ToolInputError(`"${found.name}" is archived, and this covers only what isn't. To read it, use ${TOOL_FOR[found.type as ItemType]}.`);
}

/** Generated history about costs, rates and budgets holds amounts, so with finance off it goes. */
export function visibleHistory<T extends { id: string }>(session: Session, entries: readonly T[]): T[] {
  if (session.config.includeFinance) return [...entries];
  const hidden = new Set(
    session.db
      .select({ id: changeEvent.id })
      .from(changeEvent)
      .where(inArray(changeEvent.entityType, [...FINANCE_ENTITY_TYPES]))
      .all()
      .map((row) => row.id),
  );
  return entries.filter((entry) => !hidden.has(entry.id));
}
