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

const SEEDED_SCENARIO = "Move Anika 20% to the difficult-DNA objective";

function tableRow(page: Page, region: string, name: string): Locator {
  return page.getByRole("region", { name: region }).getByRole("row").filter({ has: page.getByRole("rowheader", { name }) });
}

test.describe("planning with an empty database", () => {
  test.use({ baseURL: baseUrl("empty") });

  test("scenarios explain what they need first", async ({ page }) => {
    await page.goto("/people/scenarios");
    await expect(page.getByText("npm run seed")).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);
  });
});

test.describe("what-if scenarios", () => {
  test("a discarded scenario is kept on record, with no comparison and no way to act on it", async ({ page }) => {
    await page.goto("/people/scenarios");
    await page.getByRole("link", { name: "Pull Ben onto the kit" }).click();
    await expect(page.getByText(/^Discarded on /)).toBeVisible();
    await expect(page.getByText(/Ben Hartley on GC-rich assembly kit/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Promote to plan" })).toHaveCount(0);
    expect(await accessibilityViolations(page)).toEqual([]);
  });

  test("a new scenario models a move, refuses one too big, and leaves the plan alone", async ({ page }) => {
    await page.goto("/people");
    const before = (await page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: /Daniel Osei/ }) }).first().textContent()) ?? "";

    await page.getByRole("link", { name: "What-if scenarios" }).click();
    const create = await openPanel(page, "New scenario");
    await create.getByLabel("Name").fill("Daniel helps the kit");
    await create.getByRole("button", { name: "Create scenario" }).click();
    await expect(page.locator("h1")).toHaveText("Daniel helps the kit");
    await expect(page.getByText("Nothing yet. Add a move")).toBeVisible();

    const dialog = await openPanel(page, "Add a move");
    const fill = async (amount: string) => {
      await dialog.getByLabel("Who moves").selectOption({ label: "Daniel Osei" });
      await dialog.getByLabel("From", { exact: true }).selectOption({ label: "LNP formulation optimisation" });
      await dialog.getByLabel("To", { exact: true }).selectOption({ label: "GC-rich assembly kit" });
      await dialog.getByLabel(/^Amount/).fill(amount);
      await dialog.getByRole("button", { name: "Add move" }).click();
    };
    await fill("500");
    await expect(dialog.getByRole("alert")).toContainText('less than the 5 FTE to move');
    await fill("30");
    await expect(dialog).toBeHidden();

    await expect(tableRow(page, "What this scenario changes", "Daniel Osei")).toHaveCount(2);
    await expect(tableRow(page, "Work this scenario changes", "GC-rich assembly kit").first()).toContainText("50 to 80 of 150");
    await expect(page.getByText(/can't show what happens to delivery dates/)).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);

    await page.goto("/people");
    await expect(page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: /Daniel Osei/ }) }).first()).toHaveText(before);

    // Taking one side out brings that line back to the real plan.
    await page.goBack();
    await page.getByRole("button", { name: "Remove Daniel Osei on GC-rich assembly kit from this scenario" }).click();
    await expect(tableRow(page, "What this scenario changes", "Daniel Osei")).toHaveCount(1);
  });

  test("question 8: see a move's impact, then commit it and find it in the plan and the decision log", async ({ page }) => {
    await page.goto("/people/scenarios");
    await page.getByRole("link", { name: SEEDED_SCENARIO }).click();
    await expect(page.locator("h1")).toHaveText(SEEDED_SCENARIO);

    // The impact on capacity, and on other work, before committing.
    await expect(tableRow(page, "People this scenario changes", "Chiara Conti")).toContainText("130% to 110%");
    await expect(tableRow(page, "Work this scenario changes", "GC-rich assembly kit")).toContainText("50 to 10 of 150");
    await expect(tableRow(page, "Work this scenario changes", "Improve yield in difficult DNA constructs")).toContainText("80 to 100 of 80");
    await expect(page.getByRole("link", { name: "Chiara Conti" }).first()).toBeVisible();
    await expect(page.getByText(/^Under-resourced: .* allocated of .* required$/).first()).toBeVisible();

    const planCell = () => page.getByRole("row").filter({ has: page.getByRole("button", { name: "Change Anika Rao on Improve yield in difficult DNA constructs" }) }).getByRole("cell");
    const scenarioUrl = page.url();
    await page.goto("/people/allocations?view=time");
    await expect(planCell().nth(1)).toHaveText("60");
    await page.goto(scenarioUrl);

    const dialog = await openPanel(page, "Promote to plan");
    await expect(dialog.getByText(/Anika Rao on Improve yield in difficult DNA constructs: 80% FTE/)).toBeVisible();
    await dialog.getByRole("button", { name: "Promote", exact: true }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Why").fill("The kit is blocked anyway, and the DNA work needs the time.");
    await dialog.getByLabel("Decided by").selectOption({ label: "Michal" });
    await dialog.getByRole("button", { name: "Promote", exact: true }).click();
    await expect(page.getByText(/^Promoted on /)).toBeVisible();
    await expect(page.getByRole("button", { name: "Add a move" })).toHaveCount(0);

    await page.goto("/people/allocations?view=time");
    await expect(planCell().nth(1)).toHaveText("80");

    await page.goto("/risks-decisions?tab=decisions");
    const decision = page.locator("main li").filter({ hasText: `Promoted scenario "${SEEDED_SCENARIO}"` });
    await expect(decision).toContainText("The kit is blocked anyway");
    await page.goto("/risks-decisions?tab=activity");
    await expect(page.getByRole("link", { name: `Promoted scenario "${SEEDED_SCENARIO}" to the plan` })).toBeVisible();
  });
});

