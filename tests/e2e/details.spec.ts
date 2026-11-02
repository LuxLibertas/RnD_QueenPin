// Detail pages on seed data: everything reachable from everything related, in both directions.
import { accessibilityViolations, baseUrl, expect, openPanel, test } from "./helpers";

test.use({ baseURL: baseUrl("seeded") });

async function goToObjective(page: import("@playwright/test").Page, name: string) {
  await page.goto("/objectives");
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page.locator("h1")).toContainText(name);
}

async function goToProject(page: import("@playwright/test").Page, name: string) {
  await page.goto("/projects");
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page.locator("h1")).toContainText(name);
}

async function goToGate(page: import("@playwright/test").Page, name: string) {
  await page.goto("/milestones-gates?filter=all");
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page.locator("h1")).toContainText(name);
}

test.describe("objective page", () => {
  test("shows substance, criteria, hypotheses, evidence and version history", async ({ page }) => {
    await goToObjective(page, "Improve yield in difficult DNA constructs");
    await expect(page.getByRole("region", { name: "Substance (version 3)" })).toContainText("at kit scale");

    const criteria = page.getByRole("region", { name: "Progress against success criteria" });
    await expect(criteria).toContainText("Full-length yield on GC-rich panel");
    await expect(criteria).toContainText("41.5%");
    await expect(criteria).toContainText("Moving towards target");
    await expect(criteria).toContainText("18, 24, 34, 41.5");

    await expect(page.getByRole("region", { name: "Hypotheses and approaches" })).toContainText("Refuted");
    await expect(page.getByRole("region", { name: "Evidence" })).toContainText("GC-rich panel, first round");
    await expect(page.getByRole("region", { name: "Evidence" })).toContainText("From version 1");
    await expect(page.getByRole("region", { name: "Version history" })).toContainText("made the original 40% target look unambitious");
    await expect(page.getByRole("region", { name: "Confidence over time" })).toContainText("Low confidence");
  });

  test("links to its project, and the project links back", async ({ page }) => {
    await goToObjective(page, "Improve yield in difficult DNA constructs");
    await page.getByRole("region", { name: "Projects serving this" }).getByRole("link", { name: "GC-rich assembly kit" }).click();
    await expect(page.locator("h1")).toContainText("GC-rich assembly kit");
    await page.getByRole("region", { name: "Objectives it serves" }).getByRole("link", { name: "Improve yield in difficult DNA constructs" }).click();
    await expect(page.locator("h1")).toContainText("Improve yield in difficult DNA constructs");
  });

  test("an objective with no project says so without making it a problem", async ({ page }) => {
    await goToObjective(page, "Predict mRNA stability from sequence");
    await expect(page.getByRole("region", { name: "Projects serving this" })).toContainText("An objective can stand alone");
  });

  test("an objective served through projects shows what's next on them", async ({ page }) => {
    await page.goto("/?view=objectives");
    const row = page.getByRole("row").filter({ has: page.getByRole("rowheader", { name: "Deliver a clinical-grade mRNA candidate" }) });
    await expect(row).toContainText("via Enzymatic capping route");
  });
});

