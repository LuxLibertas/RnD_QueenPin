// Whole workflows through the real forms. Each changes data, so these run on their own servers.
import type { Page } from "@playwright/test";
import { baseUrl, expect, openPanel, test } from "./helpers";

test.describe.configure({ mode: "serial" });

function uniqueName(label: string): string {
  return `${label} ${Date.now()}`;
}

function daysFromNow(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

async function savePanel(page: Page, submitLabel: string) {
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: submitLabel, exact: true }).click();
  await expect(dialog).toBeHidden();
}

test.describe("a new install", () => {
  test.use({ baseURL: baseUrl("fresh") });

  test("guides through the first person, objective and allocation", async ({ page }) => {
    await page.goto("/");
    const guide = page.getByRole("region", { name: "Getting started" });
    await expect(guide).toContainText("Add your first person");
    await expect(guide).toContainText("npm run seed");

    await guide.getByRole("link", { name: "Add your first person" }).click();
    let dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Name").fill("Priya Shah");
    await dialog.getByLabel("Role").fill("Scientist");
    await dialog.getByLabel(/Available capacity/).fill("80");
    await dialog.getByLabel("Skills").fill("Cloning, LC-MS");
    await dialog.getByRole("button", { name: "Add person", exact: true }).click();
    await expect(page.locator("h1")).toHaveText("Priya Shah");
    await expect(page.getByRole("region", { name: "Skills" })).toContainText("Cloning, LC-MS");

    await page.goto("/");
    await expect(guide).toContainText("Done");
    await guide.getByRole("link", { name: "Create your first objective" }).click();
    dialog = page.getByRole("dialog");
    await dialog.getByLabel("Name").fill("First objective");
    await dialog.getByLabel("Owner").selectOption({ label: "Priya Shah" });
    await dialog.getByLabel("Criterion 1 metric").fill("Yield");
    await dialog.getByLabel("Criterion 1 unit").fill("%");
    await dialog.getByLabel("Criterion 1 baseline").fill("10");
    await dialog.getByLabel("Criterion 1 target").fill("50");
    await dialog.getByRole("button", { name: "Create objective", exact: true }).click();
    await expect(page.locator("h1")).toContainText("First objective");
    await expect(page.getByRole("region", { name: "Progress against success criteria" })).toContainText("Yield");

    await page.goto("/");
    await guide.getByRole("link", { name: "Make your first allocation" }).click();
    const cell = page.getByLabel("Priya Shah on First objective");
    await cell.fill("50");
    await cell.press("Enter");
    await expect(page.getByRole("row", { name: /Priya Shah/ })).toContainText("63%");

    await page.goto("/");
    await expect(guide).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Portfolio" }).getByRole("listitem").filter({ hasText: "First objective" })).toContainText("Priya Shah");
  });
});

