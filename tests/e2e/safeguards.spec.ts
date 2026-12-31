// Forms that must not lose anything: records archived since, dates already committed, and changes made by somebody else
// while a panel was open. "Somebody else" writes straight to the database, as the MCP extension does.
import os from "node:os";
import path from "node:path";
import type { Page } from "@playwright/test";
import Database from "better-sqlite3";
import { accessibilityViolations, baseUrl, expect, openPanel, test } from "./helpers";

test.describe.configure({ mode: "serial" });
test.use({ baseURL: baseUrl("safeguards") });

function elsewhere<T>(work: (sqlite: Database.Database) => T): T {
  const sqlite = new Database(path.join(os.tmpdir(), "rnd-e2e-safeguards", "rnd.sqlite"), { fileMustExist: true });
  try {
    return work(sqlite);
  } finally {
    sqlite.close();
  }
}

const idOf = (table: string, name: string) => elsewhere((sqlite) => sqlite.prepare(`SELECT id FROM ${table} WHERE name = ?`).pluck().get(name) as string);

async function submit(page: Page, label: string) {
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: label, exact: true }).click();
  await expect(dialog).toBeHidden();
}

const comeBackToTheWindow = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("focus")));

test("a changed record refuses an old form, and the panel reopens with what's saved now", async ({ page }) => {
  await page.goto(`/projects/${idOf("work_item", "GC-rich assembly kit")}`);
  let dialog = await openPanel(page, "Edit");
  await dialog.getByLabel("Deliverables").fill("Mine");
  elsewhere((sqlite) => sqlite.prepare(`UPDATE work_item SET priority = 'critical' WHERE name = 'GC-rich assembly kit'`).run());
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("This has changed since you opened it. Nothing was saved.");
  await expect(dialog.getByLabel("Deliverables")).toHaveValue("Mine");
  await dialog.getByRole("button", { name: "Cancel" }).click();

  dialog = await openPanel(page, "Edit");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(dialog.getByLabel("Priority")).toHaveValue("critical");
  await dialog.getByLabel("Deliverables").fill("Mine, again");
  await submit(page, "Save");
  await expect(page.locator("main")).toContainText("Mine, again");
  await expect(page.locator("main")).toContainText("Critical priority");
});

test("what was typed survives a Cancel while nothing else has changed", async ({ page }) => {
  await page.goto(`/projects/${idOf("work_item", "GC-rich assembly kit")}`);
  let dialog = await openPanel(page, "Edit");
  await dialog.getByLabel("Description").fill("Half a thought");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  dialog = await openPanel(page, "Edit");
  await expect(dialog.getByLabel("Description")).toHaveValue("Half a thought");
});

test("an open page catches up when its window gets focus, but not under an open panel", async ({ page }) => {
  const id = idOf("work_item", "mRNA lead molecule");
  const rename = (name: string) => elsewhere((sqlite) => sqlite.prepare(`UPDATE work_item SET name = ? WHERE id = ?`).run(name, id));
  await page.goto(`/projects/${id}`);
  rename("Renamed elsewhere");
  await comeBackToTheWindow(page);
  await expect(page.locator("h1")).toContainText("Renamed elsewhere");

  const dialog = await openPanel(page, "Edit");
  rename("mRNA lead molecule");
  await page.waitForTimeout(1100); // Past the pause between refreshes.
  await comeBackToTheWindow(page);
  await page.waitForTimeout(500);
  await expect(page.locator("h1")).toContainText("Renamed elsewhere");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await comeBackToTheWindow(page);
  await expect(page.locator("h1")).toContainText("mRNA lead molecule");
});

test("an archived owner stays on what they own, and isn't offered on anything new", async ({ page }) => {
  const project = `/projects/${idOf("work_item", "LNP formulation optimisation")}`;
  await page.goto(`/people/${idOf("person", "Daniel Osei")}`);
  await (await openPanel(page, "Archive")).getByLabel("Why").fill("Left the company");
  await submit(page, "Archive");

  await page.goto(project);
  const dialog = await openPanel(page, "Edit");
  await expect(dialog.getByLabel("Owner").locator("option:checked")).toHaveText("Daniel Osei (archived)");
  await dialog.getByLabel("Description").fill("A small correction");
  await submit(page, "Save");
  await expect(page.getByRole("region", { name: "Overview" }).or(page.locator("main"))).toContainText("Daniel Osei");
  expect(elsewhere((sqlite) => sqlite.prepare(`SELECT p.name FROM work_item w JOIN person p ON p.id = w.owner_id WHERE w.name = 'LNP formulation optimisation'`).pluck().get())).toBe("Daniel Osei");

  await page.goto(`${project}?tab=team`);
  await expect(page.getByRole("region", { name: "Team" })).toContainText("Archived");
  await page.goto("/projects?new=1");
  await expect(page.getByRole("dialog").getByLabel("Owner").locator("option", { hasText: "Daniel" })).toHaveCount(0);
});

