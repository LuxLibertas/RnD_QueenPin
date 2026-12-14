// The Phase 2 done-when, questions 5 and 6, and the attention panel behind them.
import type { Locator, Page } from "@playwright/test";
import { accessibilityViolations, baseUrl, expect, openPanel, test } from "./helpers";

function group(page: Page, name: string): Locator {
  return page.getByRole("region", { name, exact: true });
}

/**
 * These servers seed relative to today, and someone near the capacity limit tips over or back as leave enters the
 * 28-day window. So the count isn't fixed here. `tests/attention.test.ts` pins the exact flags on a fixed date.
 */
async function resourceFlagCount(page: Page): Promise<number> {
  const count = Number(await group(page, "Resources and people").getByRole("heading").locator("span").innerText());
  expect(count).toBeGreaterThanOrEqual(8);
  return count;
}


function row(page: Page, name: string): Locator {
  return page.getByRole("row").filter({ has: page.getByRole("rowheader", { name }) });
}

test.describe("attention panel", () => {
  test.use({ baseURL: baseUrl("seeded") });

  test("shows each group's count, and its worst three", async ({ page }) => {
    await page.goto("/");
    await expect(group(page, "Schedule").getByRole("heading")).toContainText("3");
    await resourceFlagCount(page);
    await expect(group(page, "Risks").getByRole("heading")).toContainText("1");
    await expect(group(page, "Freshness").getByRole("heading")).toContainText("1");
    await expect(group(page, "Resources and people").getByRole("listitem").getByRole("link")).toHaveCount(3);
  });

  test("says how many to act on and to watch, and gives each its first reason", async ({ page }) => {
    await page.goto("/");
    await expect(group(page, "Schedule")).toContainText("2 to act on");
    await expect(group(page, "Schedule")).toContainText("1 to watch");
    const item = group(page, "Schedule").getByRole("listitem").filter({ has: page.getByRole("link", { name: "Draft kit protocol" }) });
    await expect(item).toContainText(/Overdue by \d+ days \(\+3 more\)/);
    await expect(item).not.toContainText("Marked as blocked");
  });

  test("the full list has every flag, and the dashboard leads to it", async ({ page }) => {
    await page.goto("/");
    const count = await resourceFlagCount(page);
    await group(page, "Resources and people").getByRole("link", { name: `All ${count}, with reasons` }).click();
    await expect(page).toHaveURL(/\/attention#attention-resources$/);
    await expect(page.locator("h1")).toHaveText("Needs attention");
    await expect(page.locator('nav[aria-label="Main"] a[aria-current="page"]')).toContainText("Executive Dashboard");
    await expect(group(page, "Resources and people").getByRole("listitem").getByRole("link")).toHaveCount(count);
  });

  test("gives one row to one thing, with every reason", async ({ page }) => {
    await page.goto("/attention");
    const schedule = group(page, "Schedule");
    await expect(schedule.getByRole("link", { name: "Draft kit protocol" })).toHaveCount(1);
    const item = schedule.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Draft kit protocol" }) }).first();
    await expect(item).toContainText("in GC-rich assembly kit");
    await expect(item).toContainText(/Overdue by \d+ days/);
    await expect(item).toContainText("Marked as blocked");
    await expect(item).toContainText(`Waiting on "12-week stability read-out"`);
    await expect(item).toContainText(/Could slip by \d+ days to/);
  });

  test("flags go to the thing they're about", async ({ page }) => {
    await page.goto("/");
    await group(page, "Freshness").getByRole("link", { name: "Predict mRNA stability from sequence" }).click();
    await expect(page.locator("h1")).toContainText("Predict mRNA stability from sequence");
  });

  test("states severity in words", async ({ page }) => {
    await page.goto("/");
    await expect(group(page, "Risks")).toContainText("Act");
    await expect(group(page, "Freshness")).toContainText("Watch");
  });

  test("the decisions come before it, and the first flags are on the first screen", async ({ page }) => {
    await page.goto("/");
    const decisions = await page.getByRole("heading", { name: "Decisions needed" }).boundingBox();
    const attention = await page.getByRole("heading", { name: "Needs attention" }).boundingBox();
    expect(decisions?.y).toBeLessThan(attention?.y ?? 0);
    expect(attention?.y).toBeLessThan(900);
  });
});

test.describe("Q5: are resources allocated appropriately?", () => {
  test.use({ baseURL: baseUrl("seeded") });

  test("By work shows who's on an item, against what it needs", async ({ page }) => {
    await page.goto("/people?view=work");
    const kit = row(page, "GC-rich assembly kit");
    await expect(kit).toContainText("Anika Rao 30% FTE");
    await expect(kit).toContainText("Chiara Conti 20% FTE");
    await expect(kit).toContainText("50% FTE");
    await expect(kit).toContainText("150% FTE");
    await expect(kit).toContainText("Short by 100% FTE");
  });

  test("By work puts the biggest shortfall first", async ({ page }) => {
    await page.goto("/people?view=work");
    await expect(page.locator("main table tbody tr").first()).toContainText("GC-rich assembly kit");
  });

  test("the two tabs and the grid agree, because they read the same records", async ({ page }) => {
    await page.goto("/people");
    await expect(row(page, "Anika Rao")).toContainText("GC-rich assembly kit 30% FTE");
    await page.getByRole("link", { name: "By work" }).click();
    await expect(row(page, "GC-rich assembly kit")).toContainText("Anika Rao 30% FTE");
    await page.goto("/people/allocations");
    await expect(page.getByLabel("Anika Rao on GC-rich assembly kit")).toHaveValue("30");
  });

  test("the bar states its figures for anyone not looking at it", async ({ page }) => {
    await page.goto("/people");
    await expect(row(page, "Chiara Conti").getByRole("img", { name: "130% FTE allocated, against 100% FTE available" })).toBeVisible();
  });

  test("By work has no serious accessibility problems", async ({ page }) => {
    await page.goto("/people?view=work");
    expect(await accessibilityViolations(page)).toEqual([]);
  });
});

test.describe("Q6: who is overloaded or a single point of failure?", () => {
  test.use({ baseURL: baseUrl("seeded") });

  test("shows overload in words, most stretched first", async ({ page }) => {
    await page.goto("/people");
    const chiara = row(page, "Chiara Conti");
    await expect(chiara).toContainText("Over capacity");
    await expect(chiara).toContainText("Spread across 4 work items at once, above the limit of 3");
    await expect(page.locator("main table tbody tr").first()).toContainText("Daniel Osei");
  });

  test("names a skill's only holder and the work needing it, on both tabs", async ({ page }) => {
    for (const path of ["/people", "/people?view=work"]) {
      await page.goto(path);
      const section = page.getByRole("region", { name: "Single points of failure" });
      await expect(section).toContainText("LC-MS: Only Chiara Conti holds this skill, and LNP formulation optimisation and mRNA lead molecule need it");
    }
  });

  test("names the one person on critical work", async ({ page }) => {
    await page.goto("/people?view=work");
    await expect(row(page, "Predict mRNA stability from sequence")).toContainText("Critical work with only Elena Petrova on it");
  });

  test("a skill flag on the dashboard goes to that list", async ({ page }) => {
    await page.goto("/attention");
    const resources = group(page, "Resources and people");
    await resources.getByRole("link", { name: "LC-MS" }).click();
    await expect(page).toHaveURL(/\/people#single-points$/);
    await expect(page.getByRole("region", { name: "Single points of failure" })).toBeInViewport();
  });
});

test.describe("freshness on event pages", () => {
  test.use({ baseURL: baseUrl("seeded") });

  test("milestones and gates say when they last changed", async ({ page }) => {
    await page.goto("/milestones-gates?filter=all");
    await page.getByRole("link", { name: "Draft kit protocol" }).first().click();
    await expect(page.locator("main")).toContainText(/Last updated: (Today|\d+ days? ago|Never)/);
    await page.goto("/milestones-gates?filter=awaiting");
    await page.getByRole("link", { name: /kit|formulation|scale/i }).first().click();
    await expect(page.locator("main")).toContainText(/Last updated: (Today|\d+ days? ago|Never)/);
  });
});

test.describe("flags respond to the data", () => {
  test.use({ baseURL: baseUrl("attention") });
  test.describe.configure({ mode: "serial" });

  test("dealing with the cause clears the flag", async ({ page }) => {
    await page.goto("/");
    const schedule = group(page, "Schedule");
    await schedule.getByRole("link", { name: "Cost model complete" }).click();
    const dialog = await openPanel(page, "Complete");
    await dialog.getByRole("button", { name: "Complete", exact: true }).click();
    await expect(dialog).toBeHidden();
    await page.goto("/");
    await expect(schedule.getByRole("link", { name: "Cost model complete" })).toHaveCount(0);
    await expect(schedule.getByRole("heading")).toContainText("2");
  });

  test("a change in Settings changes what fires", async ({ page }) => {
    await page.goto("/attention");
    const resources = group(page, "Resources and people");
    const chiara = resources.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Chiara Conti", exact: true }) });
    await expect(chiara).toContainText("Spread across 4 work items");

    await page.goto("/settings");
    const dialog = await openPanel(page, "Edit");
    await dialog.getByLabel("Maximum simultaneous priorities").fill("4");
    await dialog.getByLabel("Stale after (days)").fill("365");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog).toBeHidden();

    await page.goto("/attention");
    await expect(chiara).toContainText("Over capacity");
    await expect(chiara).not.toContainText("Spread across");
    await expect(group(page, "Freshness")).toContainText("Nothing flagged.");
  });
});

for (const [database, server] of [["seed data", "seeded"], ["an empty database", "empty"]] as const) {
  test.describe(`the attention page with ${database}`, () => {
    test.use({ baseURL: baseUrl(server) });

    test("loads under the dashboard, with no serious accessibility problems", async ({ page }) => {
      const response = await page.goto("/attention");
      expect(response?.status()).toBe(200);
      await expect(page.locator("h1")).toHaveText("Needs attention");
      await expect(page.locator('nav[aria-label="Main"] a[aria-current="page"]')).toContainText("Executive Dashboard");
      expect(await accessibilityViolations(page)).toEqual([]);
    });
  });
}

test.describe("the attention page with an empty database", () => {
  test.use({ baseURL: baseUrl("empty") });

  test("teaches rather than showing a blank", async ({ page }) => {
    await page.goto("/attention");
    await expect(page.getByText("npm run seed")).toBeVisible();
  });
});
