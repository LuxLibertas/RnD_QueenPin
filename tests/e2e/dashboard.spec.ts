// The Phase 1 done-when, success questions 1, 2, 3 and 7. The dashboard summarises (ADR 0010); the rows behind
// each summary are one click away on the objectives and projects lists, which share the portfolio table.
import type { Locator, Page } from "@playwright/test";
import { baseUrl, expect, test } from "./helpers";

test.use({ baseURL: baseUrl("seeded") });

function row(page: Page, name: string): Locator {
  return page.getByRole("row").filter({ has: page.getByRole("rowheader", { name }) });
}

function kpi(page: Page, label: RegExp): Locator {
  return page.getByRole("link", { name: label });
}

test.describe("KPI cards", () => {
  test("show the planned values", async ({ page }) => {
    await page.goto("/");
    await expect(kpi(page, /Active objectives/)).toContainText("3");
    await expect(kpi(page, /Active projects/)).toContainText("4");
    await expect(kpi(page, /Milestones due in 30 days/)).toContainText("5");
    await expect(kpi(page, /Gates awaiting decision/)).toContainText("4");
    await expect(kpi(page, /Overdue milestones/)).toContainText("2");
    await expect(kpi(page, /Team utilisation/)).toContainText("Over capacity");
  });

  const CARDS = [
    { label: /Active objectives/, count: 3, path: "/objectives?filter=active" },
    { label: /Active projects/, count: 4, path: "/projects?filter=active" },
    { label: /Milestones due in 30 days/, count: 5, path: "/milestones-gates?filter=due-soon" },
    { label: /Gates awaiting decision/, count: 4, path: "/milestones-gates?filter=awaiting" },
    { label: /Overdue milestones/, count: 2, path: "/milestones-gates?filter=overdue" },
  ];

  for (const card of CARDS) {
    test(`${card.label.source} opens a list with the same number of rows`, async ({ page }) => {
      await page.goto("/");
      await kpi(page, card.label).click();
      await expect(page).toHaveURL(new RegExp(`${card.path.replace("?", "\\?")}$`));
      await expect(page.locator("main table tbody tr")).toHaveCount(card.count);
    });
  }

  test("Team utilisation opens the people list", async ({ page }) => {
    await page.goto("/");
    await kpi(page, /Team utilisation/).click();
    await expect(page).toHaveURL(/\/people$/);
    await expect(row(page, "Chiara Conti")).toContainText("Over capacity");
  });
});

test.describe("Q1: are we working on the right objectives?", () => {
  test("rows show importance, priority, progress and confidence", async ({ page }) => {
    await page.goto("/objectives");
    const dna = row(page, "Improve yield in difficult DNA constructs");
    await expect(dna).toContainText("High");
    await expect(dna).toContainText("High importance");
    await expect(dna).toContainText("Medium confidence");
    await expect(dna).toContainText("Full-length yield on GC-rich panel");
    await expect(dna).toContainText("41.5% of 60%");
  });

  test("a target that moved between versions is called out", async ({ page }) => {
    await page.goto("/objectives");
    await expect(row(page, "Improve yield in difficult DNA constructs")).toContainText("Target moved");
    await expect(row(page, "Deliver a clinical-grade mRNA candidate")).not.toContainText("Target moved");
  });

  test("an objective with no project still appears, flagged as stale", async ({ page }) => {
    await page.goto("/objectives");
    const stability = row(page, "Predict mRNA stability from sequence");
    await expect(stability).toContainText("Low confidence");
    await expect(stability).toContainText("Stale");
  });

  test("there's no overall percentage anywhere in an objective's progress", async ({ page }) => {
    await page.goto("/objectives");
    await expect(row(page, "Improve yield in difficult DNA constructs").getByText(/\d+% complete/)).toHaveCount(0);
  });
});

