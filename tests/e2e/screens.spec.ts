import { accessibilityViolations, baseUrl, expect, SCREENS, test, VIEWS } from "./helpers";

for (const [database, server] of [["seed data", "seeded"], ["an empty database", "empty"]] as const) {
  test.describe(`every screen with ${database}`, () => {
    test.use({ baseURL: baseUrl(server) });

    for (const screen of [...SCREENS, ...VIEWS]) {
      test(`${screen.path} loads, is marked current and has no serious accessibility problems`, async ({ page }) => {
        const response = await page.goto(screen.path);
        expect(response?.status()).toBe(200);
        await expect(page.locator("h1")).toHaveText(screen.title);
        await expect(page.locator('nav[aria-label="Main"] a[aria-current="page"]')).toContainText(screen.title);
        expect(await accessibilityViolations(page)).toEqual([]);
      });
    }
  });
}

test.describe("an empty database", () => {
  test.use({ baseURL: baseUrl("empty") });

  for (const screen of [...SCREENS, ...VIEWS].filter((item) => item.path !== "/settings" && item.path !== "/about" && !item.path.startsWith("/risks-decisions"))) {
    test(`${screen.path} teaches rather than showing a blank`, async ({ page }) => {
      await page.goto(screen.path);
      await expect(page.getByText("npm run seed")).toBeVisible();
    });
  }
});

test.describe("the allocation grid with an empty database", () => {
  test.use({ baseURL: baseUrl("empty") });

  test("says what it needs first, and has no serious accessibility problems", async ({ page }) => {
    await page.goto("/people/allocations");
    await expect(page.getByRole("link", { name: "Add your first person" })).toBeVisible();
    expect(await accessibilityViolations(page)).toEqual([]);
  });
});

test.describe("records that don't exist", () => {
  test.use({ baseURL: baseUrl("seeded") });

  for (const path of ["/objectives/missing", "/projects/missing", "/milestones/missing", "/gates/missing", "/people/missing"]) {
    // A plain request, because a browser logs any 404 as a console error, and here that's the expected result.
    test(`${path} says so`, async ({ request }) => {
      const response = await request.get(path);
      expect(response.status()).toBe(404);
      expect(await response.text()).toContain("Page not found");
    });
  }
});

test.describe("keyboard", () => {
  test.use({ baseURL: baseUrl("seeded") });

  test("the first Tab reaches the skip link, then search, then each section in order", async ({ page }) => {
    await page.goto("/");
    await page.keyboard.press("Tab");
    await expect(page.locator(":focus")).toHaveText("Skip to content");
    await page.keyboard.press("Tab");
    await expect(page.locator(":focus")).toContainText("Search");
    for (const screen of SCREENS) {
      await page.keyboard.press("Tab");
      await expect(page.locator(":focus")).toContainText(screen.title);
    }
  });

  test("timeline markers can be reached by Tab, and name themselves", async ({ page }) => {
    await page.goto("/timeline");
    const firstMarker = page.locator('svg a[aria-label^="Gate:"]').first();
    await firstMarker.focus();
    await expect(firstMarker).toBeFocused();
    await expect(firstMarker).toHaveAttribute("aria-label", /Gate: .+, \d+ \w+ \d{4}/);
  });
});

test.describe("localhost only", () => {
  test.use({ baseURL: baseUrl("seeded") });

  test("the CSP is sent, and no framework is advertised", async ({ request }) => {
    const response = await request.get("/");
    const csp = response.headers()["content-security-policy"] ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("connect-src 'self'");
    expect(response.headers()["x-powered-by"]).toBeUndefined();
  });

  test("a foreign Host header is refused, which stops DNS rebinding", async ({ request }) => {
    const response = await request.get("/", { headers: { host: "evil.example" } });
    expect(response.status()).toBe(403);
  });

  test("the self-hosted fonts load", async ({ page }) => {
    const fonts: string[] = [];
    page.on("response", (response) => {
      if (response.url().endsWith(".woff2") && response.ok()) fonts.push(response.url());
    });
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    expect(fonts.length).toBeGreaterThan(0);
  });
});