test.describe("an objective's life", () => {
  test.use({ baseURL: baseUrl("mutable") });

  const name = uniqueName("Objective");

  test("is created with its success criteria, and opens on its own page", async ({ page }) => {
    await page.goto("/objectives");
    const dialog = await openPanel(page, "New objective");
    await dialog.getByLabel("Name").fill(name);
    await dialog.getByLabel("Criterion 1 metric").fill("Purity");
    await dialog.getByLabel("Target date").fill(daysFromNow(200));
    await dialog.getByLabel("Criterion 1 target").fill("95");
    await dialog.getByLabel("Criterion 1 unit").fill("%");
    await dialog.getByLabel("Criterion 1 baseline").fill("80");
    await dialog.getByRole("button", { name: "Create objective", exact: true }).click();
    await expect(page.locator("h1")).toContainText(name);
    await expect(page.getByRole("region", { name: "Progress against success criteria" })).toContainText("Purity");
  });

  test("revising adds a version, and the old target stays viewable", async ({ page }) => {
    await page.goto("/objectives");
    await page.getByRole("link", { name, exact: true }).click();
    const dialog = await openPanel(page, "Revise");
    await dialog.getByLabel("Criterion 1 target").fill("99");
    await dialog.getByLabel("Why it changed").fill("New assay is more sensitive");
    await savePanel(page, "Save new version");

    await expect(page.getByRole("region", { name: "Substance (version 2)" })).toBeVisible();
    await expect(page.locator("main")).toContainText("Target moved");
    const history = page.getByRole("region", { name: "Version history" });
    await expect(history).toContainText("New assay is more sensitive");
    await history.getByText("What it said").last().click();
    await expect(history).toContainText("target 95%");
  });

  test("records a value and a confidence rating, and shows both", async ({ page }) => {
    await page.goto("/objectives");
    await page.getByRole("link", { name, exact: true }).click();
    let dialog = await openPanel(page, "Record a value");
    await dialog.getByLabel("Value").fill("88");
    await savePanel(page, "Record");
    await expect(page.getByRole("region", { name: "Progress against success criteria" })).toContainText("88%");

    dialog = await openPanel(page, "Set confidence");
    await dialog.getByLabel("Confidence").selectOption({ label: "High confidence" });
    await dialog.getByLabel("One-line justification").fill("Assay agrees with the reference lab");
    await savePanel(page, "Record");
    await expect(page.getByRole("region", { name: "Confidence over time" })).toContainText("Assay agrees with the reference lab");
  });

  test("adds a hypothesis, then refutes it with a reason", async ({ page }) => {
    await page.goto("/objectives");
    await page.getByRole("link", { name, exact: true }).click();
    let dialog = await openPanel(page, "Add a hypothesis");
    await dialog.getByLabel("Statement").fill("Column chemistry is the limit");
    await savePanel(page, "Add");
    const hypotheses = page.getByRole("region", { name: "Hypotheses and approaches" });
    await expect(hypotheses).toContainText("Open");

    dialog = await openPanel(page, "Change status");
    await dialog.getByLabel("Status").selectOption({ label: "Refuted" });
    await dialog.getByLabel("Why").fill("No difference across three chemistries");
    await savePanel(page, "Save");
    await expect(hypotheses).toContainText("Refuted");
    await expect(hypotheses).toContainText("No difference across three chemistries");
  });

  test("archiving hides it, keeps it reachable, and it can come back", async ({ page }) => {
    await page.goto("/objectives");
    await page.getByRole("link", { name, exact: true }).click();
    await expect(page.locator("h1")).toContainText(name);
    const url = page.url();
    const dialog = await openPanel(page, "Archive");
    await dialog.getByLabel("Why").fill("Absorbed into another objective");
    await savePanel(page, "Archive");
    await expect(page.locator("main")).toContainText("Archived on");

    await page.goto("/objectives");
    await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);
    await page.goto("/objectives?filter=archived");
    await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
    await page.goto("/");
    await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);

    await page.goto(url);
    await expect(page.getByRole("region", { name: "Version history" })).toContainText("Version 2");
    await page.getByRole("button", { name: "Bring back" }).click();
    await expect(page.getByText("Archived on")).toHaveCount(0);
    await page.goto("/objectives");
    await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
  });
});

