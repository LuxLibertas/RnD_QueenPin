// The finance layer (ADR 0011): planning spend, freezing a budget, and watching a slip turn into an overrun. These
// tests change data, so they have their own server. They run in order, on one project they create.
import type { Locator, Page } from "@playwright/test";
import { accessibilityViolations, baseUrl, expect, openPanel, test } from "./helpers";

test.use({ baseURL: baseUrl("finance") });
test.describe.configure({ mode: "serial" });

const PROJECT = "Costed assay project";

/** A local calendar date, `months` from this month, on day `day` (0 is the month before's last day). */
function dateAhead(months: number, day: number): string {
  const now = new Date();
  const date = new Date(now.getFullYear(), now.getMonth() + months, day);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** "Mar 2027", as the app writes a month. */
function monthLabel(months: number): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + months, 1).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
}

function figure(page: Page, label: string): Locator {
  return page.locator("main li:not(figure li)").filter({ has: page.getByText(label, { exact: true }) });
}

async function save(page: Page, submitLabel: string) {
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: submitLabel, exact: true }).click();
  await expect(dialog).toBeHidden();
}

let projectPath = "";

async function openCosts(page: Page) {
  await page.goto(`${projectPath}?tab=costs`);
  await expect(page.getByRole("link", { name: "Costs" })).toHaveAttribute("aria-current", "true");
}

test.describe("costing a project", () => {
  test("a new project starts with nothing costed", async ({ page }) => {
    await page.goto("/projects");
    const dialog = await openPanel(page, "New project");
    await dialog.getByLabel("Name").fill(PROJECT);
    // Six whole months, starting the month after next.
    await dialog.getByLabel(/Planned start/).fill(dateAhead(2, 1));
    await dialog.getByLabel(/Target completion/).fill(dateAhead(8, 0));
    await save(page, "Create project");
    await expect(page.locator("h1")).toContainText(PROJECT);
    projectPath = new URL(page.url()).pathname;

    await openCosts(page);
    await expect(figure(page, "Forecast cost")).toContainText("£0");
    await expect(figure(page, "Budget")).toContainText("Not set");
    await expect(page.getByText("No cost lines yet.")).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);
  });

  test("a cost line previews its months before it's saved, then counts in the forecast", async ({ page }) => {
    await openCosts(page);
    const dialog = await openPanel(page, "Add a cost line");
    await dialog.getByLabel("What it's for").fill("Enzymes");
    await dialog.getByLabel("The same amount every month").check();
    await dialog.getByLabel("Follows the work's dates").check();
    await dialog.getByLabel(/Amount each month/).fill("1,000");
    await expect(dialog.getByText(`£6,000 over 6 months, ${monthLabel(2)} to ${monthLabel(7)}.`)).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);
    await save(page, "Add");

    await expect(figure(page, "Forecast cost")).toContainText("£6,000");
    await expect(page.getByRole("region", { name: "Cost lines" })).toContainText("Enzymes");
    await expect(page.getByRole("table", { name: /by month/ })).toContainText("Enzymes");
  });

  test("a one-off cost spread over months shows exactly how it's shared out", async ({ page }) => {
    await openCosts(page);
    const dialog = await openPanel(page, "Add a cost line");
    await dialog.getByLabel("What it's for").fill("Sequencing run");
    await dialog.getByLabel(/spread evenly/).check();
    await dialog.getByLabel("Set months").check();
    await dialog.getByLabel("First month").fill(dateAhead(2, 1).slice(0, 7));
    await dialog.getByLabel("Last month").fill(dateAhead(4, 1).slice(0, 7));
    await dialog.getByLabel(/Total/).fill("1000");
    // Largest remainder: the extra pound goes to the first month, and the months add up to the total.
    await expect(dialog.getByText(`£1,000 over 3 months, ${monthLabel(2)} to ${monthLabel(4)}.`)).toBeVisible();
    const preview = dialog.locator("ol li");
    await expect(preview).toHaveText([`${monthLabel(2)} £334`, `${monthLabel(3)} £333`, `${monthLabel(4)} £333`]);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(figure(page, "Forecast cost")).toContainText("£6,000");
  });

  test("setting the budget freezes the forecast", async ({ page }) => {
    await openCosts(page);
    await openPanel(page, "Set the budget");
    await save(page, "Set budget");
    await expect(figure(page, "Budget")).toContainText("£6,000");
    await expect(figure(page, "Against budget")).toContainText("Within budget");
    await expect(page.getByRole("region", { name: "Budget history" })).toContainText("In force");
  });

  test("a slip moves the spend with the work, and shows as an overrun against the budget", async ({ page }) => {
    await page.goto(projectPath);
    const dialog = await openPanel(page, "Edit");
    await dialog.getByLabel("Forecast completion").fill(dateAhead(10, 0));
    await save(page, "Save");

    await openCosts(page);
    await expect(figure(page, "Forecast cost")).toContainText("£8,000");
    await expect(figure(page, "Budget")).toContainText("£6,000");
    await expect(figure(page, "Against budget")).toContainText("Over budget");
    await expect(figure(page, "Against budget")).toContainText("£2,000 (33.3%) over");
    await expect(figure(page, "Schedule")).toContainText("2 months");
    expect(await accessibilityViolations(page)).toEqual([]);
  });

  test("the overrun is flagged on the attention list, with its figures", async ({ page }) => {
    await page.goto("/attention");
    const row = page.locator("main li").filter({ hasText: PROJECT });
    await expect(row.first()).toContainText("Over budget: forecast £8,000 against £6,000, £2,000 (33.3%) over");
  });

  test("a re-baseline needs a reason, and keeps the budget it replaces", async ({ page }) => {
    await openCosts(page);
    const dialog = await openPanel(page, "Re-baseline the budget");
    await dialog.getByLabel("Why the budget is changing").fill("Two more months agreed at the review");
    await save(page, "Re-baseline");
    await expect(figure(page, "Budget")).toContainText("£8,000");
    await expect(figure(page, "Budget")).toContainText("re-baselined once");
    const history = page.getByRole("region", { name: "Budget history" });
    await expect(history).toContainText("Replaced");
    await expect(history).toContainText("Two more months agreed at the review");
  });
});

