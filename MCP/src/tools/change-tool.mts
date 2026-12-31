// What every tool that changes something is built from.
import type { ToolAnnotations } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { Db } from "@/server/db/client";
import { listPeopleOptions } from "@/server/queries/details";
import { changeWorkspace, type Change, type Changed } from "../changes.mts";
import type { Effect, PermanentChange, Previews } from "../previews.mts";
import { checkPerson, type FieldChange } from "../records.mts";
import { ToolInputError, type ToolContext } from "./shared.mts";

export interface ChangeContext extends ToolContext {
  previews: Previews;
  /** This call's own: says when the user has stopped it. */
  signal?: AbortSignal;
}

export type PersonsReply = { action: "accept" | "decline" | "cancel"; approve: boolean };

/** The person in front of the AI app, as far as that app lets the server reach them. */
export interface Person {
  canBeAsked: boolean;
  /** Their answer to the question of this name, or null if there's none. */
  replyTo: (name: string) => PersonsReply | null;
}

/** Returned instead of an answer. The server puts it to the person, then calls the tool again with their reply. */
export class Question {
  constructor(
    readonly name: string,
    readonly text: string,
  ) {}
}

type Answer = Record<string, unknown>;

export interface ChangeTool<Input extends z.ZodObject = z.ZodObject> {
  name: string;
  title: string;
  description: string;
  input: Input;
  annotations: ToolAnnotations;
  /** Offered only with finance on. */
  isFinance?: boolean;
  run: (context: ChangeContext, input: z.output<Input>, person: Person) => Promise<Answer | Question>;
}

/** Checks the arguments' types against the schema, then forgets them so that tools can sit in one list. */
export function changeTool<Input extends z.ZodObject>(tool: ChangeTool<Input>): ChangeTool {
  return { ...tool, run: (context, input, person) => tool.run(context, tool.input.parse(input), person) } satisfies ChangeTool;
}

export const REVISION = z.string().min(1).describe("From the tool that reads this record, or from the last change's answer. It proves you have seen the latest version");

/** Always asked for, so that a bare "20" can't be taken for the wrong one. */
export const CAPACITY_UNIT = z.enum(["fte_percent", "hours_per_week"]).describe("What the amount is in. fte_percent: 100 is one full-time person");

export const optionalDate = (what: string) => z.string().min(1).optional().describe(`${what}, as YYYY-MM-DD`);

/** Asked for by name, because the app's form fills in the gate's owner, and that isn't something the user has said. */
export const DECIDED_BY = z.string().min(1).optional().describe('Who decided: a person\'s id, or "not_recorded". Name someone only if the user said they decided it. Owning the gate or the work doesn\'t mean that. If you don\'t know, ask');

export function decider(db: Db, decidedBy: string): { id: string | null; name: string } {
  if (decidedBy === "not_recorded") return { id: null, name: "Not recorded" };
  checkPerson(db, decidedBy, "can't be named as the one who decided");
  return { id: decidedBy, name: listPeopleOptions(db).find((person) => person.id === decidedBy)?.name ?? "" };
}

/** The app keeps these one to a line, so a line break inside one would make two of it. */
export function oneToALine(items: readonly string[], what: string): string {
  const broken = items.find((item) => /[\r\n]/.test(item) || item.trim() === "");
  if (broken !== undefined) throw new ToolInputError(`Each ${what} has to be one line of text, so nothing was saved. Send several as separate items.`);
  return items.join("\n");
}

/** A field given and cleared at once has no clear meaning. */
export function refuseBoth(clear: readonly string[], given: object): void {
  const values: Record<string, unknown> = { ...given };
  const both = clear.find((field) => values[field] !== undefined);
  if (both !== undefined) throw new ToolInputError(`${both} is both given and cleared, so nothing was saved. Send one or the other.`);
}

export type FieldsByAction<Action extends string, Field> = Record<Action, { needs: Field[]; allows: Field[] }>;

/** One tool can take several actions, each with its own fields. A field an action doesn't use would be lost in silence. */
export function checkFields<Action extends string, Field extends string>(fields: FieldsByAction<Action, Field>, action: Action, given: object, always: readonly string[] = []): void {
  const { needs, allows } = fields[action];
  const sent = Object.entries(given).filter(([field, value]) => field !== "action" && value !== undefined && !(Array.isArray(value) && value.length === 0)).map(([field]) => field);
  const missing = needs.filter((field) => !sent.includes(field));
  if (missing.length > 0) throw new ToolInputError(`${action} needs ${missing.join(" and ")}, so nothing was saved.`);
  const extra = sent.find((field) => ![...always, ...needs, ...allows].includes(field));
  if (extra !== undefined) throw new ToolInputError(`${action} doesn't take ${extra}, so nothing was saved.`);
}

/** What every saved change says about itself. */
export function savedView({ history, tookBackup }: Pick<Changed<unknown>, "history" | "tookBackup">) {
  return {
    addedToHistory: history.map((entry) => entry.summary),
    ...(tookBackup ? { backup: "QueenPin's data was backed up first, because there was no backup from the last 24 hours." } : {}),
  };
}

export function saveNow<T>(context: ChangeContext, work: (change: Change) => Promise<T>, tag = ""): Promise<Changed<T>> {
  return changeWorkspace(context.location, work, { save: true, tag, signal: context.signal });
}

/** The answer to an edit made in one step. */
export function savedEdit(id: string, done: Changed<{ name: string; changed: FieldChange[]; revision: string | null }>, extra: Answer = {}): Answer {
  return { saved: true, id, ...done.result, ...extra, ...savedView(done), toReverse: "Make the change again with the values under \"before\". Both changes stay in the history." };
}

/** What a preview shows. */
export function shownBy({ result, history }: Pick<Changed<Effect>, "result" | "history">): Answer {
  return { ...result.shown, willAddToHistory: history.map((entry) => entry.summary) };
}

/** Everything a confirmed change must still do. */
export const fixedBy = (changed: Pick<Changed<Effect>, "result" | "history">) => JSON.stringify([shownBy(changed), changed.result.exactly ?? null]);

/** Does the change, undoes it, and keeps it for confirm_change. */
export async function preview(context: ChangeContext, change: PermanentChange): Promise<Answer> {
  const done = await changeWorkspace(context.location, change.work, { save: false, signal: context.signal });
  return {
    saved: false,
    ...shownBy(done),
    confirmation: context.previews.add(change, fixedBy(done)),
    next: context.config.askBeforePermanent
      ? "Nothing has changed yet. Show the user what will change. If they want it, call confirm_change with this confirmation, and QueenPin will ask them to approve it."
      : "Nothing has changed yet. Call confirm_change with this confirmation only if this is what the user asked for. The user has switched off QueenPin's own question, so nobody else will check.",
  };
}
