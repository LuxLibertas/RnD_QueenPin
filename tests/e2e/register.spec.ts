// Risks & Decisions: the matrix filters the register, the log is searchable, and nothing falls off the record.
import type { Locator, Page } from "@playwright/test";
import { baseUrl, expect, openPanel, test } from "./helpers";

function riskRow(page: Page, name: string | RegExp): Locator {
  return page.getByRole("row").filter({ has: page.getByRole("rowheader", { name }) });
}

function logItem(page: Page, name: string): Locator {
  return page.locator("main li").filter({ hasText: name });
}

async function save(page: Page, label: string) {
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: label, exact: true }).click();
  await expect(dialog).toBeHidden();
}

test.describe("reading the register", () => {
  test.use({ baseURL: baseUrl("seeded") });

  test("a matrix cell filters the register, and choosing it again clears the filter", async ({ page }) => {
    await page.goto("/risks-decisions");
    await expect(page.locator("main table").last().locator("tbody tr")).toHaveCount(4);
    await page.getByRole("link", { name: "Probability 4, impact 5: 1 risk, score 20, critical" }).click();
    await expect(page).toHaveURL(/p=4&i=5/);
    const rows = page.locator("main table").last().locator("tbody tr");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText("All LC-MS release methods depend on one analyst");
    await expect(rows.first()).toContainText("Critical");
    await page.getByRole("link", { name: "Probability 4, impact 5: 1 risk, score 20, critical" }).click();
    await expect(page).toHaveURL(/\/risks-decisions$/);
  });

  test("the highest score comes first, and past reviews are flagged", async ({ page }) => {
    await page.goto("/risks-decisions");
    const first = page.locator("main table").last().locator("tbody tr").first();
    await expect(first).toContainText("20 (4 × 5)");
    await expect(first).toContainText("Past review");
  });

  test("nonsense in the URL shows the whole register", async ({ page }) => {
    await page.goto("/risks-decisions?p=9&i=abc");
    await expect(page.locator("main table").last().locator("tbody tr")).toHaveCount(4);
  });

  test("a flag on the dashboard goes to its row", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("region", { name: "Risks", exact: true }).getByRole("link", { name: /All LC-MS/ }).click();
    await expect(page).toHaveURL(/\/risks-decisions#risk-/);
    await expect(riskRow(page, /All LC-MS/)).toBeInViewport();
  });

  test("the decision log reads gate decisions and other decisions together", async ({ page }) => {
    await page.goto("/risks-decisions?tab=decisions");
    await expect(page.locator("main")).toContainText("Drop the second construct class from the kit");
    await expect(page.locator("main")).toContainText("Process lock review");
  });

  test("search and filter narrow it, and survive a reload", async ({ page }) => {
    await page.goto("/risks-decisions?tab=decisions");
    await page.getByRole("searchbox", { name: "Search" }).fill("second construct");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/q=second/);
    await expect(page.locator("main")).toContainText("1 decision,");
    await page.reload();
    await expect(page.locator("main")).toContainText("Drop the second construct class from the kit");

    await page.goto("/risks-decisions?tab=decisions");
    await page.getByLabel("Type").selectOption("priority");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.locator("main")).toContainText("Prioritise the mRNA candidate");
    await expect(page.locator("main")).not.toContainText("Drop the second construct");
  });

  test("a search with nothing to show says so", async ({ page }) => {
    await page.goto("/risks-decisions?tab=decisions&q=zzzzz");
    await expect(page.locator("main")).toContainText("No decisions match.");
  });

  test("a corrected decision stays visible, beside what replaced it", async ({ page }) => {
    await page.goto("/risks-decisions?tab=decisions&q=prioritise");
    await expect(page.locator("main")).toContainText("Corrected later");
    await expect(page.locator("main")).toContainText("Why corrected:");
    await expect(page.locator("main li").filter({ hasText: "Corrected later" }).getByRole("button", { name: "Correct" })).toHaveCount(0);
  });

  test("gate history lists only gate decisions, and each opens its gate", async ({ page }) => {
    await page.goto("/risks-decisions?tab=gates");
    await expect(page.locator("main")).not.toContainText("Drop the second construct");
    await page.getByRole("link", { name: "Process lock review" }).first().click();
    await expect(page.locator("h1")).toContainText("Process lock review");
  });

  test("activity shows what changed, across the portfolio", async ({ page }) => {
    await page.goto("/risks-decisions?tab=activity");
    await expect(page.locator("main")).toContainText("The newest 100 changes of");
    await expect(page.locator("main")).toContainText("Raised risk: All LC-MS release methods depend on one analyst");
    await page.getByRole("link", { name: /Show 100 more/ }).click();
    await expect(page).toHaveURL(/show=200/);
  });
});

