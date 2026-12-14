// Dependencies warn about late and stopped work, on the timeline and the pages. They never move a date.
import type { Locator, Page } from "@playwright/test";
import { baseUrl, expect, openPanel, test } from "./helpers";

function connectors(page: Page, state?: string): Locator {
  return page.locator(state ? `[data-connector-state="${state}"]` : "[data-connector-state]");
}

async function openMilestone(page: Page, name: string) {
  await page.goto("/milestones-gates?filter=all");
  await page.getByRole("link", { name, exact: true }).first().click();
  await expect(page.locator("h1")).toContainText(name);
}

test.describe("reading dependencies", () => {
  test.use({ baseURL: baseUrl("seeded") });

  test("the timeline draws them, and marks a knock-on dashed", async ({ page }) => {
    await page.goto("/timeline");
    await expect(connectors(page)).toHaveCount(5);
    await expect(connectors(page, "knock_on")).toHaveCount(1);
    const dash = await connectors(page, "knock_on").evaluate((element) => getComputedStyle(element).strokeDasharray);
    expect(dash).not.toBe("none");
  });

  test("the lines can be hidden, and come back", async ({ page }) => {
    await page.goto("/timeline");
    await page.getByRole("button", { name: "Hide dependency lines" }).click();
    await expect(connectors(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Show dependency lines" }).click();
    await expect(connectors(page)).toHaveCount(5);
  });

  test("lines follow markers when rows expand", async ({ page }) => {
    await page.goto("/timeline");
    const before = await connectors(page, "knock_on").getAttribute("d");
    await page.getByRole("button", { name: "Expand all" }).click();
    await expect(connectors(page, "knock_on")).not.toHaveAttribute("d", before ?? "");
  });

  test("clicks still reach a marker beneath a line", async ({ page }) => {
    await page.goto("/timeline");
    await page.locator('svg a[aria-label^="Milestone: Draft kit protocol"]').first().click();
    await expect(page.locator("h1")).toContainText("Draft kit protocol");
  });

  test("the knock-on is also written out, for anyone not reading lines", async ({ page }) => {
    await page.goto("/timeline");
    const section = page.getByRole("region", { name: "Knock-on effects" });
    await expect(section).toContainText("Draft kit protocol:");
    await expect(section).toContainText(/Could slip by \d+ days to .*because of "12-week stability read-out"/);
    await expect(section).toContainText("These only warn.");
  });

  test("a marker names where it could slip to", async ({ page }) => {
    await page.goto("/timeline");
    await expect(page.locator('svg a[aria-label^="Milestone: Draft kit protocol"]').first()).toHaveAttribute("aria-label", /could slip to/);
  });

  test("the milestone page shows the knock-on and the link", async ({ page }) => {
    await openMilestone(page, "Draft kit protocol");
    const card = page.getByRole("region", { name: "Dependencies" });
    await expect(card.getByRole("listitem").filter({ hasText: "Knock-on" }).first()).toContainText("12-week stability read-out");
    await expect(card.getByRole("listitem").filter({ hasText: "needs to wait for" })).toContainText("12-week stability read-out");
  });
});

test.describe("keeping dependencies", () => {
  test.use({ baseURL: baseUrl("dependencies") });
  test.describe.configure({ mode: "serial" });

  async function add(page: Page, otherLabel: RegExp | string, direction = "waits_on") {
    const dialog = await openPanel(page, "Add a dependency");
    await dialog.getByLabel("Direction").selectOption(direction);
    const options = await dialog.getByLabel("Item").locator("option").allTextContents();
    const match = options.find((text) => (typeof otherLabel === "string" ? text === otherLabel : otherLabel.test(text)));
    if (!match) throw new Error(`No option matching ${otherLabel}: ${options.join(", ")}`);
    await dialog.getByLabel("Item").selectOption({ label: match });
    return dialog;
  }

  test("adds one, and history says so", async ({ page }) => {
    await openMilestone(page, "First validated batch");
    const dialog = await add(page, /Milestone: Cost model complete/);
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("region", { name: "Dependencies" }).getByRole("listitem").filter({ hasText: "needs to wait for" }).filter({ hasText: "Cost model complete" })).toHaveCount(1);
    await page.goto("/risks-decisions?tab=activity");
    await expect(page.locator("main")).toContainText('"First validated batch" now waits for "Cost model complete" to finish');
  });

  test("refuses a loop, and says why, keeping the form open", async ({ page }) => {
    await openMilestone(page, "Cost model complete");
    const dialog = await add(page, /Milestone: First validated batch/);
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(dialog).toContainText("That would make a loop");
    await expect(dialog).toBeVisible();
  });

  test("removes one", async ({ page }) => {
    await openMilestone(page, "First validated batch");
    const card = page.getByRole("region", { name: "Dependencies" });
    await card.getByRole("listitem").filter({ hasText: "Cost model complete" }).getByRole("button", { name: "Remove" }).click();
    await expect(card.getByRole("listitem").filter({ hasText: "Cost model complete" })).toHaveCount(0);
  });

  test("moving a blocker changes the knock-on, but no forecast moves", async ({ page }) => {
    await openMilestone(page, "Draft kit protocol");
    const forecastBefore = await page.locator("main").innerText();
    const dateBefore = /Could slip by (\d+) days/.exec(forecastBefore)?.[1];

    await openMilestone(page, "12-week stability read-out");
    const dialog = await openPanel(page, "Move forecast");
    const later = new Date(Date.now() + 120 * 86_400_000).toISOString().slice(0, 10);
    await dialog.getByLabel(/date/i).first().fill(later);
    await dialog.getByLabel(/why/i).fill("Freezer repair");
    await dialog.getByRole("button", { name: "Move", exact: true }).click();
    await expect(dialog).toBeHidden();

    await openMilestone(page, "Draft kit protocol");
    const dateAfter = /Could slip by (\d+) days/.exec(await page.locator("main").innerText())?.[1];
    expect(Number(dateAfter)).toBeGreaterThan(Number(dateBefore));
    await expect(page.getByRole("region", { name: "Change history" })).not.toContainText("Forecast for \"Draft kit protocol\"");
  });

  test("cancelling a blocker's project warns what waits on it, on the dashboard and the page", async ({ page }) => {
    await page.goto("/projects");
    await page.getByRole("link", { name: "LNP formulation optimisation", exact: true }).click();
    const dialog = await openPanel(page, "Edit");
    await dialog.getByLabel("Status").selectOption("cancelled");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog).toBeHidden();

    await page.goto("/attention");
    const row = page.getByRole("region", { name: "Schedule", exact: true }).getByRole("listitem").filter({ has: page.getByRole("link", { name: "Draft kit protocol" }) }).first();
    await expect(row).toContainText('but "LNP formulation optimisation" was cancelled');
    await expect(row).toContainText("Act");

    await openMilestone(page, "Draft kit protocol");
    await expect(page.getByRole("region", { name: "Dependencies" })).toContainText("was cancelled");
  });
});