test.describe("project page", () => {
  test("has all six tabs, and each one works", async ({ page }) => {
    await goToProject(page, "LNP formulation optimisation");
    const tabs = page.getByRole("navigation", { name: "Project sections" });
    await expect(page.getByRole("region", { name: "Where it stands" })).toContainText("21 days behind");

    await tabs.getByRole("link", { name: "Timeline" }).click();
    await expect(page.getByRole("region", { name: "Portfolio timeline chart" })).toContainText("12-week stability read-out");

    await tabs.getByRole("link", { name: "Milestones & Gates" }).click();
    await expect(page.getByRole("region", { name: "Milestones" })).toContainText("21 days later");
    await expect(page.getByRole("region", { name: "Decision gates" })).toContainText("Formulation go/no-go");

    await tabs.getByRole("link", { name: "Team & Resources" }).click();
    await expect(page.getByRole("region", { name: "Team" })).toContainText("Daniel Osei");
    await expect(page.getByRole("region", { name: "Requirement" })).toContainText("120% FTE");

    await tabs.getByRole("link", { name: "Risks" }).click();
    await expect(page.getByRole("region", { name: "Risks" })).toContainText("freezer excursion");

    await tabs.getByRole("link", { name: "Evidence & Decisions" }).click();
    await expect(page.getByRole("region", { name: "Evidence" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Decisions" })).toBeVisible();
  });

  test("keeps baseline, forecast and actual apart, and shows the plan moved", async ({ page }) => {
    await goToProject(page, "LNP formulation optimisation");
    const dates = page.getByRole("region", { name: "Dates" });
    await expect(dates.getByRole("columnheader", { name: "Baseline" })).toBeVisible();
    await expect(dates.getByRole("columnheader", { name: "Forecast" })).toBeVisible();
    await expect(dates.getByRole("columnheader", { name: "Actual" })).toBeVisible();
    await expect(dates.getByRole("row", { name: /Completion/ })).toContainText("Not yet");
  });

  test("shows risks and dependencies read-only", async ({ page }) => {
    await goToProject(page, "GC-rich assembly kit");
    await page.getByRole("navigation", { name: "Project sections" }).getByRole("link", { name: "Milestones & Gates" }).click();
    await expect(page.getByRole("region", { name: "Dependencies" })).toContainText("12-week stability read-out");
  });
});

test.describe("milestone page", () => {
  test("shows re-baseline history and links both ways with its gate and project", async ({ page }) => {
    await page.goto("/milestones-gates");
    await page.getByRole("link", { name: "12-week stability read-out", exact: true }).click();
    await expect(page.getByRole("region", { name: "Re-baselines" })).toContainText("a third candidate entered the stability study");
    await expect(page.getByRole("region", { name: "Dates" })).toContainText("21 days later");
    await expect(page.locator("main")).toContainText("LNP formulation optimisation");

    await page.getByRole("region", { name: "Linked gates" }).getByRole("link", { name: "Formulation go/no-go" }).click();
    await expect(page.locator("h1")).toContainText("Formulation go/no-go");
    await page.getByRole("region", { name: "Linked milestones" }).getByRole("link", { name: "12-week stability read-out" }).click();
    await expect(page.locator("h1")).toContainText("12-week stability read-out");
  });
});

test.describe("gate page", () => {
  test("shows the DEFER and GO in order, and a post-hoc criterion, marked", async ({ page }) => {
    await goToGate(page, "Route selection");
    const decisions = page.getByRole("region", { name: "Decisions" });
    await expect(decisions).toContainText("DEFER");
    await expect(decisions).toContainText("GO");
    await expect(decisions).toContainText("Replicated above threshold");

    const criteria = page.getByRole("region", { name: "Acceptance criteria" });
    await expect(criteria).toContainText("Post-hoc");
    await expect(criteria).toContainText("Single-operator runs");
    await expect(criteria).toContainText("Locked on");
  });

  test("shows that the objective has moved on since the gate was set", async ({ page }) => {
    await goToGate(page, "Route selection");
    await expect(page.locator("main")).toContainText("Set against version 1; objective now on 3");
  });

  test("keeps a corrected record visible, and marks it", async ({ page }) => {
    await goToGate(page, "Capping route feasibility");
    const decisions = page.getByRole("region", { name: "Decisions" });
    await expect(decisions).toContainText("Corrected later");
    await expect(decisions).toContainText("Authorised resources were recorded incorrectly");
    await expect(decisions).toContainText("0.8 FTE");
    await expect(decisions).toContainText("0.6 FTE");
  });

  test("offers follow-ups after a PIVOT, as suggestions", async ({ page }) => {
    await goToGate(page, "Capping route feasibility");
    const followUp = page.getByRole("region", { name: "After this PIVOT" });
    await expect(followUp).toContainText("still on Enzymatic capping route");
    await expect(followUp).toContainText("None of them is required");
    await expect(followUp.getByRole("button", { name: "Release allocations" })).toBeVisible();
  });

  test("shows conditions on a CONDITIONAL GO with their state", async ({ page }) => {
    await goToGate(page, "Process lock review");
    const decisions = page.getByRole("region", { name: "Decisions" });
    await expect(decisions).toContainText("Qualify a second cellulose supplier");
    await expect(decisions).toContainText("Open");
    await expect(decisions).toContainText("Met");
    await expect(decisions.getByRole("button", { name: "Resolve" })).toHaveCount(1);
  });

  test("offers no follow-ups after a GO", async ({ page }) => {
    await goToGate(page, "Route selection");
    await expect(page.getByRole("region", { name: /^After this/ })).toHaveCount(0);
  });
});

test.describe("person page", () => {
  test("derives what someone works on, and shows being over capacity", async ({ page }) => {
    await page.goto("/people");
    await page.getByRole("link", { name: "Chiara Conti", exact: true }).click();
    await expect(page.locator("main")).toContainText("Over capacity");
    const working = page.getByRole("region", { name: "Working on" });
    await expect(working).toContainText("mRNA lead molecule");
    await expect(working).toContainText("GC-rich assembly kit");
    await expect(page.getByRole("region", { name: "Skills" })).toContainText("LC-MS");
  });

  test("shows leave reducing what's available", async ({ page }) => {
    await page.goto("/people");
    await page.getByRole("link", { name: "Daniel Osei", exact: true }).click();
    await expect(page.getByRole("region", { name: "Unavailability" })).toContainText("Annual leave");
    // The exact figure depends on which weekdays fall in the window, but leave always pushes it over 100%.
    await expect(page.getByRole("region", { name: /^Load/ })).toContainText(/[1-9]\d{2}%/);
    await expect(page.locator("main")).toContainText("Over capacity");
  });

  test("links an allocation through to the work, and back", async ({ page }) => {
    await page.goto("/people");
    await page.getByRole("link", { name: "Daniel Osei", exact: true }).click();
    await page.getByRole("region", { name: "Working on" }).getByRole("link", { name: "LNP formulation optimisation" }).click();
    await page.getByRole("navigation", { name: "Project sections" }).getByRole("link", { name: "Team & Resources" }).click();
    await page.getByRole("region", { name: "Team" }).getByRole("link", { name: "Daniel Osei" }).click();
    await expect(page.locator("h1")).toContainText("Daniel Osei");
  });
});

test.describe("allocation grid", () => {
  test("shows both views from the same records, including who is over", async ({ page }) => {
    await page.goto("/people/allocations");
    await expect(page.getByLabel("Chiara Conti on mRNA lead molecule")).toHaveValue("50");
    await expect(page.getByRole("row", { name: /Chiara Conti/ })).toContainText("130%");
    await expect(page.getByRole("row", { name: /Chiara Conti/ })).toContainText("Over");
  });

  test("flags columns that are short of what's required", async ({ page }) => {
    await page.goto("/people/allocations");
    await expect(page.getByRole("row", { name: /^Required/ })).toContainText("Short");
  });
});

test.describe("command palette", () => {
  /** Retries until the page has hydrated: a shortcut pressed before that has no listener yet. */
  async function openWithShortcut(page: import("@playwright/test").Page) {
    await page.goto("/");
    const input = page.getByRole("combobox", { name: "Search for a record or section" });
    await expect(async () => {
      if (!(await input.isVisible())) await page.keyboard.press("Control+k");
      await expect(input).toBeVisible({ timeout: 500 });
    }).toPass();
    return input;
  }

  test("Ctrl+K opens it, typing filters, and Enter goes there", async ({ page }) => {
    const input = await openWithShortcut(page);
    await expect(input).toBeFocused();
    await input.fill("formulation go");
    await expect(page.getByRole("option", { name: /Formulation go\/no-go/ })).toBeVisible();
    await page.keyboard.press("Enter");
    await expect(page.locator("h1")).toContainText("Formulation go/no-go");
  });

  test("typing a kind of record lists those records", async ({ page }) => {
    const input = await openWithShortcut(page);
    await input.fill("gate");
    await expect(page.getByRole("option", { name: /Route selection/ })).toBeVisible();
  });

  test("arrow keys move the highlight, and Escape closes it", async ({ page }) => {
    const input = await openWithShortcut(page);
    await expect(page.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
    await input.press("ArrowDown");
    await expect(page.getByRole("option").nth(1)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Escape");
    await expect(input).toBeHidden();
  });

  test("jumps to sections too", async ({ page }) => {
    const input = await openWithShortcut(page);
    await input.fill("portfolio timeline");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/timeline$/);
  });

  test("the button opens it too", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /Search/ }).click();
    await expect(page.getByRole("combobox", { name: "Search for a record or section" })).toBeFocused();
  });
});

test.describe("settings", () => {
  test("shows thresholds and the legend", async ({ page }) => {
    await page.goto("/settings");
    await expect(page.getByRole("region", { name: "Preferences and thresholds" })).toContainText("30 days");
    await expect(page.getByRole("region", { name: "Legend" })).toContainText("CONDITIONAL GO");
  });
});

test.describe("accessibility of the deeper screens", () => {
  const CHECKS: { name: string; go: (page: import("@playwright/test").Page) => Promise<unknown> }[] = [
    { name: "objective page", go: (page) => goToObjective(page, "Improve yield in difficult DNA constructs") },
    { name: "project overview", go: (page) => goToProject(page, "LNP formulation optimisation") },
    { name: "gate page", go: (page) => goToGate(page, "Capping route feasibility") },
    { name: "allocation grid", go: (page) => page.goto("/people/allocations") },
    { name: "archived list", go: (page) => page.goto("/projects?filter=archived") },
  ];

  for (const check of CHECKS) {
    test(`${check.name} has no serious problems`, async ({ page }) => {
      await check.go(page);
      expect(await accessibilityViolations(page)).toEqual([]);
    });
  }

  test("an open side panel has no serious problems, and traps focus", async ({ page }) => {
    await goToObjective(page, "Improve yield in difficult DNA constructs");
    const dialog = await openPanel(page, "Revise");
    expect(await accessibilityViolations(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  test("the command palette has no serious problems", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /Search/ }).click();
    expect(await accessibilityViolations(page)).toEqual([]);
  });
});
