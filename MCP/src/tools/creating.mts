// Creating a record once. An AI app may send a request twice, and two records alike are hard to tell apart later.
import { createHash } from "node:crypto";
import { z } from "zod";
import type { ChangeEntityType } from "@/domain/vocabulary";
import { AI_ID_PREFIX } from "../ai-label.mts";
import { ChangeRefused, type Change } from "../changes.mts";
import { findRecord } from "../records.mts";
import { RECORD_KINDS } from "../revision.mts";
import { saveNow, savedView, type ChangeContext } from "./change-tool.mts";

const SAME_REQUEST_MS = 24 * 60 * 60 * 1000;

export const ALLOW_DUPLICATE = z.boolean().default(false).describe("True only if the user wants a second one after hearing that it already exists");

/** The same request always gives the same tag, which its history entry then carries. */
function tagFor(request: object): string {
  return `${createHash("sha256").update(JSON.stringify(request)).digest("hex").slice(0, 12)}-`;
}

function createdEarlier({ sqlite }: Change, entityType: ChangeEntityType, tag: string): string | undefined {
  const start = `${AI_ID_PREFIX}${tag}`;
  return sqlite
    .prepare<unknown[], string>(`SELECT entity_id FROM change_event WHERE substr(id, 1, ?) = ? AND entity_type = ? AND action = 'created' AND occurred_at >= ? ORDER BY rowid DESC LIMIT 1`)
    .pluck()
    .get(start.length, start, entityType, new Date(Date.now() - SAME_REQUEST_MS).toISOString());
}

/** Not every action says what it made, but the history always does. */
function createdNow({ sqlite }: Change, entityType: ChangeEntityType): string {
  const id = sqlite.prepare<unknown[], string>(`SELECT entity_id FROM change_event WHERE entity_type = ? AND action = 'created' ORDER BY rowid DESC LIMIT 1`).pluck().get(entityType);
  if (id === undefined) throw new Error(`The app recorded no new ${entityType}`);
  return id;
}

export interface Creation {
  entityType: ChangeEntityType;
  /** As in "an objective". */
  noun: string;
  /** Everything the caller sent. The same again within a day is taken for the same request. Its trace stays in the history, so null for money. */
  request: object | null;
  allowDuplicate: boolean;
  /** Live records it would be confused with, by the text people know them by. */
  others: (change: Change) => { id: string; name: string }[];
  name: string;
  /** Checks, then runs the app's action. */
  create: (change: Change) => Promise<unknown>;
  /** What the answer says about the record. */
  view: (change: Change, id: string) => Record<string, unknown>;
  /** The fields the caller left to the app's starting values. */
  leftOut?: readonly string[];
  toReverse?: string;
}

const plain = (text: string) => text.trim().toLowerCase();

export async function createOnce(context: ChangeContext, { entityType, noun, request, allowDuplicate, others, name, create, view, leftOut = [], toReverse = "Archive it with archive_item. Nothing in QueenPin is deleted." }: Creation): Promise<Record<string, unknown>> {
  const tag = request === null ? "" : tagFor({ entityType, request });
  const done = await saveNow(
    context,
    async (change) => {
      const earlier = allowDuplicate || request === null ? undefined : createdEarlier(change, entityType, tag);
      if (earlier !== undefined) return { isNew: false, isArchived: findRecord(change, RECORD_KINDS, earlier).isArchived, facts: view(change, earlier) };
      const same = allowDuplicate ? undefined : others(change).find((row) => plain(row.name) === plain(name));
      if (same !== undefined) throw new ChangeRefused(`There is already ${noun} called "${same.name}" (id ${same.id}), so nothing was created. Ask the user whether they meant that one. If they want both, call again with allowDuplicate true.`);
      await create(change);
      return { isNew: true, isArchived: false, facts: view(change, createdNow(change, entityType)) };
    },
    tag,
  );
  const { isNew, isArchived, facts } = done.result;
  if (!isNew) return { created: false, note: `The same request already created this in the last 24 hours, so nothing new was made.${isArchived ? " It has been archived since. archive_item can bring it back." : ""} If the user wants another, call again with allowDuplicate true.`, ...facts };
  return { created: true, ...facts, ...(leftOut.length === 0 ? {} : { startingValuesUsedFor: leftOut }), ...savedView(done), toReverse };
}

/** Which of these the caller didn't send. An owner reads better without "Id". */
export function notGiven(given: object, fields: readonly string[]): string[] {
  const values: Record<string, unknown> = { ...given };
  return fields.filter((field) => values[field] === undefined).map((field) => field.replace(/Id$/, ""));
}