test.describe("a milestone's dates", () => {
  test.use({ baseURL: baseUrl("mutable") });

  const name = uniqueName("Milestone");
  const baseline = daysFromNow(40);
  const forecast = daysFromNow(55);
  const newBaseline = daysFromNow(70);

  async function openMilestone(page: Page) {
    await page.goto("/milestones-gates?filter=all");
    await page.getByRole("link", { name, exact: true }).click();
    await expect(page.locator("h1")).toContainText(name);
  }

  test("is added from its project, committed with a baseline", async ({ page }) => {
    await page.goto("/projects");
    await page.getByRole("link", { name: "mRNA lead molecule", exact: true }).click();
    await page.getByRole("navigation", { name: "Project sections" }).getByRole("link", { name: "Milestones & Gates" }).click();
    const dialog = await openPanel(page, "Add a milestone");
    await dialog.getByLabel("Name").fill(name);
    await dialog.getByLabel("Baseline date").fill(baseline);
    await savePanel(page, "Add");
    await expect(page.getByRole("link", { name, exact: true })).toBeVisible();
  });

  test("moving the forecast leaves the baseline, and shows the variance", async ({ page }) => {
    await openMilestone(page);
    const dialog = await openPanel(page, "Move forecast");
    await dialog.getByLabel("New date").fill(forecast);
    await dialog.getByLabel("Why").fill("Reagent delivery slipped");
    await savePanel(page, "Move");
    const dates = page.getByRole("region", { name: "Dates" });
    await expect(dates).toContainText("15 days later");
    await expect(page.locator("main")).toContainText("15 days late");
    await expect(page.getByRole("region", { name: "Change history" })).toContainText("Reagent delivery slipped");
  });

  test("re-baselining needs a reason, and the old date stays in the history", async ({ page }) => {
    await openMilestone(page);
    const dialog = await openPanel(page, "Re-baseline");
    await dialog.getByLabel("New baseline").fill(newBaseline);
    await dialog.getByLabel("Why").fill("Scope grew after the review");
    await savePanel(page, "Re-baseline");
    const history = page.getByRole("region", { name: "Re-baselines" });
    await expect(history).toContainText("Scope grew after the review");
    await expect(page.getByRole("region", { name: "Dates" })).toContainText("15 days earlier");
  });

  test("the baseline can't be changed by an edit", async ({ page }) => {
    await openMilestone(page);
    const dialog = await openPanel(page, "Edit");
    await expect(dialog.getByLabel(/Baseline/)).toHaveCount(0);
    await dialog.getByRole("button", { name: "Cancel" }).click();
  });

  test("completing it records the actual date, kept apart from the others", async ({ page }) => {
    await openMilestone(page);
    const dialog = await openPanel(page, "Complete");
    await savePanel(page, "Complete");
    await expect(dialog).toBeHidden();
    await expect(page.locator("main")).toContainText("Completed");
    await expect(page.getByRole("button", { name: "Move forecast" })).toHaveCount(0);
  });
});