test.describe("Q2: which projects are progressing, delayed or blocked?", () => {
  test("mRNA reads on track and on schedule", async ({ page }) => {
    await page.goto("/projects");
    const mrna = row(page, "mRNA lead molecule");
    await expect(mrna).toContainText("Active");
    await expect(mrna).toContainText("On track");
    await expect(mrna).toContainText("On schedule");
  });

  test("LNP reads at risk with its real slip", async ({ page }) => {
    await page.goto("/projects");
    const lnp = row(page, "LNP formulation optimisation");
    await expect(lnp).toContainText("At risk");
    await expect(lnp).toContainText("21 days behind");
  });

  test("the kit reads blocked, off track and under-resourced", async ({ page }) => {
    await page.goto("/projects");
    const kit = row(page, "GC-rich assembly kit");
    await expect(kit).toContainText("Blocked");
    await expect(kit).toContainText("Off track");
    await expect(kit).toContainText("30 days behind");
    await expect(kit).toContainText("Under-resourced");
    await expect(kit).toContainText("50 of 150% FTE");
  });

  test("the dashboard sums projects up by health, and each card opens its project", async ({ page }) => {
    await page.goto("/");
    const projects = page.getByRole("region", { name: /^Project Projects/ });
    await expect(projects.getByRole("list", { name: "Projects by health" })).toContainText("1On track");
    await expect(projects.getByRole("list", { name: "Projects by health" })).toContainText("2At risk");
    await expect(projects.getByRole("list", { name: "Projects by health" })).toContainText("1Off track");
    const kit = projects.getByRole("listitem").filter({ has: page.getByRole("link", { name: "GC-rich assembly kit" }) });
    await expect(kit).toContainText("Off track");
    await expect(kit).toContainText("30 days behind");
    await expect(kit).toContainText("Blocked");
    await expect(kit).toContainText("Under-resourced");
    await kit.getByRole("link", { name: "GC-rich assembly kit" }).click();
    await expect(page.locator("h1")).toHaveText("GC-rich assembly kit");
  });

  test("the dashboard shows objectives by confidence, with their furthest criterion", async ({ page }) => {
    await page.goto("/");
    const objectives = page.getByRole("region", { name: /^Objective Objectives/ });
    await expect(objectives.getByRole("list", { name: "Objectives by confidence" })).toContainText("1Low confidence");
    const dna = objectives.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Improve yield in difficult DNA constructs" }) });
    await expect(dna).toContainText("Medium confidence");
    await expect(dna).toContainText("41.5% of 60%");
    await expect(objectives.getByRole("listitem").filter({ hasText: "Predict mRNA stability from sequence" })).toContainText("Stale");
  });

  test("each group leads to its full table", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("region", { name: /^Project Projects/ }).getByRole("link", { name: "Full table" }).click();
    await expect(page).toHaveURL(/\/projects$/);
    await expect(row(page, "mRNA lead molecule")).toContainText("On track");
  });
});