test.describe("keeping the register", () => {
  test.use({ baseURL: baseUrl("register") });
  test.describe.configure({ mode: "serial" });

  const NAME = "Freezer contract may lapse";

  test("adds a risk, which lands on the matrix", async ({ page }) => {
    await page.goto("/risks-decisions");
    const dialog = await openPanel(page, "Add a risk");
    await dialog.getByLabel("Work it affects").selectOption({ label: "mRNA lead molecule" });
    await dialog.getByLabel("Description").fill(NAME);
    await dialog.getByLabel("Probability").selectOption("5");
    await dialog.getByLabel("Impact").selectOption("5");
    await save(page, "Add");
    await expect(page.getByRole("link", { name: "Probability 5, impact 5: 1 risk, score 25, critical" })).toBeVisible();
    await expect(riskRow(page, NAME)).toContainText("25 (5 × 5)");
  });

  test("a new critical risk reaches the attention list, with its reason", async ({ page }) => {
    await page.goto("/attention");
    await expect(page.getByRole("region", { name: "Risks", exact: true })).toContainText(NAME);
    await expect(page.getByRole("region", { name: "Risks", exact: true })).toContainText("Scores 25 (5 × 5)");
  });

  test("an edit moves it, and history says what changed", async ({ page }) => {
    await page.goto("/risks-decisions");
    await riskRow(page, NAME).getByRole("button", { name: "Edit" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Probability").selectOption("2");
    await dialog.getByLabel("Status").selectOption("mitigating");
    await save(page, "Save");
    await expect(riskRow(page, NAME)).toContainText("10 (2 × 5)");
    await expect(riskRow(page, NAME)).toContainText("Mitigating");
    await page.goto("/risks-decisions?tab=activity");
    await expect(page.locator("main")).toContainText(`Risk "${NAME}": score 25 to 10 (2 × 5), status Open to Mitigating`);
  });

  test("closing takes it off the matrix, and it stays on record", async ({ page }) => {
    await page.goto("/risks-decisions");
    await riskRow(page, NAME).getByRole("button", { name: "Close" }).click();
    await page.getByRole("dialog").getByLabel("Why").fill("Contract renewed");
    await save(page, "Close risk");
    await expect(page.getByRole("link", { name: /Probability 2, impact 5/ }).first()).not.toHaveAccessibleName(/2 risks/);
    await page.getByText("Closed risks (1)").click();
    await expect(riskRow(page, NAME)).toContainText("Closed");
    await page.goto("/risks-decisions?tab=activity");
    await expect(page.locator("main")).toContainText(`Closed risk "${NAME}": Contract renewed`);
  });

  test("archiving hides it, and it can be brought back", async ({ page }) => {
    await page.goto("/risks-decisions");
    await page.getByText("Closed risks (1)").click();
    await riskRow(page, NAME).getByRole("button", { name: "Archive" }).click();
    await page.getByRole("dialog").getByLabel("Why").fill("Duplicate");
    await save(page, "Archive");
    await expect(page.getByText("Closed risks")).toHaveCount(0);
    await page.getByText("Archived risks (1)").click();
    await page.getByRole("button", { name: "Bring back" }).click();
    await expect(page.getByText("Closed risks (1)")).toBeVisible();
    await expect(page.getByText("Archived risks")).toHaveCount(0);
  });

  test("records a decision, and a correction keeps the original", async ({ page }) => {
    await page.goto("/risks-decisions?tab=decisions");
    const dialog = await openPanel(page, "Record a decision");
    await dialog.getByLabel("Decision", { exact: true }).fill("Pause the second site");
    await dialog.getByLabel("Category").selectOption("resources");
    await dialog.getByLabel("Rationale").fill("Budget");
    await save(page, "Record");
    await expect(logItem(page, "Pause the second site")).toContainText("Resources");

    await logItem(page, "Pause the second site").getByRole("button", { name: "Correct" }).click();
    const correction = page.getByRole("dialog");
    await correction.getByLabel("Decision", { exact: true }).fill("Close the second site");
    await correction.getByLabel("Why the correction").fill("Wrong word");
    await save(page, "Save correction");

    await expect(logItem(page, "Pause the second site")).toContainText("Corrected later");
    await expect(logItem(page, "Close the second site")).toContainText("Why corrected: Wrong word");
  });

  test("a correction with no reason is refused, and the form keeps what was typed", async ({ page }) => {
    await page.goto("/risks-decisions?tab=decisions&q=close%20second");
    await logItem(page, "Close the second site").getByRole("button", { name: "Correct" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Decision", { exact: true }).fill("Changed my mind");
    await dialog.getByLabel("Why the correction").evaluate((element) => element.removeAttribute("required"));
    await dialog.getByRole("button", { name: "Save correction" }).click();
    await expect(dialog).toContainText("A correction needs a reason");
    await expect(dialog.getByLabel("Decision", { exact: true })).toHaveValue("Changed my mind");
  });

  test("gate history keeps decisions from archived work", async ({ page }) => {
    await page.goto("/projects");
    await page.getByRole("link", { name: "Enzymatic capping route", exact: true }).click();
    const dialog = await openPanel(page, "Archive");
    await dialog.getByLabel("Why").fill("Route closed");
    await save(page, "Archive");
    await page.goto("/risks-decisions?tab=gates");
    const archived = page.locator("main li").filter({ hasText: "Enzymatic capping route" }).first();
    await expect(archived).toContainText("Archived");
  });
});