test.describe("planned against actual", () => {
  test("says what's a correction and what's only the plan, and a correction shows at once", async ({ page }) => {
    await page.goto("/people?view=consumption");
    await expect(page.getByText("Nothing is measured here")).toBeVisible();
    const capping = page.getByRole("row").filter({ has: page.getByRole("button", { name: "Add time on Enzymatic capping route" }) });
    await expect(capping).toContainText("as planned");
    await expect(capping).toContainText("corrected, planned 80");

    const person = page.getByRole("row").filter({ has: page.getByRole("button", { name: "Correct Ben Hartley on Enzymatic capping route" }) });
    await expect(person).not.toContainText("planned 20");
    const dialog = await openPanel(page, "Correct Ben Hartley on Enzymatic capping route");
    await dialog.getByLabel(/^Really spent/).fill("5");
    await dialog.getByLabel("What happened").fill("Pulled onto the mRNA runs");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(person).toContainText("planned 20: Pulled onto the mRNA runs");
    expect(await accessibilityViolations(page)).toEqual([]);

    // A correction to the past doesn't change the plan ahead.
    await page.goto("/people/allocations?view=time");
    const plan = page.getByRole("row").filter({ has: page.getByRole("button", { name: "Change Ben Hartley on Enzymatic capping route" }) }).getByRole("cell");
    await expect(plan.nth(0)).toHaveText("20");
  });
});

test.describe("trends", () => {
  test("show how things moved, with every figure in a table, and no serious accessibility problems", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Trends" }).click();
    await expect(page.locator("h1")).toHaveText("Trends");
    await expect(page.locator('nav[aria-label="Main"] a[aria-current="page"]')).toContainText("Executive Dashboard");
    await expect(page.getByText("6 snapshots")).toBeVisible();
    await expect(page.getByRole("img", { name: /^Team utilisation: / })).toBeVisible();
    await expect(page.getByRole("button", { name: "Take snapshot now" })).toHaveCount(0);

    await page.getByText("Every figure, snapshot by snapshot").click();
    await expect(page.getByRole("region", { name: "Every figure, snapshot by snapshot" }).getByRole("row")).toHaveCount(7);
    expect(await accessibilityViolations(page)).toEqual([]);
  });

  test("the crosshair works by keyboard as well as by hover", async ({ page }) => {
    await page.goto("/trends");
    const chart = page.getByRole("img", { name: /^Team utilisation: / });
    await chart.focus();
    const figure = page.locator("figure").filter({ has: chart });
    const tooltipDate = figure.locator("strong + span");
    await expect(figure.locator("strong")).toHaveText(/%$/);
    const newest = await tooltipDate.textContent();
    await page.keyboard.press("ArrowLeft");
    await expect(tooltipDate).not.toHaveText(newest ?? "");
    await chart.blur();
    await expect(figure.locator("strong")).toHaveCount(0);
    await chart.hover();
    await expect(figure.locator("strong")).toBeVisible();
  });
});

test.describe("the snapshot on opening the app", () => {
  test.use({ baseURL: baseUrl("snapshots") });

  test("is taken when one is due, once, and shows on the next look", async ({ page }) => {
    await page.goto("/trends");
    await expect(page.getByText("6 snapshots")).toBeVisible();
    await expect(async () => {
      await page.reload();
      await expect(page.getByText("7 snapshots")).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 10_000 });
    await expect(page.getByText(/\(today\)/)).toBeVisible();
    await page.reload();
    await expect(page.getByText("7 snapshots")).toBeVisible();
  });
});