test("a date already committed can't look as if it was changed", async ({ page }) => {
  await page.goto("/projects?new=1");
  await page.getByRole("dialog").getByLabel("Name").fill("Half committed");
  await page.getByRole("dialog").getByLabel("Target completion").fill("2028-06-30");
  await page.getByRole("dialog").getByRole("button", { name: "Create project", exact: true }).click();
  await expect(page.locator("h1")).toContainText("Half committed");

  const rebaseline = await openPanel(page, "Re-baseline");
  await expect(rebaseline.getByLabel("Which date").locator("option")).toHaveText(["Target completion"]);
  await rebaseline.getByRole("button", { name: "Cancel" }).click();

  const commit = await openPanel(page, "Commit baseline");
  await expect(commit.getByLabel("Target completion")).toHaveCount(0);
  await commit.getByLabel("Planned start").fill("2028-01-01");
  await submit(page, "Commit");
  await expect(page.getByRole("button", { name: "Commit baseline" })).toHaveCount(0);
  await expect(page.locator("main")).toContainText("1 Jan 2028");
});

test("an archived milestone stays linked to its gate", async ({ page }) => {
  await page.goto(`/gates/${idOf("gate", "Formulation go/no-go")}`);
  let dialog = await openPanel(page, "Link milestones");
  await dialog.getByLabel("Formulation specification").check();
  await dialog.getByLabel("12-week stability read-out").check();
  await submit(page, "Save");
  await page.goto(`/milestones/${idOf("milestone", "Formulation specification")}`);
  await (await openPanel(page, "Archive")).getByLabel("Why").fill("Merged into the report");
  await submit(page, "Archive");

  await page.goto(`/gates/${idOf("gate", "Formulation go/no-go")}`);
  dialog = await openPanel(page, "Link milestones");
  await expect(dialog.getByLabel("Formulation specification (archived)")).toBeChecked();
  await dialog.getByLabel("12-week stability read-out").uncheck();
  await submit(page, "Save");
  await expect(page.getByRole("region", { name: "Linked milestones" })).toContainText("Formulation specification");
  await expect(page.getByRole("region", { name: "Change history" })).toContainText('unlinked "12-week stability read-out"');
});

test("a dependency can be removed from an objective's page", async ({ page }) => {
  const objective = idOf("work_item", "Predict mRNA stability from sequence");
  elsewhere((sqlite) =>
    sqlite
      .prepare(`INSERT INTO dependency (id, type, note, blocker_work_item_id, blocked_work_item_id, created_at) VALUES ('e2e-link', 'requires_start', 'Needs the model', ?, ?, '2026-01-01T00:00:00.000Z')`)
      .run(objective, idOf("work_item", "mRNA lead molecule")),
  );
  await page.goto(`/objectives/${objective}`);
  const card = page.getByRole("region", { name: "Dependencies" });
  await card.getByRole("button", { name: "Remove" }).click();
  await expect(card).toContainText("No dependencies recorded.");
});

test("changes made by an AI are marked, and Activity can show only those", async ({ page }) => {
  await page.goto("/risks-decisions?tab=activity");
  const filter = page.getByRole("navigation", { name: "Changes made by" });
  await expect(filter.getByRole("link", { name: "All" })).toHaveAttribute("aria-current", "true");
  await filter.getByRole("link", { name: "AI", exact: true }).click();
  await expect(page).toHaveURL(/by=ai/);
  const entries = page.locator("main li").filter({ has: page.locator("abbr", { hasText: "AI" }) });
  await expect(entries).toHaveCount(2);
  await expect(page.locator("main")).toContainText("The newest 2 changes of 2.");
  expect(await accessibilityViolations(page)).toEqual([]);
  await filter.getByRole("link", { name: "People" }).click();
  await expect(page.locator("main abbr")).toHaveCount(0);
});