test.describe("a gate's decisions", () => {
  test.use({ baseURL: baseUrl("mutable") });

  const name = uniqueName("Gate");

  async function openGate(page: Page) {
    await page.goto("/milestones-gates?filter=all");
    await page.getByRole("link", { name, exact: true }).click();
    await expect(page.locator("h1")).toContainText(name);
  }

  test("is added with criteria, which start unlocked", async ({ page }) => {
    await page.goto("/projects");
    await page.getByRole("link", { name: "Enzymatic capping route", exact: true }).click();
    await page.getByRole("navigation", { name: "Project sections" }).getByRole("link", { name: "Milestones & Gates" }).click();
    const dialog = await openPanel(page, "Add a gate");
    await dialog.getByLabel("Name").fill(name);
    await dialog.getByLabel("Decision date").fill(daysFromNow(10));
    await dialog.getByLabel("Acceptance criteria").fill("Capping above 98%\nCost at or below target");
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.locator("h1")).toContainText(name);
    await expect(page.getByRole("region", { name: "Acceptance criteria" })).toContainText("Capping above 98%");
    await expect(page.locator("main")).toContainText("Criteria not locked");
  });

  test("appears in Decisions needed on the dashboard", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Decisions needed" })).toContainText(name);
  });

  test("adding the first evidence locks the criteria", async ({ page }) => {
    await openGate(page);
    const dialog = await openPanel(page, "Add evidence");
    await expect(dialog).toContainText("locks this gate's acceptance criteria");
    await dialog.getByLabel("Title").fill("Pilot data");
    await savePanel(page, "Add evidence");
    await expect(page.locator("main")).toContainText("Criteria locked");
    await expect(page.getByRole("region", { name: "Evidence" })).toContainText("Pilot data");
  });

  test("changing criteria after the lock needs a reason, and is marked post-hoc", async ({ page }) => {
    await openGate(page);
    const dialog = await openPanel(page, "Change criteria (post-hoc)");
    await expect(dialog).toContainText("permanently marked as post-hoc");
    await dialog.getByLabel("Acceptance criterion").fill("Stable for six weeks");
    await dialog.getByLabel("Why change it after the lock").fill("Stability issue found in the pilot");
    await savePanel(page, "Save");
    const criteria = page.getByRole("region", { name: "Acceptance criteria" });
    await expect(criteria).toContainText("Post-hoc");
    await expect(criteria).toContainText("Stability issue found in the pilot");
  });

  test("a CONDITIONAL GO with no conditions is refused, and keeps what was typed", async ({ page }) => {
    await openGate(page);
    const dialog = await openPanel(page, "Record decision");
    await dialog.getByLabel("Outcome").selectOption({ label: "CONDITIONAL GO" });
    await dialog.getByLabel("Rationale").fill("Worth keeping this rationale");
    await dialog.getByRole("button", { name: "Record decision", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText("needs at least one condition");
    await expect(dialog.getByLabel("Rationale")).toHaveValue("Worth keeping this rationale");
    await dialog.getByRole("button", { name: "Cancel" }).click();
  });

  test("a condition entered here reaches Decisions needed, and says it has no due date", async ({ page }) => {
    // Its own gate, because the tests around this one need theirs undecided.
    await page.goto("/projects");
    await page.getByRole("link", { name: "Enzymatic capping route", exact: true }).click();
    await page.getByRole("navigation", { name: "Project sections" }).getByRole("link", { name: "Milestones & Gates" }).click();
    const newGate = await openPanel(page, "Add a gate");
    await newGate.getByLabel("Name").fill(uniqueName("Conditional gate"));
    await newGate.getByLabel("Decision date").fill(daysFromNow(10));
    await newGate.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.locator("h1")).toContainText("Conditional gate");

    const dialog = await openPanel(page, "Record decision");
    await dialog.getByLabel("Outcome").selectOption({ label: "CONDITIONAL GO" });
    await dialog.getByLabel("Rationale").fill("Good enough to go on, with one repeat");
    await dialog.getByLabel("Conditions").fill("Repeat the assay on a second batch");
    await savePanel(page, "Record decision");
    await page.goto("/");
    const row = page.getByRole("region", { name: "Decisions needed" }).getByRole("listitem").filter({ hasText: "Repeat the assay on a second batch" });
    await expect(row).toContainText("with no due date");
    await expect(row).toContainText("No due date");
  });

  test("a DEFER keeps it awaiting a decision, on its review date", async ({ page }) => {
    await openGate(page);
    const dialog = await openPanel(page, "Record decision");
    await dialog.getByLabel("Outcome").selectOption({ label: "DEFER" });
    await dialog.getByLabel("Rationale").fill("Need one more batch");
    await dialog.getByLabel("Next review").fill(daysFromNow(21));
    await savePanel(page, "Record decision");
    await expect(page.locator("main")).toContainText("Awaiting decision");
    await expect(page.getByRole("region", { name: "Overview" })).toContainText("Review after DEFER");
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Decisions needed" }).getByRole("listitem").filter({ hasText: name })).toContainText("Deferred, and the review is due in 21 days");
  });

  test("a correction keeps the original visible, and marks it", async ({ page }) => {
    await openGate(page);
    const decisions = page.getByRole("region", { name: "Decisions" });
    await decisions.getByRole("button", { name: "Correct" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Rationale").fill("Need two more batches");
    await dialog.getByLabel("Why the correction").fill("Misquoted the plan");
    await savePanel(page, "Save correction");
    await expect(decisions).toContainText("Need one more batch");
    await expect(decisions).toContainText("Corrected later");
    await expect(decisions).toContainText("Need two more batches");
  });

  test("a NO-GO prompts the follow-ups, without forcing them", async ({ page }) => {
    await openGate(page);
    const dialog = await openPanel(page, "Record decision");
    await dialog.getByLabel("Outcome").selectOption({ label: "NO-GO" });
    await dialog.getByLabel("Rationale").fill("Cost can't reach the target");
    await savePanel(page, "Record decision");
    const followUp = page.getByRole("region", { name: "After this NO-GO" });
    await expect(followUp).toContainText("consider archiving");
    await expect(followUp).toContainText("None of them is required");
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Decisions needed" })).not.toContainText(name);
  });

  test("releasing allocations takes people off from today, and keeps the record", async ({ page }) => {
    await openGate(page);
    const followUp = page.getByRole("region", { name: "After this NO-GO" });
    await followUp.getByRole("button", { name: "Release allocations" }).click();
    await expect(followUp).not.toContainText("Release allocations");
    await page.goto("/people/allocations");
    await expect(page.getByLabel("Farid Nasser on Enzymatic capping route")).toHaveValue("");
    await page.goto("/people");
    await page.getByRole("link", { name: "Farid Nasser", exact: true }).click();
    const working = page.getByRole("region", { name: "Working on" });
    await working.getByText(/Earlier and later allocations/).click();
    await expect(working).toContainText("Enzymatic capping route");
  });

  test("archiving the project hides it, but the gate and its decisions stay reachable", async ({ page }) => {
    await openGate(page);
    const url = page.url();
    const followUp = page.getByRole("region", { name: "After this NO-GO" });
    await followUp.getByRole("button", { name: "Archive" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Why").fill("Route abandoned");
    await savePanel(page, "Archive");

    await page.goto("/projects");
    await expect(page.getByRole("link", { name: "Enzymatic capping route", exact: true })).toHaveCount(0);
    await page.goto("/milestones-gates?filter=all");
    await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);

    await page.goto(url);
    await expect(page.locator("h1")).toContainText(name);
    await expect(page.getByRole("region", { name: "Decisions" })).toContainText("Cost can't reach the target");
    await expect(page.getByRole("region", { name: "Evidence" })).toContainText("Pilot data");

    await page.goto("/projects?filter=archived");
    await page.getByRole("link", { name: "Enzymatic capping route", exact: true }).click();
    await page.getByRole("button", { name: "Bring back" }).click();
    await expect(page.getByText("Archived on")).toHaveCount(0);
  });
});

test.describe("allocations and people", () => {
  test.use({ baseURL: baseUrl("mutable") });

  test("a grid edit applies from today, and the old value stays on record", async ({ page }) => {
    await page.goto("/people/allocations");
    const cell = page.getByLabel("Elena Petrova on Predict mRNA stability from sequence");
    await expect(cell).toHaveValue("50");
    await cell.fill("30");
    await cell.press("Enter");
    await expect(page.getByLabel("Elena Petrova on Predict mRNA stability from sequence")).toHaveValue("30");

    await page.goto("/people");
    await page.getByRole("link", { name: "Elena Petrova", exact: true }).click();
    const working = page.getByRole("region", { name: "Working on" });
    await expect(working).toContainText("30% FTE");
    await working.getByText(/Earlier and later allocations/).click();
    await expect(working).toContainText("50% FTE");
  });

  test("setting a requirement in the grid updates the shortfall", async ({ page }) => {
    await page.goto("/people/allocations");
    const cell = page.getByLabel("Required on mRNA lead molecule");
    await cell.fill("400");
    await cell.press("Enter");
    await expect(page.getByLabel("Required on mRNA lead molecule")).toHaveValue("400");
    await expect(page.getByRole("row", { name: /^Required/ })).toContainText("Short");
  });

  test("adding leave reduces what's available, and it can be removed", async ({ page }) => {
    await page.goto("/people");
    await page.getByRole("link", { name: "Ben Hartley", exact: true }).click();
    const load = page.getByRole("region", { name: /^Load/ });
    await expect(load).toContainText("100% FTE");
    const dialog = await openPanel(page, "Add unavailability");
    await dialog.getByLabel("From").fill(daysFromNow(0));
    await dialog.getByLabel("To").fill(daysFromNow(60));
    await dialog.getByLabel("Note").fill("Sabbatical");
    await savePanel(page, "Save");
    await expect(load).toContainText("No capacity");

    const unavailability = page.getByRole("region", { name: "Unavailability" });
    await unavailability.getByRole("listitem").filter({ hasText: "Sabbatical" }).getByRole("button", { name: "Remove" }).click();
    await expect(unavailability).not.toContainText("Sabbatical");
  });

  test("editing someone's capacity works in the display unit", async ({ page }) => {
    await page.goto("/people");
    await page.getByRole("link", { name: "Farid Nasser", exact: true }).click();
    const dialog = await openPanel(page, "Edit");
    await expect(dialog.getByLabel(/Available capacity/)).toHaveValue("100");
    await dialog.getByLabel(/Available capacity/).fill("60");
    await savePanel(page, "Save");
    await expect(page.getByRole("region", { name: /^Load/ })).toContainText("60% FTE");
  });
});

test.describe("settings", () => {
  test.use({ baseURL: baseUrl("mutable") });

  test("the display unit changes how capacity reads, everywhere, without changing what's stored", async ({ page }) => {
    await page.goto("/settings");
    const dialog = await openPanel(page, "Edit");
    await dialog.getByLabel("Show capacity as").selectOption({ label: "Hours per week" });
    await dialog.getByLabel("Standard hours per week").fill("40");
    await savePanel(page, "Save");
    await expect(page.getByRole("region", { name: "Preferences and thresholds" })).toContainText("Hours per week");

    await page.goto("/people/allocations");
    await expect(page.getByLabel("Chiara Conti on mRNA lead molecule")).toHaveValue("20");
    await page.goto("/people");
    await expect(page.getByRole("row", { name: /Chiara Conti/ })).toContainText("40 h/week");

    await page.goto("/settings");
    const back = await openPanel(page, "Edit");
    await back.getByLabel("Show capacity as").selectOption({ label: "FTE %" });
    await savePanel(page, "Save");
    await page.goto("/people/allocations");
    await expect(page.getByLabel("Chiara Conti on mRNA lead molecule")).toHaveValue("50");
  });

  test("thresholds drive the screens: a shorter look-ahead shrinks Decisions needed", async ({ page }) => {
    await page.goto("/settings");
    const dialog = await openPanel(page, "Edit");
    await dialog.getByLabel("Gate look-ahead (days)").fill("13");
    await savePanel(page, "Save");

    await page.goto("/");
    const panel = page.getByRole("region", { name: "Decisions needed" });
    await expect(panel).toContainText("Kit release review");
    await expect(panel).not.toContainText("Lead candidate selection");

    await page.goto("/settings");
    const back = await openPanel(page, "Edit");
    await back.getByLabel("Gate look-ahead (days)").fill("30");
    await savePanel(page, "Save");
  });
});

test.describe("export after all of the above", () => {
  test.use({ baseURL: baseUrl("mutable") });

  test("the export still parses, and holds what was entered", async ({ request }) => {
    const response = await request.get("/api/data/export");
    expect(response.ok()).toBe(true);
    const file = (await response.json()) as { schemaVersion: string; tables: Record<string, { name?: string }[]> };
    expect(file.schemaVersion).toMatch(/^\d{4}_/);
    expect(file.tables.gate?.some((row) => row.name?.startsWith("Gate "))).toBe(true);
    expect(file.tables.work_item?.some((row) => row.name?.startsWith("Objective "))).toBe(true);
  });
});
