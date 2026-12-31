// What must hold for every answer, whichever tool and record it's about.
import path from "node:path";
import { expect, it } from "vitest";
import * as vocabulary from "@/domain/vocabulary";
import { INSTRUCTION_IN_A_NOTE } from "./awkward.mts";
import { everyAnswer } from "./every-call.mts";
import { fingerprint, workspace } from "./helpers.mts";

/** Stored codes such as "in_progress", which people never see. Single words can't be told apart from ordinary text. */
const CODES = new Set(Object.values(vocabulary).flatMap((value) => (Array.isArray(value) ? value.map(String) : [])).filter((code) => code.includes("_")));
/** Fields that repeat what the agent itself asked for. */
const ECHOED = ["view", "filter", "register", "showing", "state", "group"];
/** The last is what the app's own forms send back, which no tool here takes. */
const NEVER = /mfte|Mfte|undefined|\bNaN\b|\[object|Infinity|\w+:[\w-]{36}:(?:[0-9a-f]{12}|none)\b/;

function* fieldsOf(value: unknown, key = ""): Generator<{ key: string; value: unknown }> {
  if (Array.isArray(value)) for (const item of value) yield* fieldsOf(item, key);
  else if (typeof value === "object" && value !== null) for (const [name, item] of Object.entries(value)) yield* fieldsOf(item, name);
  else yield { key, value };
}

it.each(["demo", "empty", "awkward"] as const)("every answer on the %s workspace is dated, in a person's words, and changes nothing", async (template) => {
  const place = workspace(template);
  const before = fingerprint(place.folder);
  for (const { label, text, answer } of await everyAnswer(place, true)) {
    expect(answer, label).toHaveProperty("asOf", expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    expect(NEVER.exec(text)?.[0], label).toBeUndefined();
    expect(text.includes(path.basename(place.folder)), `${label} gives the folder away`).toBe(false);
    for (const { key, value } of fieldsOf(answer)) {
      if (typeof value !== "string" || ECHOED.includes(key)) continue;
      expect(CODES.has(value), `${label}: ${key} is the code ${value}`).toBe(false);
      // An instruction hidden in a note comes back as that field's text, and nowhere else.
      if (value.includes(INSTRUCTION_IN_A_NOTE)) expect([key, value], label).toEqual(["description", INSTRUCTION_IN_A_NOTE]);
    }
  }
  expect(fingerprint(place.folder)).toEqual(before);
});