test.describe("Q3: what are the next milestones and gates?", () => {
  test("each row names what's next", async ({ page }) => {
    await page.goto("/projects");
    await expect(row(page, "LNP formulation optimisation")).toContainText("Formulation go/no-go");
    await page.goto("/objectives");
    await expect(row(page, "Improve yield in difficult DNA constructs")).toContainText("10x runs complete");
  });

  test("overdue next steps say so", async ({ page }) => {
    await page.goto("/projects");
    await expect(row(page, "GC-rich assembly kit")).toContainText("Draft kit protocol");
    await expect(row(page, "GC-rich assembly kit")).toContainText("Overdue");
  });

  test("the timeline draws every current item, with gates and milestones as different shapes", async ({ page }) => {
    await page.goto("/timeline");
    for (const name of ["Improve yield in difficult DNA constructs", "mRNA lead molecule", "GC-rich assembly kit"]) {
      await expect(page.getByRole("link", { name, exact: true }).first()).toBeVisible();
    }
    await expect(page.locator('svg a[aria-label^="Gate:"] path').first()).toBeAttached();
    await expect(page.locator('svg a[aria-label^="Milestone:"] circle').first()).toBeAttached();
  });

  test("the timeline lists what's next in words, overdue first", async ({ page }) => {
    await page.goto("/timeline");
    const section = page.getByRole("region", { name: "Upcoming milestones and gates" });
    const rows = section.locator("tbody tr");
    await expect(rows.first()).toContainText("Cost model complete");
    await expect(rows.first()).toContainText("overdue");
    await expect(section).toContainText("Lead candidate selection");
  });

  test("decision congestion is flagged, and explained", async ({ page }) => {
    await page.goto("/timeline");
    const hotspots = page.getByRole("region", { name: "Decision congestion" });
    await expect(hotspots).toContainText("Hotspot");
    await expect(hotspots).toContainText("gates and critical milestones");
  });

  test("zoom changes the chart's scale, and expanding shows each marker by name", async ({ page }) => {
    await page.goto("/timeline");
    const chart = page.getByRole("region", { name: "Portfolio timeline chart" }).locator('svg[role="presentation"]').first();
    const widthAt = async () => Number(await chart.getAttribute("width"));

    const quarter = await widthAt();
    await page.getByRole("button", { name: "Month", exact: true }).click();
    expect(await widthAt()).toBeGreaterThan(quarter);
    await page.getByRole("button", { name: "Year", exact: true }).click();
    expect(await widthAt()).toBeLessThan(quarter);

    await expect(page.getByRole("link", { name: "Sequence shortlist agreed", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Expand mRNA lead molecule" }).click();
    await expect(page.getByRole("link", { name: "Sequence shortlist agreed", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Collapse mRNA lead molecule" }).click();
    await expect(page.getByRole("link", { name: "Sequence shortlist agreed", exact: true })).toHaveCount(0);
  });

  test("the chart opens with today in view", async ({ page }) => {
    await page.goto("/timeline");
    const flag = page.getByText("Today", { exact: true }).first();
    await expect(flag).toBeInViewport();
  });
});

test.describe("Q7: what decisions do I need to make?", () => {
  function panel(page: Page): Locator {
    return page.getByRole("region", { name: "Decisions needed" });
  }

  test("the overdue gate leads, and says why it's there", async ({ page }) => {
    await page.goto("/");
    const first = panel(page).getByRole("listitem").first();
    await expect(first).toContainText("Formulation go/no-go");
    await expect(first).toContainText("Overdue");
    await expect(first).toContainText("Decision overdue by 5 days");
    await expect(first).toContainText("12-week stability read-out");
  });

  test("upcoming gates and the open condition follow, in date order", async ({ page }) => {
    await page.goto("/");
    const items = panel(page).getByRole("listitem");
    await expect(items).toHaveCount(5);
    await expect(items.nth(1)).toContainText("Scale-up readiness");
    await expect(items.nth(1)).toContainText("Decision due in 12 days");
    await expect(items.nth(4)).toContainText("Qualify a second cellulose supplier");
    await expect(items.nth(4)).toContainText("Process lock review");
  });

  test("what's beyond the look-ahead and what's already met stay out", async ({ page }) => {
    await page.goto("/");
    await expect(panel(page)).not.toContainText("Analogue supply check");
    await expect(panel(page)).not.toContainText("Document the clean-up");
  });

  test("each decision sits on one time axis, overdue before today", async ({ page }) => {
    await page.goto("/");
    const items = panel(page).getByRole("listitem");
    await expect(items.first()).toContainText("5 days overdue");
    await expect(items.nth(1)).toContainText("In 12 days");
    const overdue = await items.first().locator('[class*="diamond"]').boundingBox();
    const upcoming = await items.nth(1).locator('[class*="diamond"]').boundingBox();
    const today = await items.first().locator('[class*="todayLine"]').boundingBox();
    expect(overdue?.x).toBeLessThan(today?.x ?? 0);
    expect(upcoming?.x).toBeGreaterThan(today?.x ?? 0);
  });

  test("a decision opens its gate", async ({ page }) => {
    await page.goto("/");
    await panel(page).getByRole("link", { name: "Scale-up readiness" }).click();
    await expect(page.locator("h1")).toContainText("Scale-up readiness");
  });

  test("the panel is visible without scrolling", async ({ page }) => {
    await page.goto("/");
    await expect(panel(page).getByRole("heading")).toBeInViewport();
    await expect(panel(page).getByRole("listitem").first()).toBeInViewport();
  });
});

test.describe("Q5 and Q6 at a glance: team load", () => {
  function team(page: Page): Locator {
    return page.getByRole("region", { name: "Team load" });
  }

  test("lists everyone, over capacity first, and says so in words", async ({ page }) => {
    await page.goto("/");
    const links = team(page).getByRole("listitem").getByRole("link");
    await expect(links).toHaveCount(7);
    await expect(links.first()).toHaveAccessibleName(/^Daniel Osei \d+% over capacity$/);
    await expect(team(page).getByRole("link", { name: /^Elena Petrova \d+%$/ })).toBeVisible();
  });

  test("a person's bar opens that person", async ({ page }) => {
    await page.goto("/");
    await team(page).getByRole("link", { name: /^Chiara Conti/ }).click();
    await expect(page.locator("h1")).toHaveText("Chiara Conti");
  });

  test("sits beside the decisions on a wide screen", async ({ page }) => {
    await page.goto("/");
    const decisions = await page.getByRole("heading", { name: "Decisions needed" }).boundingBox();
    const load = await page.getByRole("heading", { name: "Team load" }).boundingBox();
    expect(load?.y).toBe(decisions?.y);
    expect(load?.x).toBeGreaterThan(decisions?.x ?? 0);
  });
});
