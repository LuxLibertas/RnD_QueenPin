import AxeBuilder from "@axe-core/playwright";
import { errors, expect, test as base, type Page } from "@playwright/test";
import { PORTS } from "./ports";

export function baseUrl(server: keyof typeof PORTS): string {
  return `http://127.0.0.1:${PORTS[server]}`;
}

/** Fails any test that logs a browser error or requests anything off this machine. */
export const test = base.extend<{ watchdog: void }>({
  watchdog: [
    async ({ page }, use) => {
      const problems: string[] = [];
      const foreign: string[] = [];
      page.on("console", (message) => {
        // The location names the resource, which "Failed to load resource" alone doesn't.
        if (message.type() === "error" || message.type() === "warning") problems.push(`${message.text()} (${message.location().url || "no URL"})`);
      });
      page.on("pageerror", (error) => problems.push(error.message));
      page.on("request", (request) => {
        if (!/^(http:\/\/127\.0\.0\.1:|data:|blob:)/.test(request.url())) foreign.push(request.url());
      });
      await use();
      expect(problems, "browser console errors").toEqual([]);
      expect(foreign, "requests off this machine").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** Serious and critical accessibility violations on the current page. */
export async function accessibilityViolations(page: Page): Promise<string[]> {
  // After a Server Action, Next re-renders the page and swaps its <title> for a moment. Under load axe can run
  // in that gap and report document-title. Give the title a moment to return; if it never does, axe reports it.
  try {
    await page.waitForFunction(() => document.title !== "", undefined, { timeout: 2000 });
  } catch (error) {
    if (!(error instanceof errors.TimeoutError)) throw error;
  }
  const results = await new AxeBuilder({ page }).analyze();
  return results.violations
    .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
    .map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`);
}

/** Opens a side panel by its button, and returns the panel. */
export async function openPanel(page: Page, buttonName: string | RegExp) {
  await page.getByRole("button", { name: buttonName, exact: typeof buttonName === "string" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

export const SCREENS = [
  { path: "/", title: "Executive Dashboard" },
  { path: "/objectives", title: "Objectives" },
  { path: "/projects", title: "Projects" },
  { path: "/milestones-gates", title: "Milestones & Gates" },
  { path: "/people", title: "People & Resources" },
  { path: "/timeline", title: "Portfolio Timeline" },
  { path: "/risks-decisions", title: "Risks & Decisions" },
  { path: "/settings", title: "Settings" },
  { path: "/about", title: "About" },
] as const;

/** Tabs within a section: each is a view of its own, but not another stop in the sidebar. */
export const VIEWS = [
  { path: "/objectives?view=approaches", title: "Objectives" },
  { path: "/timeline?view=matrix", title: "Portfolio Timeline" },
  { path: "/people?view=work", title: "People & Resources" },
  { path: "/people?view=consumption", title: "People & Resources" },
  { path: "/risks-decisions?tab=decisions", title: "Risks & Decisions" },
  { path: "/risks-decisions?tab=gates", title: "Risks & Decisions" },
  { path: "/risks-decisions?tab=evidence", title: "Risks & Decisions" },
  { path: "/risks-decisions?tab=activity", title: "Risks & Decisions" },
] as const;
