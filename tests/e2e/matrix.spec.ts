// The timeline as a dependency matrix: the same filters and links, structure made visible, and links edited in place.
import type { Locator, Page } from "@playwright/test";
import { accessibilityViolations, baseUrl, expect, test } from "./helpers";

test.use({ viewport: { width: 1700, height: 1000 } });

const grid = (page: Page) => page.getByRole("treegrid", { name: /Dependency matrix/ });
const inspector = (page: Page) => page.getByRole("complementary", { name: "Matrix details" });
const summary = (page: Page) => page.getByRole("list", { name: "Matrix summary" });
const rowHeader = (page: Page, name: string) => grid(page).getByRole("rowheader").filter({ has: page.getByRole("button", { name, exact: true }) });
const cell = (page: Page, label: string | RegExp): Locator => grid(page).getByRole("gridcell", { name: label });

async function openMatrix(page: Page, query = "") {
  await page.goto(`/timeline?view=matrix${query}`);
  await expect(grid(page)).toBeVisible();
}

test.describe("reading the matrix", () => {
  test.use({ baseURL: baseUrl("seeded") });

  test("is a view of the timeline that keeps its filters both ways", async ({ page }) => {
    await page.goto("/timeline?kind=project");
    await page.getByRole("link", { name: "Dependency matrix" }).click();
    await expect(page).toHaveURL(/kind=project/);
    await expect(page).toHaveURL(/view=matrix/);
    await expect(grid(page).getByRole("rowheader")).toHaveCount(4);

    await page.getByLabel("Type").selectOption("");
    await expect(page).toHaveURL(/view=matrix/);
    await expect(page).not.toHaveURL(/kind=/);
    await expect(grid(page).getByRole("rowheader")).toHaveCount(7);

    await page.getByRole("link", { name: "Gantt" }).click();
    await expect(page).not.toHaveURL(/view=/);
    await expect(page.getByRole("region", { name: "Portfolio timeline chart" })).toBeVisible();
  });

  test("shows each link once, in the row that waits, and the loop that rolling up reveals", async ({ page }) => {
    await openMatrix(page);
    await expect(summary(page)).toContainText("4 links");
    await expect(summary(page)).toContainText("1 knock-on");
    await expect(summary(page)).toContainText("1 loop");
    await expect(cell(page, /^GC-rich assembly kit waits on LNP formulation optimisation: Knock-on/)).toHaveCount(1);
    await expect(cell(page, /^LNP formulation optimisation waits on GC-rich assembly kit/)).toHaveCount(0);

    // By flow, the two halves of the loop sit together and say so.
    await page.getByRole("button", { name: "By flow" }).click();
    await expect(grid(page).getByText("Loop 1")).toHaveCount(2);

    // Expanding shows it was a hand-off between milestones, not a true circle.
    await page.getByRole("button", { name: "Expand mRNA lead molecule" }).click();
    await expect(grid(page).getByText("Loop 1")).toHaveCount(0);
    await expect(summary(page)).not.toContainText("loop");
    await expect(cell(page, /^Analytical package ready waits on IVT process locked: Already met/)).toHaveCount(1);
  });

  test("traces a chain and previews a slip, without saving anything", async ({ page }) => {
    await openMatrix(page);
    await page.getByRole("button", { name: "Expand LNP formulation optimisation" }).click();
    await page.getByRole("button", { name: "12-week stability read-out", exact: true }).click();

    await expect(inspector(page).getByRole("heading", { level: 2 })).toContainText("12-week stability read-out");
    await expect(rowHeader(page, "GC-rich assembly kit")).toContainText("Downstream");

    await inspector(page).getByRole("button", { name: "4 weeks" }).click();
    const ripple = inspector(page).getByRole("region", { name: "If it slipped" });
    await expect(ripple).toContainText("Draft kit protocol (GC-rich assembly kit)");
    await expect(ripple).toContainText("28 days later");
    await expect(rowHeader(page, "GC-rich assembly kit")).toContainText("+28d");
    await expect(ripple).toContainText("Nothing is saved");

    // Clicking the name again clears the selection, and the guide comes back.
    await page.getByRole("button", { name: "12-week stability read-out", exact: true }).click();
    await expect(inspector(page)).toContainText("Reading the matrix");
  });

  test("a collapsed item's slip carries its milestones, as its row carries their links", async ({ page }) => {
    await openMatrix(page);
    await page.getByRole("button", { name: "LNP formulation optimisation", exact: true }).click();
    await inspector(page).getByRole("button", { name: "4 weeks" }).click();
    await expect(inspector(page).getByRole("region", { name: "If it slipped" })).toContainText("Draft kit protocol (GC-rich assembly kit)");
    await expect(rowHeader(page, "GC-rich assembly kit")).toContainText("+28d");
  });

  test("refuses a loop before anything is saved", async ({ page }) => {
    await openMatrix(page);
    await page.getByRole("button", { name: "Expand LNP formulation optimisation" }).click();
    await page.getByRole("button", { name: "Expand mRNA lead molecule" }).click();
    // The lead molecule waits for the LNP work to start, so LNP can't wait on the lead molecule.
    await cell(page, "LNP formulation optimisation and mRNA lead molecule: no link").click();
    await expect(inspector(page)).toContainText("That would make a loop");
    await expect(inspector(page).getByRole("button", { name: "Add dependency" })).toHaveCount(0);
  });

  test("keeps its arrangement in the URL, through a reload and a change of filter", async ({ page }) => {
    await openMatrix(page);
    await page.getByRole("button", { name: "By flow" }).click();
    await expect(page).toHaveURL(/view=matrix&arrange=flow/);
    await expect(grid(page).getByText("Loop 1")).toHaveCount(2);

    await page.reload();
    await expect(page.getByRole("button", { name: "By flow" })).toHaveAttribute("aria-pressed", "true");

    await page.getByLabel("Priority").selectOption("high");
    await expect(page).toHaveURL(/priority=high/);
    await expect(page).toHaveURL(/arrange=flow/);
    await expect(page.getByRole("button", { name: "By flow" })).toHaveAttribute("aria-pressed", "true");

    // The plan's order is the default, so choosing it clears the URL; the Gantt has no use for an arrangement.
    await page.getByRole("button", { name: "As planned" }).click();
    await expect(page).not.toHaveURL(/arrange=/);
    await page.goto("/timeline?view=matrix&arrange=date");
    await expect(page.getByRole("link", { name: "Gantt" })).not.toHaveAttribute("href", /arrange/);
    await page.goto("/timeline?view=matrix&arrange=sideways");
    await expect(page.getByRole("button", { name: "As planned" })).toHaveAttribute("aria-pressed", "true");
  });

  test("is a single stop for Tab, starting on the first name", async ({ page }) => {
    await openMatrix(page);
    await page.getByRole("button", { name: "Expand all" }).focus();
    await page.keyboard.press("Tab");
    await expect(grid(page).getByRole("rowheader").first()).toBeFocused();
    await page.keyboard.press("Tab");
    expect(await grid(page).evaluate((element) => element.contains(document.activeElement))).toBe(false);
  });

  test("expands and collapses rows from a name, as a treegrid does", async ({ page }) => {
    await openMatrix(page);
    const header = rowHeader(page, "LNP formulation optimisation");
    const row = grid(page).getByRole("row").filter({ has: page.getByRole("button", { name: "LNP formulation optimisation", exact: true }) });
    await header.focus();
    await page.keyboard.press("ArrowRight");
    await expect(row).toHaveAttribute("aria-expanded", "true");
    await expect(rowHeader(page, "12-week stability read-out")).toHaveCount(1);
    await expect(header).toBeFocused();

    // Down onto a milestone, then Left goes back up to its parent, and Left again collapses it.
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowLeft");
    await expect(header).toBeFocused();
    await page.keyboard.press("ArrowLeft");
    await expect(row).toHaveAttribute("aria-expanded", "false");

    // Enter on a name traces it. Right on a collapsed name expands it first, then moves into the cells.
    await page.keyboard.press("Enter");
    await expect(inspector(page).getByRole("heading", { level: 2 })).toContainText("LNP formulation optimisation");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(grid(page).getByRole("gridcell").and(page.locator(":focus"))).toHaveCount(1);
  });

  test("keeps the focus on its item when expanding reorders the rows", async ({ page }) => {
    await openMatrix(page, "&arrange=date");
    const header = rowHeader(page, "mRNA lead molecule");
    await header.focus();
    await page.keyboard.press("ArrowRight");
    await expect(rowHeader(page, "IVT process locked")).toHaveCount(1);
    await expect(header).toBeFocused();
  });

  test("works from the keyboard", async ({ page }) => {
    await openMatrix(page);
    await grid(page).getByRole("gridcell").first().focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowRight");
    await expect(grid(page).locator('[data-r="1"][data-c="2"]')).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(inspector(page)).toContainText("Row 2 · column 3");
    await page.keyboard.press("Escape");
    await expect(inspector(page)).toContainText("Reading the matrix");
  });

  test("has no serious accessibility problems with something selected", async ({ page }) => {
    await openMatrix(page);
    await page.getByRole("button", { name: "Expand all" }).click();
    await page.getByRole("button", { name: "GC-rich assembly kit", exact: true }).click();
    expect(await accessibilityViolations(page)).toEqual([]);
  });

  test("can show only linked work", async ({ page }) => {
    await openMatrix(page);
    const before = await grid(page).getByRole("rowheader").count();
    await page.getByRole("button", { name: "Only linked work" }).click();
    await expect(grid(page).getByRole("rowheader")).not.toHaveCount(before);
    await expect(rowHeader(page, "GC-rich assembly kit")).toHaveCount(1);
  });
});

