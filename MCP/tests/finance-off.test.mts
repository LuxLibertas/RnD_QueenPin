// With finance off, no answer may carry money from a finance record, in any form. The plants are in awkward.mts.
import { describe, expect, it } from "vitest";
import { readToolsFor } from "../src/tools/index.mts";
import { ToolInputError } from "../src/tools/shared.mts";
import { PLANTED_AMOUNTS, PLANTED_LINES, TYPED_AMOUNT } from "./awkward.mts";
import { everyAnswer } from "./every-call.mts";
import { call, direct, workspace } from "./helpers.mts";

/** An amount as the app writes it, and as the database holds it. */
const spellings = (amount: number) => [String(amount), amount.toLocaleString("en-GB")];

describe("finance off", () => {
  it("no planted amount, record name or worked-out figure is in any answer", async () => {
    const place = workspace("awkward");
    const withFinance = await everyAnswer(place, true);
    const without = await everyAnswer(place, false);

    // Everything the finance tool can say, less what people typed, is what has to stay hidden.
    const moneyIn = (text: string) => text.replaceAll(TYPED_AMOUNT, "").match(/[£$€][\d,]+/g) ?? [];
    const shown = new Set(withFinance.flatMap(({ text }) => moneyIn(text)));
    expect(shown.size).toBeGreaterThan(50);
    const all = withFinance.map(({ text }) => text).join("\n");
    for (const amount of Object.values(PLANTED_AMOUNTS)) expect(all, "the plant itself must be findable").toContain(amount.toLocaleString("en-GB"));
    for (const name of PLANTED_LINES) expect(all).toContain(name);

    for (const { label, text } of without) {
      const rest = text.replaceAll(TYPED_AMOUNT, "");
      expect(moneyIn(rest), label).toEqual([]);
      for (const spelling of Object.values(PLANTED_AMOUNTS).flatMap(spellings)) expect(rest, label).not.toContain(spelling);
      for (const name of PLANTED_LINES) expect(rest, label).not.toContain(name);
      expect(rest.replace(/"withheld":"[^"]*"/, ""), label).not.toMatch(/over budget|cost line|monthly cost|"currency|budget tolerance|planted/i);
    }
    // Text people typed is passed on, even when it mentions money.
    expect(without.some(({ text }) => text.includes(TYPED_AMOUNT))).toBe(true);
  });

  it("errors give nothing away about finance records either", async () => {
    const { location, file } = workspace("awkward");
    const sqlite = direct(file);
    const ids = ["cost_line", "budget_baseline", "person_cost_rate"].flatMap((table) => sqlite.prepare<[], string>(`SELECT id FROM ${table}`).pluck().all());
    expect(ids.length).toBeGreaterThan(10);
    for (const id of ids) {
      const hasOwnHistory = sqlite.prepare("SELECT 1 FROM change_event WHERE entity_id = ?").get(id) !== undefined;
      const asked = [...["get_work_item", "get_milestone_or_gate", "get_person", "get_scenario"].map((name) => [name, { id }] as const), ...(hasOwnHistory ? [] : [["get_changes", { itemId: id }] as const])];
      for (const [name, input] of asked) {
        const error = await call(location, name, input, false).then(() => null, (reason: unknown) => reason);
        expect(error).toBeInstanceOf(ToolInputError);
        expect((error as Error).message).toMatch(/^There is no /);
        expect((error as Error).message).not.toMatch(/cost|budget|£|Planted/i);
      }
      // A cost line has entries of its own, so the answer is empty and says that something is withheld.
      if (hasOwnHistory) expect(await call(location, "get_changes", { since: "2020-01-01", itemId: id }, false)).toMatchObject({ total: 0, madeByPeople: 0, withheld: expect.stringMatching(/left out/) });
    }
  });

  it("counts don't hint at hidden history, and frozen flag totals that mix in budgets are left out", async () => {
    const { location, file } = workspace("awkward");
    const sqlite = direct(file);
    const kept = sqlite.prepare("SELECT count(*) FROM change_event WHERE entity_type NOT IN ('cost_line', 'cost_rate', 'budget')").pluck().get() as number;
    const byAi = sqlite.prepare("SELECT count(*) FROM change_event WHERE entity_type NOT IN ('cost_line', 'cost_rate', 'budget') AND origin = 'ai'").pluck().get() as number;
    expect(byAi).toBeGreaterThan(0);
    expect(await call(location, "get_changes", { since: "2020-01-01" }, false)).toMatchObject({ total: kept, madeByPeople: kept - byAi, madeByAI: byAi });

    const first = sqlite.prepare<[], string>("SELECT min(set_on) FROM budget_baseline").pluck().get() ?? "";
    const { items } = await call<{ items: { takenOn: string; flagsToActOn?: number }[] }>(location, "get_trends", {}, false);
    expect(items.length).toBeGreaterThan(0);
    for (const row of items) expect("flagsToActOn" in row, row.takenOn).toBe(row.takenOn < first);
    // A workspace that never had a budget has nothing to hide, so its totals stay.
    sqlite.exec("PRAGMA foreign_keys = OFF;");
    for (const name of sqlite.prepare<[], string>("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name IN ('budget_baseline', 'budget_amount')").pluck().all()) sqlite.exec(`DROP TRIGGER "${name}"`);
    sqlite.exec("DELETE FROM budget_baseline");
    const never = await call<{ items: object[] }>(location, "get_trends", {}, false);
    for (const row of never.items) expect(row).toHaveProperty("flagsToActOn");
  });

  it("the finance tool isn't there, and every answer that leaves something out says so", async () => {
    const { location } = workspace("awkward");
    const names = readToolsFor({ includeFinance: false }).map((tool) => tool.name);
    expect(names).not.toContain("get_finance");
    expect(readToolsFor({ includeFinance: true }).map((tool) => tool.name)).toEqual([...names, "get_finance"]);
    for (const [name, input] of [["portfolio_overview", {}], ["list_attention", {}], ["get_trends", {}], ["get_changes", {}], ["get_workspace", {}], ["get_scenario", {}]] as const) {
      expect((await call(location, name, input, false)).withheld, name).toMatch(/^Finance is switched off/);
      expect((await call(location, name, input, true)).withheld, name).toBeUndefined();
    }
  });
});
