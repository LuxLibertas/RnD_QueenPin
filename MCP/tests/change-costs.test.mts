// Money: cost lines, what people cost, budgets, currency. Only with finance on.
import { describe, expect, it } from "vitest";
import { localCalendarDate } from "@/domain/calendar-date";
import { getSettings } from "@/server/queries/settings";
import { createDatabase } from "../../src/server/db/client";
import { changeToolsFor } from "../src/tools/index.mts";
import { changing, type Answer } from "./helpers.mts";

const TODAY = localCalendarDate(new Date());

function setUp(template: "demo" | "awkward" = "demo", includeFinance = true) {
  const all = changing(template, { includeFinance });
  const project = all.idOf("SELECT w.id FROM work_item w JOIN project p ON p.work_item_id = w.id WHERE w.archived_at IS NULL AND w.status = 'active' AND p.forecast_end_date IS NOT NULL AND p.forecast_start_date IS NOT NULL ORDER BY w.id LIMIT 1");
  const twoSteps = async (tool: string, input: Record<string, unknown>): Promise<{ shown: Answer; saved: Answer; changes: Record<string, unknown>[] }> => {
    const { answer: shown, changes: early } = await all.act(tool, input);
    expect(early).toEqual([]);
    const { answer: saved, changes } = await all.act("confirm_change", { confirmation: shown.confirmation });
    return { shown, saved, changes };
  };
  return { ...all, project, twoSteps };
}

