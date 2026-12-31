import { z } from "zod";
import { addUnavailabilityAction, createPersonAction, updatePersonAction } from "@/app/people/actions";
import { MFTE_PER_FTE } from "@/domain/capacity";
import { UNAVAILABILITY_KINDS } from "@/domain/vocabulary";
import { getPersonDetail } from "@/server/queries/details";
import { getSettings } from "@/server/queries/settings";
import { ChangeRefused, type Change } from "../changes.mts";
import { capacityField, edit, merged, recordToChange, refuseArchived, stateOf, toForm, toMfte } from "../records.mts";
import { revisionOf } from "../revision.mts";
import { CAPACITY_UNIT, changeTool, REVISION, savedEdit, saveNow, type ChangeContext } from "./change-tool.mts";
import { ALLOW_DUPLICATE, createOnce, notGiven } from "./creating.mts";
import { ToolInputError } from "./shared.mts";

const input = z.strictObject({
  id: z.string().optional().describe("The person to change. Leave it out to add someone"),
  revision: REVISION.optional(),
  name: z.string().optional(),
  role: z.string().optional(),
  capacity: z.number().min(0).optional().describe("Contracted capacity, before any leave. Always send capacityUnit too"),
  capacityUnit: CAPACITY_UNIT.optional(),
  addSkills: z.array(z.string()).default([]),
  removeSkills: z.array(z.string()).default([]),
  notes: z.string().optional().describe("The whole new text"),
  addUnavailability: z
    .strictObject({
      kind: z.enum(UNAVAILABILITY_KINDS),
      from: z.string().min(1).describe("YYYY-MM-DD"),
      to: z.string().min(1).optional().describe("The last day, as YYYY-MM-DD. Leave it out only if it has no end"),
      capacityLostPercent: z.number().min(1).max(100).default(100).describe("How much of their capacity goes. 100 means away altogether"),
      note: z.string().default(""),
    })
    .optional()
    .describe("Leave or another time when they have less capacity"),
  allowDuplicate: ALLOW_DUPLICATE,
});
type Request = z.output<typeof input>;

/** What the app's form starts with. */
export const NEW_PERSON = { role: "", capacityMfte: MFTE_PER_FTE, notes: "" } as const;

/** The app keeps skills as one text field and splits it at the commas. */
function skillsField(skills: readonly string[]): string {
  const withComma = skills.find((skill) => skill.includes(","));
  if (withComma !== undefined) throw new ToolInputError(`"${withComma}" has a comma, which QueenPin would take for two skills. Send each skill on its own, without commas.`);
  return skills.join(", ");
}

const plain = (skill: string) => skill.trim().toLowerCase();

/** One spelling for each skill. A second one would look like another skill, and hide that someone else can cover. */
function knownSpelling({ sqlite }: Change, added: readonly string[]): string[] {
  const known = sqlite.prepare<[], string>("SELECT name FROM skill ORDER BY name").pluck().all();
  return added.map((skill) => (known.includes(skill.trim()) ? skill.trim() : (known.find((name) => plain(name) === plain(skill)) ?? skill.trim())));
}

const withoutRepeats = (skills: readonly string[]) => skills.filter((skill, index) => skills.findIndex((other) => plain(other) === plain(skill)) === index);

function checkUnit({ capacity, capacityUnit }: Request): void {
  if ((capacity === undefined) !== (capacityUnit === undefined)) throw new ToolInputError("capacity and capacityUnit go together, so nothing was saved.");
}

