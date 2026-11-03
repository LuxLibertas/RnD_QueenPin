// Q4, version diffs and keyboard shortcuts: the last of Phase 2.
import type { Page } from "@playwright/test";
import { baseUrl, expect, test } from "./helpers";

test.use({ baseURL: baseUrl("seeded") });

function row(page: Page, name: string) {
  return page.getByRole("row").filter({ has: page.getByRole("rowheader", { name }) });
}

test.describe("Q4: what evidence supports continuing our current approaches?", () => {
  test("each objective row says how many approaches have evidence", async ({ page }) => {
    await page.goto("/?view=objectives");
    await expect(row(page, "Improve yield in difficult DNA constructs")).toContainText("2 current approaches, 1 with no evidence");
    await expect(row(page, "Predict mRNA stability from sequence")).toContainText("1 current approach, with no evidence");
  });

  test("the row leads to the view, at that objective", async ({ page }) => {
    await page.goto("/?view=objectives");
    await row(page, "Predict mRNA stability from sequence").getByRole("link", { name: /current approach/ }).click();
    await expect(page).toHaveURL(/\/objectives\?view=approaches#objective-/);
    await expect(page.getByRole("region", { name: "Predict mRNA stability from sequence" })).toBeInViewport();
  });

  test("the view lists status, evidence, its date and the latest gate outcome", async ({ page }) => {
    await page.goto("/objectives?view=approaches");
    const dna = page.getByRole("region", { name: "Improve yield in difficult DNA constructs" });
    const polymerase = dna.getByRole("row").filter({ hasText: "engineered high-processivity polymerase" });
    await expect(polymerase).toContainText("Supported");
    await expect(polymerase).toContainText("GO,");
    await expect(polymerase.locator("td").nth(1)).toHaveText("1");
    await expect(polymerase.locator("td").nth(2)).not.toHaveText("None");
  });

  test("a current approach with nothing behind it is flagged, and a dropped one isn't", async ({ page }) => {
    await page.goto("/objectives?view=approaches");
    const stability = page.getByRole("region", { name: "Predict mRNA stability from sequence" });
    await expect(stability.getByRole("row").filter({ hasText: "Published degradation data" })).toContainText("No evidence");
    const dna = page.getByRole("region", { name: "Improve yield in difficult DNA constructs" });
    await expect(dna.getByRole("row").filter({ hasText: "Refuted" }).first()).not.toContainText("No evidence");
  });

  test("current approaches come first", async ({ page }) => {
    await page.goto("/objectives?view=approaches");
    const rows = page.getByRole("region", { name: "Improve yield in difficult DNA constructs" }).locator("tbody tr");
    await expect(rows.last()).toContainText(/Refuted|Abandoned/);
  });

  test("it's a tab beside the other lists", async ({ page }) => {
    await page.goto("/objectives");
    await page.getByRole("link", { name: "Approaches and evidence" }).click();
    await expect(page).toHaveURL(/view=approaches/);
    await expect(page.getByRole("link", { name: "Approaches and evidence" })).toHaveAttribute("aria-current", "true");
    await page.getByRole("link", { name: "Current", exact: true }).click();
    await expect(page.locator("main table").first()).toContainText("Improve yield");
  });
});

test.describe("version diffs", () => {
  async function openDna(page: Page) {
    await page.goto("/objectives");
    await page.getByRole("link", { name: "Improve yield in difficult DNA constructs", exact: true }).click();
  }

  test("show a moved target between versions", async ({ page }) => {
    await openDna(page);
    const v2 = page.locator("#version-2");
    await expect(v2).toContainText("Changes from version 1");
    await expect(v2).toContainText("Target moved");
    await expect(v2).toContainText(/target 40% to 60%/);
  });

  test("show text before and after, and an added criterion", async ({ page }) => {
    await openDna(page);
    const v3 = page.locator("#version-3");
    await expect(v3).toContainText("Changes from version 2");
    await expect(v3).toContainText("Before");
    await expect(v3).toContainText("After");
    await expect(v3).toContainText("Added:");
    await expect(v3).not.toContainText("Target moved");
  });

  test("the first version has nothing to compare with", async ({ page }) => {
    await openDna(page);
    await expect(page.locator("#version-1")).not.toContainText("Changes from");
  });

  test("a gate set against an older version links straight to what changed", async ({ page }) => {
    await page.goto("/milestones-gates?filter=all");
    await page.getByRole("link", { name: "Route selection", exact: true }).first().click();
    await expect(page.locator("main")).toContainText("Set against version 1");
    await page.getByRole("link", { name: "See what changed" }).click();
    await expect(page).toHaveURL(/\/objectives\/[^#]+#version-2$/);
    await expect(page.locator("#version-2")).toBeInViewport();
  });
});

test.describe("keyboard shortcuts", () => {
  /** Keys pressed before hydration do nothing, so these retry until the page is listening. */
  async function press(page: Page, keys: string[], check: () => Promise<void>) {
    await expect(async () => {
      for (const key of keys) await page.keyboard.press(key);
      await check();
    }).toPass({ timeout: 10_000 });
  }

  test("/ opens search", async ({ page }) => {
    await page.goto("/");
    await press(page, ["/"], () => expect(page.getByRole("combobox", { name: /Search for a record/ })).toBeFocused({ timeout: 500 }));
  });

  test("g then a letter jumps to a section", async ({ page }) => {
    await page.goto("/");
    await press(page, ["g", "o"], () => expect(page.locator("h1")).toHaveText("Objectives", { timeout: 500 }));
    await press(page, ["g", "t"], () => expect(page.locator("h1")).toHaveText("Portfolio Timeline", { timeout: 500 }));
    await press(page, ["g", "e"], () => expect(page.locator("h1")).toHaveText("People & Resources", { timeout: 500 }));
    await press(page, ["g", "d"], () => expect(page.locator("h1")).toHaveText("Executive Dashboard", { timeout: 500 }));
  });

  test("an unknown letter does nothing, and a later g o still works", async ({ page }) => {
    await page.goto("/");
    await press(page, ["g", "z"], () => expect(page.locator("h1")).toHaveText("Executive Dashboard", { timeout: 200 }));
    await press(page, ["g", "o"], () => expect(page.locator("h1")).toHaveText("Objectives", { timeout: 500 }));
  });

  test("? lists them, and Escape closes the list", async ({ page }) => {
    await page.goto("/");
    const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await press(page, ["?"], () => expect(dialog).toBeVisible({ timeout: 500 }));
    await expect(dialog).toContainText("Risks & Decisions");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("they're reachable from the sidebar", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /Keyboard shortcuts/ }).click();
    await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeHidden();
  });

  test("they don't fire while typing", async ({ page }) => {
    await page.goto("/risks-decisions?tab=decisions");
    const box = page.getByRole("searchbox", { name: "Search" });
    await box.click();
    await page.keyboard.type("go/?");
    await expect(box).toHaveValue("go/?");
    await expect(page.locator("h1")).toHaveText("Risks & Decisions");
    await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeHidden();
  });

  test("they don't fire with a panel open", async ({ page }) => {
    await page.goto("/risks-decisions");
    await page.getByRole("button", { name: "Add a risk" }).click();
    const panel = page.getByRole("dialog");
    await expect(panel).toBeVisible();
    await panel.getByLabel("Description").blur();
    await page.keyboard.press("g");
    await page.keyboard.press("o");
    await expect(page.locator("h1")).toHaveText("Risks & Decisions");
    await expect(panel).toBeVisible();
  });
});