describe("cost lines", () => {
  it("are added and changed, whatever their pattern", async () => {
    const { act, refused, project, revision, sqlite, added } = setUp();
    const { answer, changes } = await act("save_cost", { what: "new_cost_line", id: project, name: "Reagents", amount: 1200 });
    const { id } = answer;
    expect(changes).toMatchObject([{ added: "cost_line", id, work_item_id: project, name: "Reagents", category: "materials", profile: "monthly", timing: "follows_work", amount: 1200, from_month: null, to_month: null }]);
    expect(answer).toMatchObject({ created: true, amount: "£1,200 a month", timing: "Follows the work's dates", startingValuesUsedFor: ["category", "pattern", "timing"] });
    await refused("save_cost", { what: "new_cost_line", id: project, name: " reagents", amount: 99 }, /already a cost line on this work called "Reagents"/);

    const line = (input: object) => ({ what: "cost_line", id, revision: revision("cost_line", id), ...input });
    const row = () => sqlite.prepare("SELECT profile, timing, amount, from_month AS f, to_month AS t FROM cost_line WHERE id = ?").get(id);
    const months = () => sqlite.prepare("SELECT month, amount FROM cost_line_month WHERE cost_line_id = ? ORDER BY month").all(id);
    const pinned = await act("save_cost", line({ fromMonth: "2027-01", toMonth: "2027-04" }));
    expect(row()).toEqual({ profile: "monthly", timing: "set_months", amount: 1200, f: "2027-01-01", t: "2027-04-01" });
    expect(pinned.answer.changed).toEqual([{ field: "timing", before: "Follows the work's dates", after: "Jan 2027 to Apr 2027" }]);
    await refused("save_cost", line({ pattern: "ramp_up" }), /needs amount too/);
    await act("save_cost", line({ pattern: "ramp_up", amount: 9000 }));
    await act("save_cost", line({ pattern: "custom", monthAmounts: [{ month: "2027-02", amount: 500 }, { month: "2027-03", amount: 700 }] }));
    expect(row()).toEqual({ profile: "custom", timing: "set_months", amount: null, f: "2027-01-01", t: "2027-04-01" });
    // One month changes and the other stays.
    await act("save_cost", line({ monthAmounts: [{ month: "2027-03", amount: 800 }] }));
    expect(months()).toEqual([{ month: "2027-02-01", amount: 500 }, { month: "2027-03-01", amount: 800 }]);
    await act("save_cost", line({ monthAmounts: [{ month: "2027-02", amount: 0 }], note: "Later" }));
    expect(months()).toEqual([{ month: "2027-03-01", amount: 800 }]);
    await refused("save_cost", line({ toMonth: "2027-02" }), /falls outside the line's months/);
    await act("save_cost", line({ pattern: "spread", timing: "follows_work", amount: 5000 }));
    expect([row(), months()]).toEqual([{ profile: "spread", timing: "follows_work", amount: 5000, f: null, t: null }, []]);

    await refused("save_cost", line({ amount: 5000 }), /already has these values/);
    await refused("save_cost", line({ timing: "follows_work", fromMonth: "2027-01" }), /can't have months of its own/);
    await refused("save_cost", line({ timing: "set_months" }), /needs fromMonth and toMonth/);
    await refused("save_cost", line({ fromMonth: "2027-1", toMonth: "2027-04" }), /isn't a month/);
    await refused("save_cost", line({ monthAmounts: [{ month: "2027-01", amount: 1 }] }), /only for the pattern "custom"/);
    await refused("save_cost", line({ amount: 12.5 }), /int|Invalid/);
    await refused("save_cost", { what: "new_cost_line", id: project, name: "No amount" }, /needs amount/);
    await refused("save_cost", { what: "new_cost_line", id: project, name: "x", revision: "y", amount: 1 }, /doesn't take revision/);
    expect(added().every((summary) => summary.startsWith("[AI] Planned spend"))).toBe(true);
    // The trace a request leaves in an id would last as long as the history, so none is made from an amount.
    for (const eventId of sqlite.prepare<[], string>("SELECT id FROM change_event WHERE id LIKE 'ai-%' AND entity_type = 'cost_line'").pluck().all()) expect(eventId).toMatch(/^ai-[0-9a-f]{8}-/);
  });
});

it("what a person costs is set from a month on, replaced and removed, and the history never says how much", async () => {
  const { act, agent, twoSteps, refused, idOf, sqlite, added } = setUp();
  const id = idOf("SELECT id FROM person WHERE archived_at IS NULL ORDER BY id LIMIT 1");
  const seen = async () => (await agent.read("get_finance", { view: "rates", id })).items[0];
  const cost = async (input: object) => ({ what: "monthly_cost", id, revision: (await seen()).revision, fromMonth: "2031-03", ...input });
  const old = await seen();
  const first = await act("save_cost", await cost({ amount: 7313 }));
  expect(first.changes).toMatchObject([{ added: "person_cost_rate", person_id: id, effective_from: "2031-03-01", monthly_cost: 7313 }]);
  expect(first.answer.monthlyCost).toEqual({ before: "None from this month", after: "£7,313" });
  const second = await act("save_cost", await cost({ amount: 7717 }));
  expect(second.answer.monthlyCost).toEqual({ before: "£7,313", after: "£7,717" });
  await refused("save_cost", await cost({ amount: 7717 }), /already has this cost/);
  await refused("save_cost", { ...(await cost({ amount: 1 })), revision: old.revision }, /has changed since/);
  await refused("save_cost", await cost({ amount: 1, fromMonth: "2031-13" }), /YYYY-MM|real/);
  const { rates, revision } = await seen();
  const rate = rates.find((row: Answer) => row.monthlyCost === "£7,717");
  const removed = await twoSteps("preview_cost_change", { action: "remove_monthly_cost", id, rateId: rate.id, revision });
  expect(removed.changes).toMatchObject([{ removed: "person_cost_rate", id: rate.id }]);
  expect(added()).toHaveLength(3);
  expect(JSON.stringify(sqlite.prepare("SELECT * FROM change_event").all())).not.toMatch(/7,?313|7,?717/);
});

it("a budget freezes the forecast, is replaced only with a reason, and says what it leaves out", async () => {
  const { agent, act, twoSteps, refused, sqlite, idOf } = setUp("awkward");
  const id = idOf("SELECT id FROM work_item WHERE name = 'Undated and unowned'");
  await refused("preview_cost_change", { action: "set_budget", id }, /replacing it needs a reason/);
  const { shown, changes } = await twoSteps("preview_cost_change", { action: "set_budget", id, reason: "Wider scope" });
  const forecast = (await agent.read("get_finance", { view: "work_item", id })).forecast;
  expect(shown.budget.after).toBe(forecast);
  expect(shown.missingFromTheForecast.length).toBeGreaterThan(0);
  expect(changes).toMatchObject([{ added: "budget_baseline", work_item_id: id, reason: "Wider scope", supersedes_id: expect.any(String), set_on: TODAY }]);
  expect(sqlite.prepare("SELECT count(*) FROM budget_baseline WHERE work_item_id = ?").pluck().get(id)).toBe(3);

  // The forecast moves between the preview and the confirmation.
  const { answer: stale } = await act("preview_cost_change", { action: "set_budget", id, reason: "Again" });
  await agent.act("save_cost", { what: "new_cost_line", id, name: "One more", amount: 777, pattern: "spread", fromMonth: "2027-01", toMonth: "2027-01" });
  await refused("confirm_change", { confirmation: stale.confirmation }, /no longer do what the preview showed/);
  const empty = await agent.act("create_work_item", { type: "project", name: "Nothing planned" });
  await refused("preview_cost_change", { action: "set_budget", id: empty.id }, /nothing to budget yet/);
});

it("currency and tolerance change by themselves, and no amount is converted", async () => {
  const { twoSteps, refused, sqlite } = setUp();
  const [before, amounts] = [getSettings(createDatabase(sqlite)), sqlite.prepare("SELECT amount FROM cost_line ORDER BY id").pluck().all()];
  const { shown } = await twoSteps("preview_cost_change", { action: "change_money_settings", currency: "EUR" });
  expect(shown).toMatchObject({ changed: [{ setting: "Currency", before: "GBP", after: "EUR" }], warnings: [expect.stringMatching(/None is converted/)] });
  expect(getSettings(createDatabase(sqlite))).toEqual({ ...before, currency: "EUR" });
  expect(sqlite.prepare("SELECT amount FROM cost_line ORDER BY id").pluck().all()).toEqual(amounts);
  await refused("preview_cost_change", { action: "change_money_settings", currency: "EUR" }, /already have these values/);
  await refused("preview_cost_change", { action: "change_money_settings", budgetTolerancePercent: 101 }, /between 0 and 100/);
});

it("with finance off, the money tools aren't there and a cost line's id is an unknown one", async () => {
  const { refused, sqlite } = setUp("awkward", false);
  const names = (includeFinance: boolean) => changeToolsFor({ allowChanges: true, includeFinance }).map((tool) => tool.name);
  expect(names(true).filter((name) => !names(false).includes(name))).toEqual(["save_cost", "preview_cost_change"]);
  for (const id of sqlite.prepare<[], string>("SELECT id FROM cost_line UNION ALL SELECT id FROM budget_baseline UNION ALL SELECT id FROM person_cost_rate").pluck().all()) {
    await refused("archive_item", { id, revision: "x", action: "archive", reason: "x" }, /^There is no objective, project, milestone, person, risk, evidence or gate with that id\. Use find_items to look up ids by name\.$/);
    await refused("save_evidence", { supportsId: id, title: "x" }, /^There is no /);
  }
});