function create(context: ChangeContext, { name, ...request }: Request) {
  if (name === undefined) throw new ToolInputError("A new person needs a name. To change someone who exists, send their id and revision.");
  if (request.revision !== undefined || request.removeSkills.length > 0 || request.addUnavailability !== undefined) throw new ToolInputError("revision, removeSkills and addUnavailability are only for a person who exists, so nothing was saved. Add the person first, then change them.");
  const { role = NEW_PERSON.role, notes = NEW_PERSON.notes, capacity, capacityUnit, addSkills } = request;
  skillsField(addSkills);
  return createOnce(context, {
    entityType: "person",
    noun: "a person",
    request: { name, role, notes, capacity, capacityUnit, addSkills },
    allowDuplicate: request.allowDuplicate,
    others: ({ sqlite }) => sqlite.prepare<unknown[], { id: string; name: string }>("SELECT id, name FROM person WHERE archived_at IS NULL").all(),
    name,
    create: async (change) => {
      const settings = getSettings(change.db);
      const mfte = capacity === undefined || capacityUnit === undefined ? NEW_PERSON.capacityMfte : toMfte(capacity, capacityUnit, settings);
      await change.run(createPersonAction, toForm({ name, role, capacity: capacityField(mfte, settings), skills: skillsField(withoutRepeats(knownSpelling(change, addSkills))), notes }));
    },
    view: ({ db, sqlite }, id) => ({ id, type: "person", ...stateOf({ db }, "person", id).view, revision: revisionOf(sqlite, "person", id) }),
    leftOut: notGiven({ role: request.role, capacity, notes: request.notes }, ["role", "capacity", "notes"]),
  });
}

async function change(context: ChangeContext, id: string, request: Request) {
  const { revision, name, role, notes, capacity, capacityUnit, addSkills, removeSkills, addUnavailability, allowDuplicate } = request;
  if (revision === undefined) throw new ToolInputError("To change a person, send their revision too. It comes from get_person.");
  if (allowDuplicate) throw new ToolInputError("allowDuplicate is only for a new person, so nothing was saved.");
  const done = await saveNow(context, async (open) => {
    const before = recordToChange(open, ["person"], id, revision);
    refuseArchived(before);
    const settings = getSettings(open.db);
    const now = getPersonDetail(open.db, id);
    if (now === null) throw new Error(`No person has the id ${id}`);
    const missing = removeSkills.find((skill) => !now.skills.some((held) => plain(held) === plain(skill)));
    if (missing !== undefined) throw new ChangeRefused(`${now.name} doesn't have the skill "${missing}", so nothing was saved. They have: ${now.skills.join(", ") || "none"}.`);
    const same = now.unavailability.find((row) => row.kind === addUnavailability?.kind && row.startDate === addUnavailability.from && row.endDate === (addUnavailability.to ?? null));
    if (same !== undefined) throw new ChangeRefused(`${now.name} already has this period on record, so nothing was saved.`);

    const current = { name: now.name, role: now.role, notes: now.notes, capacityMfte: now.capacityMfte, skills: now.skills };
    const kept = now.skills.filter((held) => !removeSkills.some((skill) => plain(skill) === plain(held)));
    const wanted = {
      ...merged(current, { name, role, notes, capacityMfte: capacity === undefined || capacityUnit === undefined ? undefined : toMfte(capacity, capacityUnit, settings) }),
      skills: withoutRepeats([...kept, ...knownSpelling(open, addSkills)]),
    };
    return edit(open, before, async () => {
      if (JSON.stringify(wanted) !== JSON.stringify(current)) {
        await open.run(updatePersonAction, toForm({ id, name: wanted.name, role: wanted.role, notes: wanted.notes, capacity: capacityField(wanted.capacityMfte, settings), skills: skillsField(wanted.skills) }));
      }
      if (addUnavailability !== undefined) {
        const { kind, from, to, capacityLostPercent, note } = addUnavailability;
        await open.run(addUnavailabilityAction, toForm({ id, kind, startDate: from, endDate: to ?? null, capacityLostPercent, note }));
      }
    });
  });
  return savedEdit(id, done);
}

export const savePerson = changeTool({
  name: "save_person",
  title: "Add or change a person",
  description: "Adds a team member, or changes one: their name, role, contracted capacity, skills or notes, or adds a period of leave or reduced capacity. Send only what changes. What they work on is set with set_capacity. Leave reduces what they can take on, but moves no allocation.",
  input,
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  run: (context, request) => {
    checkUnit(request);
    return request.id === undefined ? create(context, request) : change(context, request.id, request);
  },
});
