// Ported from the Phase 0 checks: export, import, backup and restore through the real Settings page.
// Runs against its own server and keeps its own order, because each step changes the data.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Page } from "@playwright/test";
import { baseUrl, expect, openPanel, test } from "./helpers";

test.use({ baseURL: baseUrl("mutable") });
test.describe.configure({ mode: "serial" });

const WORK = fs.mkdtempSync(path.join(os.tmpdir(), "rnd-e2e-files-"));
let seedTables = "";
let backupTaken = "";

async function downloadExport(page: Page): Promise<string> {
  await page.goto("/settings");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /Download a full export/ }).click()]);
  expect(download.suggestedFilename()).toMatch(/^rnd-export-\d{4}-\d{2}-\d{2}\.json$/);
  const target = path.join(WORK, `export-${Date.now()}.json`);
  await download.saveAs(target);
  return target;
}

async function exportedTables(page: Page): Promise<string> {
  return JSON.stringify(JSON.parse(fs.readFileSync(await downloadExport(page), "utf8")).tables);
}

function restorePanel(page: Page) {
  return page.locator("section", { has: page.getByRole("heading", { name: "Restore from a backup file" }) });
}

test("an automatic backup is taken when the app starts, and the card says when", async ({ page }) => {
  // The server checks in the background as it starts, so allow a moment for the first one.
  await expect(async () => {
    await page.goto("/settings");
    await expect(page.locator("tbody tr", { hasText: "Automatic" })).toHaveCount(1);
  }).toPass({ timeout: 10_000 });
  const card = page.getByRole("region", { name: "Backups" });
  await expect(card).toContainText(/Last backup.*\(today\)/s);
  await expect(card).toContainText("Every day while the app is running. The newest 14 automatic backups are kept.");
  await expect(card).not.toContainText("Overdue");
  await expect(card).toContainText("Same disk");
});

test("a backup appears in the list", async ({ page }) => {
  seedTables = await exportedTables(page);
  await page.goto("/settings");
  await page.getByRole("button", { name: "Back up now" }).click();
  await expect(page.getByText(/Done: Backed up to/)).toBeVisible();
  await expect(page.locator("tbody tr").first()).toContainText("manual");
  backupTaken = (await page.locator("tbody tr").first().locator("td").nth(1).innerText()).trim();
});

test("importing into a database with data is refused", async ({ page }) => {
  const file = await downloadExport(page);
  await page.goto("/settings");
  await page.setInputFiles("#import-file", file);
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Import needs an empty database" })).toBeVisible();
  expect(await exportedTables(page)).toBe(seedTables);
});

test("restoring a file that isn't a database is refused, with data untouched", async ({ page }) => {
  const bogus = path.join(WORK, "bogus.sqlite");
  fs.writeFileSync(bogus, "this is not a database ".repeat(100));
  await page.goto("/settings");
  const panel = restorePanel(page);
  await expect(panel.getByRole("button", { name: "Restore" })).toBeDisabled();
  await page.setInputFiles("#restore-file", bogus);
  await panel.getByRole("button", { name: "Restore" }).click();
  await panel.getByRole("dialog").getByRole("button", { name: "Replace data" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /Not a valid database file|Could not open/ })).toBeVisible();
  expect(await exportedTables(page)).toBe(seedTables);
});

test("cancelling a restore changes nothing, and Escape closes the dialog", async ({ page }) => {
  await page.goto("/settings");
  const row = page.locator("tbody tr").first();
  await row.getByRole("button", { name: "Restore" }).click();
  const dialog = row.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  await row.getByRole("button", { name: "Restore" }).click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  expect(await exportedTables(page)).toBe(seedTables);
});

test("restoring a backup takes a safety copy first, and that copy brings everything back", async ({ page }) => {
  await page.goto("/settings");
  const row = page.locator("tbody tr", { hasText: backupTaken });
  await row.getByRole("button", { name: "Restore" }).click();
  await row.getByRole("dialog").getByRole("button", { name: "Replace data" }).click();
  await expect(page.getByText(/Done: Restored\. Your previous data was saved to/)).toBeVisible();

  await page.goto("/settings");
  const safety = page.locator("tbody tr", { hasText: "pre-restore" }).first();
  await safety.getByRole("button", { name: "Restore" }).click();
  await safety.getByRole("dialog").getByRole("button", { name: "Replace data" }).click();
  await expect(page.getByText(/Done: Restored/)).toBeVisible();
  expect(await exportedTables(page)).toBe(seedTables);
});

test("Back up now explains a backup folder it can't write to, instead of failing", async ({ page }) => {
  const notAFolder = path.join(WORK, "not-a-folder.txt");
  fs.writeFileSync(notAFolder, "a file where the folder should be");
  const setBackupFolder = async (value: string) => {
    await page.goto("/settings");
    const dialog = await openPanel(page, "Edit");
    await dialog.getByLabel("Backup folder").fill(value);
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dialog).toBeHidden();
  };

  try {
    await setBackupFolder(notAFolder);
    // Settings still opens, because it's where the folder gets fixed.
    await expect(page.getByRole("region", { name: "Backups" })).toContainText("Backup folder problem");
    await page.getByRole("button", { name: "Back up now" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /The backup folder .* can't be used/ })).toBeVisible();
  } finally {
    // Later specs share this server, so put the default folder back even if a step above failed.
    await setBackupFolder("");
  }
  await page.getByRole("button", { name: "Back up now" }).click();
  await expect(page.getByText(/Done: Backed up to/)).toBeVisible();
});