test.describe("the evidence repository", () => {
  const item = (page: Page, title: string) => page.locator("main li").filter({ hasText: title });

  test("finds evidence by search and filter, and links back to what it supports", async ({ page }) => {
    await page.goto("/risks-decisions?tab=evidence");
    await expect(page.getByText("Supplier datasheet")).toHaveCount(0);
    expect(await accessibilityViolations(page)).toEqual([]);

    await page.getByRole("searchbox", { name: "Search" }).fill("cost model");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/q=cost/);
    const record = item(page, "Capping cost model");
    await expect(record).toBeVisible();
    await expect(page.locator("main li")).toHaveCount(1);
    await record.getByRole("link", { name: "Capping route feasibility" }).click();
    await expect(page).toHaveURL(/\/gates\//);
    await expect(page.getByRole("region", { name: "Evidence" })).toContainText("Capping cost model");

    await page.goto("/risks-decisions?tab=evidence&kind=nonsense&supports=nonsense&age=nonsense");
    await expect(item(page, "Capping cost model")).toBeVisible();
    await page.goto("/risks-decisions?tab=evidence&archived=1");
    await expect(item(page, "Supplier datasheet")).toContainText("Archived");
  });

  test("a web address is a link that opens elsewhere, a file reference is text to copy, and a script is never a link", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/risks-decisions?tab=evidence&archived=1");
    const web = item(page, "Supplier datasheet").getByRole("link", { name: "https://example.org/datasheets/polymerase-rev1" });
    await expect(web).toHaveAttribute("target", "_blank");
    await expect(web).toHaveAttribute("rel", /noopener/);

    const file = item(page, "Capping cost model");
    await expect(file.getByRole("link", { name: /file:/ })).toHaveCount(0);
    await file.getByRole("button", { name: "Copy path" }).click();
    await expect(file.getByRole("button", { name: "Copied" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("file:///shared/capping/cost-model.xlsx");

    const dialog = await openPanel(page, "Add evidence");
    await dialog.getByLabel("Title").fill("Hostile address");
    await dialog.getByLabel("Link or file location").fill("javascript:alert(1)");
    await dialog.getByRole("button", { name: "Add evidence" }).click();
    await expect(dialog).toBeHidden();
    await expect(item(page, "Hostile address").locator("a[href^='javascript']")).toHaveCount(0);
    await expect(item(page, "Hostile address").getByRole("button", { name: "Copy path" })).toBeVisible();
  });

  test("a record can be corrected, linked to more, archived and brought back, all on the record", async ({ page }) => {
    await page.goto("/risks-decisions?tab=evidence");
    let dialog = await openPanel(page, "Add evidence");
    await dialog.getByLabel("What it supports").selectOption({ label: "Project: GC-rich assembly kit" });
    await dialog.getByLabel("Title").fill("Batch record");
    await dialog.getByRole("button", { name: "Add evidence" }).click();
    await expect(dialog).toBeHidden();

    dialog = await openPanel(page, "Edit Batch record");
    await dialog.getByLabel("Summary").fill("Batch four held up.");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(item(page, "Batch record")).toContainText("Batch four held up.");

    dialog = await openPanel(page, "Link Batch record to something else");
    await dialog.getByLabel("What it also supports").selectOption({ label: "Project: mRNA lead molecule" });
    await dialog.getByRole("button", { name: "Link", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(item(page, "Batch record").getByRole("link", { name: "mRNA lead molecule" })).toBeVisible();

    await item(page, "Batch record").getByRole("button", { name: "Archive" }).click();
    const archive = page.getByRole("dialog");
    await archive.getByLabel("Why").fill("Wrong batch.");
    await archive.getByRole("button", { name: "Archive", exact: true }).click();
    await expect(archive).toBeHidden();
    await expect(item(page, "Batch record")).toHaveCount(0);

    await page.goto("/risks-decisions?tab=evidence&archived=1");
    await page.getByRole("button", { name: "Bring back Batch record" }).click();
    await expect(item(page, "Batch record")).not.toContainText("Archived");

    await page.goto("/risks-decisions?tab=activity");
    await expect(page.getByText('Archived evidence "Batch record": Wrong batch.').first()).toBeVisible();
  });
});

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
    const dialog = await openPanel(page, "Change Farid Nasser on Enzymatic capping route");
    await dialog.getByLabel("From").fill(ahead.date);
    await dialog.getByLabel(/^Amount/).fill("70");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog).toBeHidden();

    const cells = page.getByRole("row").filter({ has: page.getByRole("button", { name: "Change Farid Nasser on Enzymatic capping route" }) }).getByRole("cell");
    await expect(cells.nth(0)).toHaveText("60");
    await expect(cells.nth(3)).toHaveText("70");

    await page.goto("/risks-decisions?tab=activity");
    await expect(page.getByText(/Farid Nasser on "Enzymatic capping route" set to 0\.7 FTE from /)).toBeVisible();
  });

  test("a date before today is refused, and says why", async ({ page }) => {
    await page.goto("/people/allocations?view=time");
    const dialog = await openPanel(page, "Change Farid Nasser on Enzymatic capping route");
    await dialog.getByLabel("From").fill("2020-01-01");
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText("can't start before today");
  });
});
