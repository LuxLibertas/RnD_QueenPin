// Some of the app's wording and filters live inside its screens, so the extension holds copies. These tests run the
// app's real screens on the same data and fail if a copy ever says something else.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { buildPortfolioRows, isActiveWork } from "@/domain/portfolio";
import { addMonths } from "@/domain/calendar-date";
import { periodsOf } from "@/domain/finance";
import { listPeopleCapacity } from "@/server/queries/details";
import { getFinanceModel, itemMoney } from "@/server/queries/finance";
import { selectEvents } from "../src/tools/list-milestones-and-gates.mts";
import { matchesState } from "../src/tools/find-items.mts";
import { forecastCaveats, periodLabel, scheduleText, varianceText } from "../src/wording.mts";
import { bothSides, idsOf, TEMPLATES, type Loose } from "./app-side.mts";
import { fieldsOf, formOf, readObjective, substanceOf } from "../src/objectives.mts";
import { checkOwner } from "../src/records.mts";
import { NEW_OBJECTIVE } from "../src/tools/create-work-item.mts";
import { agentOn, REPO } from "./helpers.mts";

/** Screens are loaded by path, because this folder's type-check doesn't cover React files. */
const screen = (file: string): Promise<Loose> => import(pathToFileURL(path.join(REPO, "src", file)).href);

/** Everything a screen hands to its components, without drawing it. */
function* elementsIn(node: Loose): Generator<{ name: string; props: Loose }> {
  if (Array.isArray(node)) for (const child of node) yield* elementsIn(child);
  else if (node?.props !== undefined) {
    yield { name: typeof node.type === "function" ? node.type.name : String(node.type), props: node.props };
    yield* elementsIn(node.props.children);
  }
}
const propsOf = (tree: Loose, name: string): Loose => [...elementsIn(tree)].find((element) => element.name === name)?.props;
const textIn = (tree: Loose): string => [...elementsIn(tree)].flatMap(({ props }) => [props.children].flat(3)).filter((child) => typeof child === "string").join("\n");

/** Every component a screen would show, including those handed over as a property, such as a page's buttons. */
function* offeredIn(node: Loose): Generator<{ name: string; props: Loose }> {
  if (Array.isArray(node)) for (const child of node) yield* offeredIn(child);
  else if (node?.props !== undefined && node.type !== undefined) {
    yield { name: typeof node.type === "function" ? node.type.name : String(node.type), props: node.props };
    for (const value of Object.values(node.props)) if (typeof value === "object" && value !== null) yield* offeredIn(value);
  }
}