test.describe("editing links in the matrix", () => {
  test.use({ baseURL: baseUrl("matrix") });
  test.describe.configure({ mode: "serial" });

  test("adds a dependency from an empty cell, and removes it again, with both logged", async ({ page }) => {
    await openMatrix(page);
    await cell(page, "Enzymatic capping route and GC-rich assembly kit: no link").click();
    await inspector(page).getByLabel("Why (optional)").fill("Uses the kit's assembly protocol.");
    await inspector(page).getByRole("button", { name: "Add dependency" }).click();
    await expect(inspector(page).getByRole("status")).toHaveText("Dependency added.");
    await expect(cell(page, /^Enzymatic capping route waits on GC-rich assembly kit/)).toHaveCount(1);
    await expect(inspector(page)).toContainText("Enzymatic capping route waits for GC-rich assembly kit to finish.");

    await inspector(page).getByRole("button", { name: "Remove" }).click();
    await expect(inspector(page).getByRole("status")).toHaveText("Dependency removed.");
    await expect(cell(page, "Enzymatic capping route and GC-rich assembly kit: no link")).toHaveCount(1);

    await page.goto("/risks-decisions?tab=activity");
    await expect(page.locator("main")).toContainText('"Enzymatic capping route" now waits for "GC-rich assembly kit" to finish: Uses the kit\'s assembly protocol.');
    await expect(page.locator("main")).toContainText('"Enzymatic capping route" no longer waits for "GC-rich assembly kit"');
  });
});