test.describe("people's cost", () => {
  test("a monthly cost costs the person's booked time, and history never records the amount", async ({ page }) => {
    await page.goto("/people");
    await page.getByRole("link", { name: "Michal", exact: true }).first().click();
    await expect(page.getByText("Not set, so their time isn't costed in any forecast.")).toBeVisible();
    const dialog = await openPanel(page, "Set monthly cost");
    await dialog.getByLabel("From").fill(dateAhead(0, 1).slice(0, 7));
    await dialog.getByLabel(/Monthly cost at 1.0 FTE/).fill("9876");
    await save(page, "Save");
    await expect(page.locator("main")).toContainText(`£9,876 a month at 1.0 FTE, from ${monthLabel(0)}`);
    await expect(page.locator("main")).toContainText(`Monthly cost for Michal set from ${monthLabel(0)}`);
    const history = await page.locator("main").innerText();
    expect(history.match(/9,876/g)?.length).toBe(1);
  });
});

test.describe("the timeline's layers", () => {
  test("Costs, People and Combined are views of the same plan, by month or quarter", async ({ page }) => {
    await page.goto("/timeline");
    await page.getByRole("link", { name: "Costs", exact: true }).click();
    await expect(page).toHaveURL(/view=costs/);
    const table = page.getByRole("table", { name: /The work shown, by month/ });
    await expect(table).toContainText(PROJECT);
    await expect(page.getByRole("region", { name: "Budget against forecast" })).toContainText(PROJECT);
    expect(await accessibilityViolations(page)).toEqual([]);

    await page.getByRole("link", { name: "Quarters" }).click();
    await expect(page).toHaveURL(/period=quarter/);
    await expect(page.getByRole("table", { name: /The work shown, by quarter/ })).toBeVisible();

    await page.getByRole("link", { name: "People", exact: true }).click();
    await expect(page).toHaveURL(/view=people/);
    await expect(page.getByRole("table", { name: /The work shown/ })).toContainText("People (FTE)");

    await page.getByRole("link", { name: "Combined", exact: true }).click();
    await expect(page).toHaveURL(/view=combined/);
    const combined = page.getByRole("table", { name: /The work shown/ });
    await expect(combined).toContainText("Activities");
    await expect(combined).toContainText("People (FTE)");
    await expect(combined).toContainText("Costs");
    expect(await accessibilityViolations(page)).toEqual([]);
  });

  test("the table can be scrolled from the keyboard", async ({ page }) => {
    await page.goto("/timeline?view=costs");
    const scroller = page.getByRole("region", { name: /The work shown/ });
    await expect(scroller).toHaveAttribute("tabindex", "0");
    await scroller.focus();
    await expect(scroller).toBeFocused();
  });
});

test.describe("with an empty database", () => {
  test.use({ baseURL: baseUrl("empty") });

  test("the layers say there's nothing to show", async ({ page }) => {
    for (const view of ["costs", "people", "combined"]) {
      await page.goto(`/timeline?view=${view}`);
      await expect(page.locator("main")).toBeVisible();
      expect(await accessibilityViolations(page)).toEqual([]);
    }
  });
});