describe.each(TEMPLATES)("on the %s workspace", (template) => {
  it("milestones and gates are filtered as on their page", async () => {
    const sides = bothSides(template);
    const { default: Page } = await screen("app/milestones-gates/page.tsx");
    let compared = 0;
    for (const [ours, theirs] of [["open", "open"], ["due_soon", "due-soon"], ["overdue", "overdue"], ["awaiting_decision", "awaiting"], ["all", "all"]] as const) {
      const tree = await sides.onPage(() => Page({ searchParams: Promise.resolve({ filter: theirs }) }));
      const { milestones, gates } = selectEvents(ours, sides);
      for (const [table, rows] of [["MilestoneTable", milestones], ["GateTable", gates]] as const) {
        const shown = propsOf(tree, table)?.rows ?? [];
        expect(idsOf(shown).sort(), `${table}, ${theirs}`).toEqual(idsOf(rows).sort());
        compared += shown.length;
      }
    }
    expect(compared > 0).toBe(template !== "empty");
  });

  it("objectives and projects are filtered as in their lists", async () => {
    const { snapshot, settings, today, ask } = bothSides(template);
    const { matchesWorkItemFilter } = await screen("ui/WorkItemList.tsx");
    for (const state of ["current", "active", "finished", "archived"] as const) {
      const expected = buildPortfolioRows(snapshot, today, settings, matchesWorkItemFilter(state));
      expect(snapshot.workItems.filter(matchesState(state)).length).toBe(expected.objectives.length + expected.projects.length);
      if (state !== "archived") expect(idsOf((await ask("find_items", { state, types: ["objective", "project"] })).items).sort()).toEqual(idsOf([...expected.objectives, ...expected.projects]).sort());
    }
    if (template === "awkward") expect(snapshot.workItems.some((item) => !isActiveWork(item))).toBe(true);
  });

  it("today's allocations are the Allocations page's", async () => {
    const { ask, onPage, settings } = bothSides(template);
    const { default: Page } = await screen("app/people/allocations/page.tsx");
    const grid = propsOf(await onPage(() => Page({ searchParams: Promise.resolve({}) })), "AllocationGrid");
    const answer = await ask("get_resources", { view: "today" });
    if (grid === undefined) return expect(answer.items).toEqual([]);
    const number = (text: string) => (text === "Not set" ? null : Number(text.replace(/[^\d.]/g, "")));
    const near = (a: number | null, b: number | null) => expect(a === null || b === null ? a === b : Math.abs(a - b) < 0.06, `${a} against ${b} (${settings.capacityDisplay})`).toBe(true);
    expect(idsOf(answer.items)).toEqual(idsOf(grid.rows));
    for (const [index, row] of grid.rows.entries()) {
      const mine = answer.items[index];
      expect(mine.isOverCapacity).toBe(row.isOver);
      expect(mine.utilisation).toBe(row.utilisation === null ? mine.utilisation : `${Math.round(row.utilisation)}%`);
      for (const [workItemId, value] of Object.entries<number>(row.cells)) near(mine.work.filter((item: Loose) => item.id === workItemId).reduce((total: number, item: Loose) => total + (number(item.share) ?? 0), 0), value);
    }
    expect(idsOf(answer.workItems.items).sort()).toEqual(idsOf(grid.columns).sort());
    for (const column of grid.columns) {
      const mine = answer.workItems.items.find((item: Loose) => item.id === column.id);
      near(number(mine.allocated), column.total);
      near(number(mine.required), column.required);
    }
  });

  it("the Costs tab's caveats, comparison and schedule read the same", async () => {
    const { db, onPage, settings, today } = bothSides(template);
    const costs = await screen("app/_finance/CostsTab.tsx");
    const model = getFinanceModel(db);
    const said = { caveats: 0, variance: 0, schedule: 0 };
    for (const item of model.items) {
      const money = itemMoney(model, item, today, settings);
      const caveats = forecastCaveats(money, model);
      const variance = varianceText(money, settings.currency);
      expect(caveats).toEqual(costs.forecastCaveats(money, model));
      expect(variance).toBe(costs.varianceText(money, settings.currency));
      const tab = await onPage(() => costs.CostsTab({ money, model, activity: null, people: listPeopleCapacity(db), currency: settings.currency, tolerancePercent: settings.budgetTolerancePercent, periodSize: "month", periodHref: { month: "", quarter: "" }, today, canEdit: false }));
      const schedule = scheduleText(money);
      // The schedule wording isn't exported, so it's read off the tab itself.
      expect(textIn(tab).split("\n")).toContain(schedule ?? "No spending planned");
      said.caveats += caveats.length;
      said.variance += variance === "" ? 0 : 1;
      said.schedule += schedule === null ? 0 : 1;
    }
    if (template === "awkward") for (const [what, count] of Object.entries(said)) expect(count, `nothing tested the ${what} wording`).toBeGreaterThan(0);
  });
});

