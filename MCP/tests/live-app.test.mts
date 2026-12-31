// The real QueenPin app and the packaged extension on one workspace at the same time, with changes by hand made in a
// real browser on the app's own forms. It needs a built app, so it runs only when QUEENPIN_APP names the folder of one:
// npm run test:app
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { connect } from "./connect.mts";
import { direct, onCleanup, workspace, type Answer } from "./helpers.mts";

const app = process.env.QUEENPIN_APP;
let nextPort = 3461;

/** The few parts of Playwright used here. It belongs to the app, so this folder can't rely on its types. */
interface Locator {
  click(): Promise<void>;
  fill(value: string): Promise<void>;
  selectOption(option: { label: string }): Promise<unknown>;
  inputValue(): Promise<string>;
  waitFor(options?: { state: "visible" | "hidden" }): Promise<void>;
  first(): Locator;
  getByLabel(text: string): Locator;
  getByRole(role: string, options?: { name?: string; exact?: boolean }): Locator;
}
interface Page extends Pick<Locator, "getByRole"> {
  goto(address: string): Promise<unknown>;
  getByText(text: string | RegExp): Locator;
  evaluate(script: string): Promise<unknown>;
  locator(selector: string, options?: { hasText?: string }): Locator;
}
interface Playwright {
  chromium: { launch(options: { channel: string; headless: boolean }): Promise<{ newPage(): Promise<Page>; close(): Promise<void> }> };
}

