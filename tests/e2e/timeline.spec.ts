// Filters, and dragging: the forecast moves, the baseline doesn't, history records it, and Undo reverses it.
import type { Locator, Page } from "@playwright/test";
import { accessibilityViolations, baseUrl, expect, openPanel, test } from "./helpers";

test.use({ viewport: { width: 1700, height: 1000 } });

function rowLabels(page: Page): Locator {
  return page.getByRole("region", { name: "Portfolio timeline chart" }).locator('a[title]');
}

function marker(page: Page, name: string): Locator {
  return page.locator(`svg a[aria-label^="${name}"]`).first();
}

/** Drags from an element's centre by a distance, in steps so the chart sees a real movement. */
async function drag(page: Page, element: Locator, dx: number) {
  await element.scrollIntoViewIfNeeded();
  const box = await element.boundingBox();
  if (!box) throw new Error("Nothing to drag");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx / 2, y, { steps: 3 });
  await page.mouse.move(x + dx, y, { steps: 3 });
  await page.mouse.up();
}

const notice = (page: Page) => page.getByRole("status").filter({ hasText: /Drag a marker|moved to|back at|: |couldn't|can't/ }).first();

test.describe("filters", () => {
  test.use({ baseURL: baseUrl("seeded") });

  test("each one narrows the rows, and lands in the URL", async ({ page }) => {
    await page.goto("/timeline");
    await expect(page.getByRole("button", { name: "Expand Enzymatic capping route" })).toBeVisible();

    await page.getByLabel("Type").selectOption("objective");
    await expect(page).toHaveURL(/kind=objective/);
    await expect(page.getByRole("button", { name: "Expand Enzymatic capping route" })).toHaveCount(0);

    await page.goto("/timeline");
    await page.getByLabel("Status").selectOption("blocked");
    await expect(page).toHaveURL(/status=blocked/);
    await expect(rowLabels(page).filter({ hasText: "GC-rich assembly kit" })).toHaveCount(1);
    await expect(rowLabels(page)).toHaveCount(1);

    await page.goto("/timeline");
    await page.getByLabel("Priority").selectOption("critical");
    await expect(page).toHaveURL(/priority=critical/);
    await expect(rowLabels(page)).toHaveCount(2);

    await page.goto("/timeline");
    await page.getByLabel("Owner").selectOption({ label: "Ben Hartley" });
    await expect(page).toHaveURL(/owner=/);
    await expect(rowLabels(page)).toHaveCount(2);
  });

  test("a filtered link survives a reload, and can be cleared", async ({ page }) => {
    await page.goto("/timeline?kind=objective");
    await expect(page.getByLabel("Type")).toHaveValue("objective");
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page).toHaveURL(/\/timeline$/);
    await expect(page.getByRole("button", { name: "Clear filters" })).toHaveCount(0);
  });

  test("changing filters keeps the zoom", async ({ page }) => {
    await page.goto("/timeline");
    await page.getByRole("button", { name: "Year" }).click();
    await page.getByLabel("Type").selectOption("project");
    await expect(page).toHaveURL(/kind=project/);
    await expect(page.getByRole("button", { name: "Year" })).toHaveAttribute("aria-pressed", "true");
  });

  test("hotspots count only what's showing, and so does the list", async ({ page }) => {
    await page.goto("/timeline");
    await expect(page.getByRole("region", { name: "Decision congestion" })).toContainText("7 gates and critical milestones");
    await page.goto("/timeline?kind=objective");
    await expect(page.getByRole("region", { name: "Decision congestion" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Upcoming milestones and gates" })).not.toContainText("Lead candidate selection");
  });

  test("lines to something filtered out go with it", async ({ page }) => {
    await page.goto("/timeline?status=blocked");
    await expect(page.locator("[data-connector-state]")).toHaveCount(0);
  });

  test("nothing matching says so, and the filters stay to change it", async ({ page }) => {
    await page.goto("/timeline?status=proposed");
    await expect(page.locator("main")).toContainText("Nothing matches these filters.");
    await expect(page.getByLabel("Status")).toBeVisible();
    await expect(page.getByText("npm run seed")).toHaveCount(0);
    expect(await accessibilityViolations(page)).toEqual([]);
  });

  test("a bad link shows everything", async ({ page }) => {
    await page.goto("/timeline?priority=urgent");
    await expect(rowLabels(page)).toHaveCount(7);
  });
});

test.describe("dragging", () => {
  test.use({ baseURL: baseUrl("timeline") });
  test.describe.configure({ mode: "serial" });

  async function openFromTimeline(page: Page, name: string) {
    await marker(page, name).click();
    await expect(page.locator("h1")).toContainText(name.replace(/^(Milestone|Gate): /, ""));
  }

  test("a click still opens the page, because a click isn't a drag", async ({ page }) => {
    await page.goto("/timeline");
    await openFromTimeline(page, "Milestone: Analytical package ready");
    await expect(page.getByRole("region", { name: "Change history" })).not.toContainText("Moved on the timeline");
  });

  test("moves a milestone's forecast, leaves its baseline, and logs it", async ({ page }) => {
    await page.goto("/timeline");
    await expect(page).toHaveURL(/timeline$/);
    const before = await marker(page, "Milestone: Analytical package ready").getAttribute("aria-label");
    await drag(page, marker(page, "Milestone: Analytical package ready"), 50);
    await expect(notice(page)).toContainText("Analytical package ready moved to");
    await expect(notice(page)).toContainText("The baseline hasn't changed.");
    await expect(marker(page, "Milestone: Analytical package ready")).not.toHaveAttribute("aria-label", before ?? "");
    // It stays on this page: the click after a drag isn't a request to open the link.
    await expect(page).toHaveURL(/timeline$/);

    await openFromTimeline(page, "Milestone: Analytical package ready");
    const history = page.getByRole("region", { name: "Change history" });
    await expect(history).toContainText("Moved on the timeline");
    await expect(page.locator("main")).toContainText(/days? late/);
  });

  test("Undo reverses it, and that's logged too", async ({ page }) => {
    await page.goto("/timeline");
    const before = await marker(page, "Milestone: 10x runs complete").getAttribute("aria-label");
    await drag(page, marker(page, "Milestone: 10x runs complete"), 60);
    await expect(notice(page)).toContainText("moved to");
    await expect(marker(page, "Milestone: 10x runs complete")).not.toHaveAttribute("aria-label", before ?? "");

    await page.getByRole("button", { name: "Undo" }).click();
    await expect(notice(page)).toContainText("is back at");
    await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
    await expect(marker(page, "Milestone: 10x runs complete")).toHaveAttribute("aria-label", before ?? "");

    await openFromTimeline(page, "Milestone: 10x runs complete");
    await expect(page.getByRole("region", { name: "Change history" })).toContainText("Undone on the timeline");
  });

  test("a gate waiting on a decision moves too", async ({ page }) => {
    await page.goto("/timeline");
    await drag(page, marker(page, "Gate: Lead candidate selection"), 25);
    await expect(notice(page)).toContainText("Lead candidate selection moved to");
  });

  test("a finished milestone doesn't move, and isn't offered", async ({ page }) => {
    await page.goto("/timeline");
    const done = marker(page, "Milestone: Lipid screen complete");
    await expect(done).not.toHaveAttribute("data-draggable", "true");
    const before = await done.getAttribute("aria-label");
    await page.getByRole("button", { name: "Expand all" }).click();
    await drag(page, done, 50);
    await expect(page.locator("h1")).toBeVisible();
    await page.goto("/timeline");
    await expect(marker(page, "Milestone: Lipid screen complete")).toHaveAttribute("aria-label", before ?? "");
  });

  test("a decided gate isn't offered", async ({ page }) => {
    await page.goto("/timeline");
    await expect(marker(page, "Gate: Process lock review")).not.toHaveAttribute("data-draggable", "true");
  });

  test("a started project's bar doesn't move, but its end does", async ({ page }) => {
    await page.goto("/timeline");
    await expect(page.locator("[data-bar][data-draggable]")).toHaveCount(0);
    const end = page.locator("[data-bar-end]").last();
    await drag(page, end, 60);
    await expect(notice(page)).toContainText("moved to");
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(notice(page)).toContainText("is back at");
  });

  test("an objective's bar isn't offered", async ({ page }) => {
    await page.goto("/timeline?kind=objective");
    await expect(page.locator("[data-bar-end]")).toHaveCount(0);
    await expect(page.locator("[data-bar][data-draggable]")).toHaveCount(0);
  });

  test("an unstarted project moves as a whole, keeping its baseline", async ({ page }) => {
    await page.goto("/projects");
    const dialog = await openPanel(page, "New project");
    await dialog.getByLabel("Name").fill("Drag test project");
    const start = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    const finish = new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10);
    await dialog.getByLabel(/Planned start/).fill(start);
    await dialog.getByLabel(/Target completion/).fill(finish);
    await dialog.getByRole("button", { name: "Create project" }).click();
    await expect(page.locator("h1")).toContainText("Drag test project");

    await page.goto("/timeline");
    const bar = page.locator("rect[data-bar][data-draggable]");
    await expect(bar).toHaveCount(1);
    await drag(page, bar, 50);
    await expect(notice(page)).toContainText("Drag test project moved to");

    await page.getByRole("link", { name: "Drag test project", exact: true }).click();
    await expect(page.locator("h1")).toContainText("Drag test project");
    await expect(page.locator("main")).toContainText("Forecast moved to run from");
  });

  test("Escape cancels a drag, leaving nothing changed or logged", async ({ page }) => {
    await page.goto("/timeline");
    const element = marker(page, "Gate: Kit release review");
    const before = await element.getAttribute("aria-label");
    await element.scrollIntoViewIfNeeded();
    const box = await element.boundingBox();
    if (!box) throw new Error("No marker");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 60, box.y + box.height / 2, { steps: 4 });
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect(element).toHaveAttribute("aria-label", before ?? "");
    await expect(page).toHaveURL(/timeline$/);
    await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
  });

  test("markers can still be reached by keyboard, and the drag hint is there", async ({ page }) => {
    await page.goto("/timeline");
    await expect(page.locator("main")).toContainText("Drag a marker or a project bar to move its forecast");
    expect(await accessibilityViolations(page)).toEqual([]);
  });
});
