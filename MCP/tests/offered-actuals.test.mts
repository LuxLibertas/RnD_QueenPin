// As offered.test.mts, for time really spent. Apart from it so that they run side by side.
import { it, vi } from "vitest";
import { having, setUp, tally } from "./offered.mts";

vi.mock("@/app/objectives/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/projects/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/milestones/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/gates/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/people/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/risks-decisions/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/timeline/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));

it("a tool records what someone really spent exactly where the planned and actual page offers to", async () => {
  const { forms, reaches, rows, revision } = setUp();
  const { agrees, sawBoth } = tally();
  const people = rows("SELECT id, name FROM person");
  const work = rows("SELECT id, name FROM work_item");
  const amount = { amount: 37, unit: "fte_percent" };
  const spent = having(await forms("people", null, { view: "consumption" }), "recordActual");
  const months = [...new Set(spent.flatMap((form) => form.fields.month?.options ?? []))].map((month) => month.slice(0, 7)).sort();
  const pairs = people.flatMap((person) => work.map((item) => ({ person, item })));
  for (const [index, { person, item }] of pairs.entries()) {
    const isOffered = spent.some((form) => form.fields.workItemId?.starts === item.id && (form.fields.personId?.starts === person.id || form.fields.personId?.options?.includes(person.id)));
    const input = { what: "actual", personId: person.id, workItemId: item.id, revision: revision("person", person.id), ...amount };
    agrees("recordActual", `${person.name} on ${item.name}`, await reaches("recordActual", "set_capacity", { ...input, month: months[index % months.length] }), isOffered);
    if (isOffered) for (const month of ["2020-01", "2031-01"]) agrees("recordActual", month, await reaches("recordActual", "set_capacity", { ...input, month }), months.includes(month));
  }
  sawBoth();
});
