// As offered.test.mts, for people and their time. Apart from it so that the two run side by side.
import { it, vi } from "vitest";
import { propsOf } from "./app-forms.mts";
import { idsOf } from "./app-side.mts";
import { having, setUp, tally } from "./offered.mts";

vi.mock("@/app/objectives/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/projects/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/milestones/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/gates/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/people/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/risks-decisions/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/timeline/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));

it("a tool changes people, and time planned, needed and spent, exactly when a page offers to", async () => {
  const { forms, page, onPage, reaches, rows, revision, today } = setUp();
  const { agrees, sawBoth } = tally();
  const people = rows("SELECT id, name FROM person");
  const work = rows<{ id: string; name: string; kind: "objective" | "project" }>("SELECT id, name, kind FROM work_item");
  for (const { id, name } of people) {
    const offered = await forms("people/[id]", id);
    const seen = { id, revision: revision("person", id) };
    agrees("updatePerson", name, await reaches("updatePerson", "save_person", { ...seen, role: "Another role" }), having(offered, "updatePerson", { id }).length > 0);
    agrees("addUnavailability", name, await reaches("addUnavailability", "save_person", { ...seen, addUnavailability: { kind: "leave", from: "2031-01-01" } }), having(offered, "addUnavailability", { id }).length > 0);
    agrees("archivePerson", name, await reaches("archivePerson", "archive_item", { ...seen, action: "archive", reason: "Why" }), having(offered, "archivePerson", { id }).length > 0);
    agrees("unarchivePerson", name, await reaches("unarchivePerson", "archive_item", { ...seen, action: "bring_back" }), having(offered, "unarchivePerson", { id }).length > 0);
  }

  const grid = await onPage(async () => propsOf(await page("people/allocations", null), "AllocationGrid"));
  const overTime = await forms("people/allocations", null, { view: "time" });
  const amount = { amount: 37, unit: "fte_percent" };
  for (const person of people) {
    const forPerson = overTime.filter((form) => form.fields.personId?.starts === person.id);
    for (const item of work) {
      const change = { what: "allocation", personId: person.id, workItemId: item.id, revision: revision("person", person.id), ...amount };
      const detail = `${person.name} on ${item.name}`;
      agrees("setAllocation", detail, await reaches("setAllocation", "set_capacity", change), idsOf(grid.rows).includes(person.id) && idsOf(grid.columns).includes(item.id));
      const inPeriod = forPerson.some((form) => form.fields.workItemId?.starts === item.id || form.fields.workItemId?.options?.includes(item.id));
      agrees("setAllocationPeriod", detail, await reaches("setAllocationPeriod", "set_capacity", { ...change, from: today, to: "2031-01-01" }), inPeriod);
    }
  }
  for (const item of work) {
    const change = { what: "requirement", workItemId: item.id, revision: revision(item.kind, item.id), ...amount };
    const onItsPage = having(await forms(`${item.kind}s/[id]`, item.id), "setRequirement", { id: item.id }).length > 0;
    agrees("setRequirement", item.name, await reaches("setRequirement", "set_capacity", change), onItsPage || idsOf(grid.columns).includes(item.id));
    agrees("setRequirementPeriod", item.name, await reaches("setRequirementPeriod", "set_capacity", { ...change, openEnded: true }), having(overTime, "setRequirementPeriod", { workItemId: item.id }).length > 0);
  }
  sawBoth();
});
