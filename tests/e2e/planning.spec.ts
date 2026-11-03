// Advanced planning: the allocation plan over time. These tests change data, so they have their own server.
import type { Locator, Page } from "@playwright/test";
import { accessibilityViolations, baseUrl, expect, openPanel, test } from "./helpers";

test.use({ baseURL: baseUrl("planning") });

function row(page: Page, name: string | RegExp): Locator {
  return page.getByRole("row").filter({ has: page.getByRole("rowheader", { name }) });
}

/** The first of the month a number of months from now, for a date no slower test can overtake. */
function firstOfMonthAhead(months: number): { date: string; label: string } {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth() + months, 1);
  const date = `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, "0")}-01`;
  return { date, label: first.toLocaleDateString("en-GB", { month: "short", year: "numeric" }) };
}

test.describe("the plan over time", () => {
  test("shows the months ahead, and has no serious accessibility problems", async ({ page }) => {
    await page.goto("/people/allocations?view=time");
    const ahead = firstOfMonthAhead(1);
    await expect(page.getByRole("columnheader", { name: ahead.label }).first()).toBeVisible();
    await expect(row(page, "Chiara Conti").first()).toContainText("Over");
    expect(await accessibilityViolations(page)).toEqual([]);
  });

  test("a change later on shows in that month, and leaves earlier months alone", async ({ page }) => {
    await page.goto("/people/allocations?view=time");
    const ahead = firstOfMonthAhead(3);
    const dialog = await openPanel(page, "Change Anika Rao on GC-rich assembly kit");
    await dialog.getByLabel("From").fill(ahead.date);
    await dialog.getByLabel(/^Amount/).fill("70");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog).toBeHidden();

    const cells = page.getByRole("row").filter({ has: page.getByRole("button", { name: "Change Anika Rao on GC-rich assembly kit" }) }).getByRole("cell");
    await expect(cells.nth(0)).toHaveText("30");
    await expect(cells.nth(3)).toHaveText("70");

    await page.goto("/risks-decisions?tab=activity");
    await expect(page.getByText(/Anika Rao on "GC-rich assembly kit" set to 0\.7 FTE from /)).toBeVisible();
  });

  test("a date before today is refused, and says why", async ({ page }) => {
    await page.goto("/people/allocations?view=time");
    const dialog = await openPanel(page, "Change Anika Rao on GC-rich assembly kit");
    await dialog.getByLabel("From").fill("2020-01-01");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText("can't start before today");
  });
});