async function startApp(folder: string, databasePath: string): Promise<{ address: string; stop: () => Promise<void> }> {
  const port = nextPort++;
  const address = `http://127.0.0.1:${port}`;
  const windows = process.platform === "win32";
  const child = spawn(process.execPath, [path.join("scripts", "run-next.mjs"), "start", "-p", String(port)], { cwd: folder, env: { ...process.env, RND_DB_PATH: databasePath }, stdio: "ignore", detached: !windows });
  const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  const stop = async () => {
    // The server is the launcher's own child, so both have to stop.
    if (child.pid !== undefined && child.exitCode === null && child.signalCode === null) {
      if (windows) spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"]);
      else process.kill(-child.pid);
    }
    await exited;
  };
  onCleanup(stop);
  for (let attempt = 0; attempt < 100; attempt++) {
    if (child.exitCode !== null) throw new Error(`The app stopped with code ${child.exitCode}. Is port ${port} in use, and is the app built?`);
    try {
      await fetch(address);
      return { address, stop };
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
  }
  throw new Error("The app didn't start within 20 seconds");
}

async function setUp() {
  const { file, folder } = workspace();
  const { address, stop } = await startApp(app ?? "", file);
  const { chromium } = createRequire(path.join(app ?? "", "package.json"))("@playwright/test") as Playwright;
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  onCleanup(() => browser.close());
  const page = await browser.newPage();

  const { client } = await connect({ QUEENPIN_DATABASE: file, QUEENPIN_ALLOW_CHANGES: "true", QUEENPIN_ASK_BEFORE_PERMANENT: "false" });
  const call = async (name: string, input: Record<string, unknown> = {}): Promise<Answer> => {
    const result = await client.callTool({ name, arguments: input });
    const text = (result.content as { text: string }[])[0]?.text ?? "";
    if (result.isError === true) throw new Error(text);
    return JSON.parse(text);
  };
  const sqlite = direct(file);
  const { id, name } = sqlite.prepare<[], { id: string; name: string }>("SELECT id, name FROM work_item WHERE kind = 'objective' AND status = 'active' AND archived_at IS NULL ORDER BY id LIMIT 1").get() as { id: string; name: string };
  const lastRow = sqlite.prepare("SELECT max(rowid) FROM change_event").pluck().get();
  return {
    page,
    call,
    folder,
    /** Stops the app, runs something without it, and starts it again on the same workspace. */
    restart: async (meanwhile: () => Promise<unknown>) => {
      await stop();
      await meanwhile();
      return (await startApp(app ?? "", file)).address;
    },
    /** Windows won't replace a file that is open, so the test lets go of it before a restore. The extension already has. */
    letGo: () => sqlite.close(),
    id,
    name,
    address,
    screen: async (route: string) => {
      const response = await fetch(`${address}${route}`);
      expect(response.status).toBe(200);
      // React separates adjacent text with empty comments.
      return (await response.text()).replaceAll("<!-- -->", "");
    },
    row: () => sqlite.prepare("SELECT w.name, w.priority, w.status, w.strategic_importance AS importance, o.target_date AS targetDate, o.review_date AS reviewDate FROM work_item w JOIN objective o ON o.work_item_id = w.id WHERE w.id = ?").get(id) as Record<string, string | null>,
    /** Who made each change to it since the start. */
    madeBy: () => sqlite.prepare("SELECT origin FROM change_event WHERE rowid > ? AND entity_id = ? ORDER BY rowid").pluck().all(lastRow, id) as string[],
    openForm: async (label: string) => {
      await page.goto(`${address}/objectives/${id}`);
      await page.getByRole("button", { name: label, exact: true }).first().click();
      return page.getByRole("dialog");
    },
    save: async (form: Locator, button: string) => {
      await form.getByRole("button", { name: button, exact: true }).click();
      await form.waitFor({ state: "hidden" });
    },
  };
}

describe.skipIf(app === undefined)("with the app open", { timeout: 90_000 }, () => {
  it("changes by hand and by AI take turns on one objective, in both orders, and nothing is lost", async () => {
    const { page, call, id, name, address, row, madeBy, openForm, save, screen } = await setUp();
    const start = row();

    // By hand, then by AI.
    let form = await openForm("Edit details");
    await form.getByLabel("Priority").selectOption({ label: start.priority === "low" ? "High" : "Low" });
    await save(form, "Save");
    const seen = await call("get_work_item", { id });
    const byAi = await call("edit_work_item", { id, revision: seen.revision, reviewDate: "2031-05-06" });
    expect(row()).toEqual({ ...start, priority: start.priority === "low" ? "high" : "low", reviewDate: "2031-05-06" });
    expect(await screen(`/objectives/${id}`)).toContain("6 May 2031");

    // By hand again, on a page opened after the AI's change.
    form = await openForm("Edit details");
    expect(await form.getByLabel("Review date").inputValue()).toBe("2031-05-06");
    await form.getByLabel("Name").fill(`${name}, renamed`);
    await save(form, "Save");
    expect(row()).toMatchObject({ name: `${name}, renamed`, reviewDate: "2031-05-06" });

    // The AI's own last answer is now out of date.
    await expect(call("edit_work_item", { id, revision: byAi.revision, status: "on_hold" })).rejects.toThrow(/has changed since you read it/);
    expect(row()).toMatchObject({ name: `${name}, renamed`, status: "active" });
    const { revision } = await call("get_work_item", { id });

    // An AI archives it, and a person brings it back.
    await call("archive_item", { id, revision, action: "archive", reason: "Merged elsewhere" });
    await page.goto(`${address}/objectives/${id}`);
    await page.getByRole("button", { name: "Bring back" }).click();
    await page.getByText("Archived on").waitFor({ state: "hidden" });

    // A new version from each side.
    form = await openForm("Revise");
    await form.getByLabel("Target outcome").fill("Set by hand");
    await save(form, "Save new version");
    const now = await call("get_work_item", { id });
    expect(now.targetOutcome).toBe("Set by hand");
    const { confirmation } = await call("preview_record", { action: "revise_objective", id, revision: now.revision, rationale: "Set by AI", reason: "To test" });
    await call("confirm_change", { confirmation });
    expect(await call("get_work_item", { id })).toMatchObject({ targetOutcome: "Set by hand", rationale: "Set by AI", version: now.version + 1 });

    expect(madeBy()).toEqual(["person", "ai", "person", "ai", "person", "person", "ai"]);
    // The app's own screens show who did what, and can show one side only.
    const [byPeople, byAnAi] = await Promise.all(["person", "ai"].map((by) => screen(`/risks-decisions?tab=activity&by=${by}`)));
    expect(byAnAi).toContain("Archived: Merged elsewhere");
    expect(byPeople).not.toContain("Archived: Merged elsewhere");
    expect(byPeople).toContain("Renamed from");
    expect(byAnAi).not.toContain("Renamed from");
    expect((await call("get_changes", { since: "2020-01-01", itemId: id, limit: 7 })).items.map((entry: Answer) => entry.by)).toEqual(["AI", "person", "person", "AI", "person", "AI", "person"]);
  });

  it("a form opened before an AI change can't be saved over it, and works once it's opened again", async () => {
    const { page, call, id, name, address, row, madeBy, openForm, save } = await setUp();
    const start = row();
    const form = await openForm("Edit details");
    const { revision } = await call("get_work_item", { id });
    const priority = start.priority === "low" ? "high" : "low";
    await call("edit_work_item", { id, revision, priority, reviewDate: "2031-05-06" });
    const byAi = { ...start, priority, reviewDate: "2031-05-06" };

    await form.getByLabel("Name").fill(`${name}, renamed`);
    await form.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByText("This has changed since you opened it. Nothing was saved.").waitFor();
    expect(row()).toEqual(byAi);
    expect(madeBy()).not.toContain("person");

    const again = await openForm("Edit details");
    expect(await again.getByLabel("Review date").inputValue()).toBe("2031-05-06");
    await again.getByLabel("Name").fill(`${name}, renamed`);
    await save(again, "Save");
    expect(row()).toEqual({ ...byAi, name: `${name}, renamed` });

    // A revision is refused in the same way, so the newest text on both sides is kept.
    const revising = await openForm("Revise");
    const before = await call("get_work_item", { id });
    const { confirmation } = await call("preview_record", { action: "revise_objective", id, revision: before.revision, rationale: "Set by AI" });
    await call("confirm_change", { confirmation });
    await revising.getByLabel("Target outcome").fill("Set by hand");
    await revising.getByRole("button", { name: "Save new version", exact: true }).click();
    await page.getByText("This has changed since you opened it. Nothing was saved.").waitFor();
    expect(await call("get_work_item", { id })).toMatchObject({ version: before.version + 1, rationale: "Set by AI", targetOutcome: before.targetOutcome });

    // An open page catches up when someone comes back to it.
    await page.goto(`${address}/objectives/${id}`);
    const now = await call("get_work_item", { id });
    await call("edit_work_item", { id, revision: now.revision, name: "Named by AI" });
    await page.evaluate("window.dispatchEvent(new Event('focus'))");
    await page.getByRole("heading", { name: "Named by AI" }).first().waitFor({ state: "visible" });
  });

  it("a restore while an AI keeps saving loses nothing: each change is either in the safety copy or in the restored data", async () => {
    const { page, call, address, letGo, folder } = await setUp();
    const people = async () => (await call("find_items", { types: ["person"], limit: 100 })).items.length as number;
    const start = await people();
    letGo();
    await page.goto(`${address}/settings`);
    await page.locator("tbody tr", { hasText: "-auto" }).first().getByRole("button", { name: "Restore" }).click();

    const saved: string[] = [];
    const refused: string[] = [];
    let isDone = false;
    const saving = (async () => {
      for (let turn = 1; !isDone; turn += 1) {
        const name = `Person ${turn}`;
        await call("save_person", { name, role: "Analyst" }).then(() => saved.push(name), (error: Error) => refused.push(error.message));
      }
    })();
    await new Promise((resolve) => setTimeout(resolve, 300));
    await page.getByRole("dialog").getByRole("button", { name: "Replace data" }).click();
    await page.getByText(/Done: Restored/).waitFor();
    const after = saved.length;
    while (saved.length < after + 2) await new Promise((resolve) => setTimeout(resolve, 20));
    isDone = true;
    await saving;

    expect(after).toBeGreaterThan(0);
    for (const message of refused) expect(message).toMatch(/restoring a backup|replaced a moment ago|saving something|can't be opened|no database/);
    const backups = path.join(folder, "backups");
    const safetyCopy = fs.readdirSync(backups).filter((file) => file.includes("pre-restore")).map((file) => direct(path.join(backups, file)));
    expect(safetyCopy).toHaveLength(1);
    const inCopy = safetyCopy[0]?.prepare("SELECT name FROM person").pluck().all() as string[];
    const live = (await call("find_items", { types: ["person"], limit: 100 })).items.map((item: Answer) => item.name) as string[];
    expect(saved.filter((name) => !inCopy.includes(name) && !live.includes(name))).toEqual([]);
    expect(live.length).toBeLessThan(start + saved.length);
  });

  it("the app can be stopped and started again while the AI stays connected", async () => {
    const { page, call, id, name, row, restart } = await setUp();
    let { revision } = await call("get_work_item", { id });
    const address = await restart(async () => {
      ({ revision } = await call("edit_work_item", { id, revision, name: `${name}, while closed` }));
    });
    await page.goto(`${address}/objectives/${id}`);
    await page.getByRole("heading", { name: `${name}, while closed` }).first().waitFor({ state: "visible" });
    await call("edit_work_item", { id, revision, name: `${name}, once open` });
    expect(row()).toMatchObject({ name: `${name}, once open` });
  });

  it("a backup restored in the running app takes the AI's change with it, and the extension carries on", async () => {
    const { page, call, id, name, address, letGo } = await setUp();
    const { revision } = await call("get_work_item", { id });
    const first = await call("edit_work_item", { id, revision, name: "Changed by AI" });
    // The app backed up when it started, so the extension doesn't add another.
    expect(first).not.toHaveProperty("backup");
    const { confirmation } = await call("preview_record", { action: "revise_objective", id, revision: first.revision, rationale: "New" });

    letGo();
    await page.goto(`${address}/settings`);
    await page.locator("tbody tr", { hasText: "-auto" }).first().getByRole("button", { name: "Restore" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Replace data" }).click();
    await page.getByText(/Done: Restored/).waitFor();

    await expect(call("confirm_change", { confirmation })).rejects.toThrow(/has changed since you read it/);
    const restored = await call("get_work_item", { id });
    expect(restored).toMatchObject({ name, revision });
    expect((await call("edit_work_item", { id, revision, name: "Changed again" })).changed).toEqual([{ field: "name", before: name, after: "Changed again" }]);
  });
});
