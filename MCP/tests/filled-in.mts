// The tools fill in the app's own forms. For each form the tests make one real change with a tool, and compare what was
// sent with the form the page shows: the same fields, the same choices, and in every field the caller didn't mention,
// the value the page would have sent.
import { expect } from "vitest";
import { z } from "zod";
import { revisionOf, type RecordKind } from "../src/revision.mts";
import { changeToolsFor } from "../src/tools/index.mts";
import { formsOn, screen, takeSent, type Form } from "./app-forms.mts";
import { bothSides, type Loose } from "./app-side.mts";
import { agentOn } from "./helpers.mts";

/** The settings form's action is the one without the usual ending. */
const nameOf = (action: string) => (action === "savePreferences" ? action : `${action}Action`);

/** Setting a baseline on creation is a commitment, so it takes a step of its own here. */
const LEFT_OUT: Record<string, string[]> = { createProjectAction: ["baselineStartDate", "baselineEndDate"], createMilestoneAction: ["baselineDate"] };

export function setUp(template: "demo" | "awkward") {
  const sides = bothSides(template);
  const { sqlite, onPage, location } = sides;
  const agent = agentOn(location);
  const idOf = (sql: string) => sqlite.prepare<[], string>(sql).pluck().get() as string;
  const revision = (kind: RecordKind, id: string) => revisionOf(sqlite, kind, id) as string;
  const forms = (file: string, id: string | null = null, search: object = {}): Promise<Form[]> =>
    onPage(async () => {
      const { default: Page } = await screen(`app/${file}/page.tsx`);
      return formsOn(await Page({ params: Promise.resolve({ id }), searchParams: Promise.resolve(search) }));
    });

  /** Makes the change, then compares each form it sent with the page's. `mentioned` are the fields the caller chose. */
  const sends = async (shown: readonly Form[], action: string, tool: string, input: Record<string, unknown>, mentioned: string[]): Promise<Record<string, string[]>> => {
    takeSent();
    const answer: Loose = await agent.act(tool, input);
    if (answer.confirmation !== undefined) await agent.act("confirm_change", { confirmation: answer.confirmation });
    const form = takeSent().find((call) => call.action === nameOf(action))?.form;
    if (form === undefined) throw new Error(`${tool} never reached ${action}`);
    const name = nameOf(action);
    // On a page with one form per record, the hidden fields say which is which. The one that says most fits best.
    const hidden = (candidate: Form) => Object.values(candidate.fields).filter(({ type }) => type === "Hidden").length;
    const page = [...shown].sort((a, b) => hidden(b) - hidden(a)).find((candidate) => candidate.action === name && Object.entries(candidate.fields).every(([field, { type, starts }]) => type !== "Hidden" || form[field]?.[0] === starts));
    if (page === undefined) throw new Error(`No page shows the form for ${action}`);

    const canBeAbsent = Object.entries(page.fields).filter(([field, { type }]) => type.startsWith("Checkbox") || LEFT_OUT[name]?.includes(field)).map(([field]) => field);
    const expected = Object.keys(page.fields).filter((field) => !canBeAbsent.includes(field) || field in form);
    expect(Object.keys(form).sort(), action).toEqual(expected.sort());
    for (const [field, { type, starts, options }] of Object.entries(page.fields)) {
      if (options !== null) for (const value of form[field] ?? []) expect(value === "" || options.includes(value), `${action}, ${field} is ${value}`).toBe(true);
      if (mentioned.includes(field) || LEFT_OUT[name]?.includes(field) || type === "Hidden") continue;
      const wanted = type === "CheckboxField" ? (starts === true ? ["on"] : undefined) : type === "CheckboxGroup" ? undefined : [starts === null ? "" : String(starts)];
      if (type === "NumberField") expect(Number(form[field]?.[0]), `${action}, ${field}`).toBeCloseTo(Number(starts), 2);
      else expect(form[field], `${action}, ${field}`).toEqual(wanted);
    }
    return form;
  };
  return { ...sides, agent, idOf, revision, forms, sends };
}

/** The choices a tool offers for one of its fields. */
export function choices(tool: string, field: string): string[] {
  const found = changeToolsFor({ allowChanges: true, includeFinance: true }).find((candidate) => candidate.name === tool);
  const schema = z.toJSONSchema(found?.input as z.ZodObject, { io: "input" }) as Loose;
  const property = field.split(".").reduce((at, name) => at.properties[name], schema);
  return property.enum ?? property.items.enum;
}

export const optionsOf = (forms: readonly Form[], action: string, field: string) => forms.find((form) => form.action === nameOf(action))?.fields[field]?.options ?? [];

/** The names of the fields inside one of a tool's fields. */
export function namesIn(tool: string, field: string): string[] {
  const found = changeToolsFor({ allowChanges: true, includeFinance: true }).find((candidate) => candidate.name === tool);
  const schema = z.toJSONSchema(found?.input as z.ZodObject, { io: "input" }) as Loose;
  return Object.keys(schema.properties[field].properties);
}