it("the tools change an objective exactly when its page offers to, with the same people as owners", async () => {
  const { sqlite, db, onPage, location } = bothSides("awkward");
  const { default: Page } = await screen("app/objectives/[id]/page.tsx");
  const agent = agentOn(location);
  const everyone = sqlite.prepare<[], string>("SELECT id FROM person").pluck().all();
  const seen = { live: 0, archived: 0 };
  for (const { id, name } of sqlite.prepare<[], { id: string; name: string }>("SELECT id, name FROM work_item WHERE kind = 'objective'").all()) {
    const offered = [...offeredIn(await onPage(() => Page({ params: Promise.resolve({ id }), searchParams: Promise.resolve({}) })))];
    const shows = (panel: string) => offered.some((element) => element.name === panel);
    const canBringBack = offered.some((element) => element.props.label === "Bring back");
    const { revision } = await agent.read("get_work_item", { id });
    // Previewed or refused, never saved, so that each check starts from the same data.
    const accepts = (tool: string, input: object) => agent.act(tool, { id, revision, ...input }).then(() => true, (error: Error) => !/archived/.test(error.message));
    expect(await accepts("edit_work_item", { name }), `edit ${name}`).toBe(shows("EditObjectivePanel"));
    expect(await accepts("preview_record", { action: "revise_objective", rationale: "New" }), `revise ${name}`).toBe(shows("ReviseObjectivePanel"));
    expect(shows("ArchivePanel")).toBe(!canBringBack);
    expect(await accepts("archive_item", { action: canBringBack ? "archive" : "bring_back", reason: canBringBack ? "x" : undefined }), `the action ${name} isn't offered`).toBe(false);
    seen[canBringBack ? "archived" : "live"] += 1;
    const people = offered.find((element) => element.name === "EditObjectivePanel")?.props.people;
    if (people !== undefined) {
      const allowed = everyone.filter((person) => {
        try {
          checkOwner(db, person);
          return true;
        } catch {
          return false;
        }
      });
      expect(idsOf(people).sort()).toEqual(allowed.sort());
      expect(allowed.length).toBeLessThan(everyone.length);
    }
  }
  expect(Math.min(seen.live, seen.archived)).toBeGreaterThan(0);
});

it("the tools fill in the app's own objective forms: the same fields, and the same starting values", async () => {
  const panels = await screen("app/_panels/objective-panels.tsx");
  const { db, sqlite } = bothSides("demo");
  const detail = readObjective(db, sqlite.prepare<[], string>("SELECT id FROM work_item WHERE kind = 'objective' LIMIT 1").pluck().get() as string);
  const fieldsIn = (tree: Loose) => [...offeredIn(tree)].filter((element) => element.props.name !== undefined);
  // This part of the form keeps its rows as the user types, so it can't be read without drawing it.
  const editor = fs.readFileSync(path.join(REPO, "src", "ui", "forms", "CriteriaEditor.tsx"), "utf8");
  const criteria = [...editor.matchAll(/ name="(\w+)"/g)].map((match) => String(match[1]));
  const sent = (form: FormData) => [...new Set(form.keys())].sort();
  const fields = { ...fieldsOf(detail), isCritical: true };
  const substance = { ...substanceOf(detail), criteria: [{ criterionId: null, metric: "One", unit: "", baseline: null, target: null }] };

  const create = fieldsIn(panels.NewObjectivePanel({ people: [] }));
  expect(sent(formOf({ fields, substance }))).toEqual([...create.map((element) => element.props.name), ...criteria].sort());
  expect(sent(formOf({ id: detail.ref.id, fields }))).toEqual(fieldsIn(panels.EditObjectivePanel({ detail, people: [] })).map((element) => element.props.name).sort());
  expect(sent(formOf({ id: detail.ref.id, substance, reason: null }))).toEqual([...fieldsIn(panels.ReviseObjectivePanel({ id: detail.ref.id, current: undefined })).map((element) => element.props.name), ...criteria].sort());

  const starting = Object.fromEntries(create.map((element) => [element.props.name, element.props.defaultValue ?? element.props.defaultChecked ?? null]));
  const { importance, isCritical, ...same } = NEW_OBJECTIVE;
  expect(starting).toMatchObject({ ...same, strategicImportance: importance, isCritical: isCritical ? true : null });
});

it("months and quarters are named as in the plan tables", async () => {
  const table = await screen("ui/finance/MonthPlanTable.tsx");
  for (const size of ["month", "quarter"] as const) {
    const periods = periodsOf(Array.from({ length: 24 }, (_, index) => addMonths("2026-01-01", index)), size);
    expect(periods.length).toBeGreaterThanOrEqual(8);
    expect(periods.map(periodLabel)).toEqual(periods.map(table.periodLabel));
  }
});
