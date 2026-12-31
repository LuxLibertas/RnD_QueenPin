// As offered.test.mts, for gates, baselines, scenarios, the decision log, evidence links, money and leave.
import { describe, expect, it, vi } from "vitest";
import { takeSnapshot } from "@/server/services/trends";
import { getFinanceModel } from "@/server/queries/finance";
import { costsRevisionOf } from "../src/revision.mts";
import { formsOn, takeSent } from "./app-forms.mts";
import { bothSides } from "./app-side.mts";
import { agentOn } from "./helpers.mts";
import { having, setUp, tally } from "./offered.mts";

vi.mock("@/app/objectives/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/projects/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/milestones/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/gates/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/people/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/people/scenarios/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/risks-decisions/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/timeline/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/timeline/finance-actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/settings/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/trends/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));

interface Row {
  id: string;
  name: string;
}

describe("a tool makes a lasting change exactly when a page offers to", () => {
  it("gates", async () => {
    const { forms, reaches, rows, revision, today } = setUp();
    const { agrees, sawBoth } = tally();
    const gates = rows<Row & { work: string }>("SELECT id, name, work_item_id AS work FROM gate");
    const decisions = rows<Row & { gate: string }>("SELECT id, outcome AS name, gate_id AS gate FROM gate_decision");
    const conditions = rows<Row & { gate: string }>("SELECT c.id, c.description AS name, d.gate_id AS gate FROM gate_condition c JOIN gate_decision d ON d.id = c.decision_id");
    const milestones = rows<Row & { work: string }>("SELECT id, name, work_item_id AS work FROM milestone");
    const decision = { outcome: "go", rationale: "Why", decidedBy: "not_recorded", date: today };
    for (const gate of gates) {
      const offered = await forms("gates/[id]", gate.id);
      const seen = { id: gate.id, revision: revision("gate", gate.id) };
      const isOffered = (action: string, values: Record<string, string> = { id: gate.id }) => having(offered, action, values).length > 0;
      for (const [action, tool, input] of [
        ["updateGate", "save_gate", { keyUncertainties: "Another text" }],
        ["moveGateForecast", "save_gate", { forecastDate: "2031-01-02", reason: "Why" }],
        ["commitGate", "preview_baseline", { action: "commit", date: "2031-01-02" }],
        ["rebaselineGate", "preview_baseline", { action: "rebaseline", date: "2031-01-02", reason: "Why" }],
        ["addCriterion", "preview_gate_change", { action: "add_criterion", criterion: "New", reason: "Why" }],
        ["lockCriteria", "preview_gate_change", { action: "lock_criteria" }],
        ["archiveGate", "archive_item", { action: "archive", reason: "Why" }],
        ["unarchiveGate", "archive_item", { action: "bring_back" }],
      ] as const) {
        agrees(action, gate.name, await reaches(action, tool, { ...seen, ...input }), isOffered(action));
      }
      const newDecision = having(offered, "recordDecision", { id: gate.id }).some((form) => !("supersedesId" in form.fields));
      agrees("recordDecision", gate.name, await reaches("recordDecision", "preview_gate_change", { ...seen, action: "record_decision", ...decision }), newDecision);
      agrees("addEvidence", gate.name, await reaches("addEvidence", "preview_gate_change", { ...seen, action: "add_evidence", evidence: { title: "New" }, date: today }), isOffered("addEvidence", { targetKind: "gateId", targetId: gate.id }));
      agrees("releaseAllocations", gate.name, await reaches("releaseAllocations", "preview_gate_change", { ...seen, action: "release_people" }), isOffered("releaseAllocations", { workItemId: gate.work }));
      for (const row of decisions) {
        agrees("correcting a decision", `${row.name} at ${gate.name}`, await reaches("recordDecision", "preview_gate_change", { ...seen, action: "correct_decision", decisionId: row.id, ...decision, reason: "Why" }), isOffered("recordDecision", { supersedesId: row.id }));
      }
      for (const row of conditions) {
        agrees("resolveCondition", `${row.name} at ${gate.name}`, await reaches("resolveCondition", "preview_gate_change", { ...seen, action: "resolve_condition", conditionId: row.id, result: "met", date: today }), isOffered("resolveCondition", { conditionId: row.id }));
      }
      const linking = having(offered, "setGateMilestones", { id: gate.id })[0]?.fields.milestoneIds;
      const linked = rows<{ id: string }>(`SELECT milestone_id AS id FROM milestone_gate WHERE gate_id = '${gate.id}'`).map((row) => row.id);
      for (const milestone of milestones.filter((row) => !linked.includes(row.id))) {
        agrees("setGateMilestones", `${milestone.name} at ${gate.name}`, await reaches("setGateMilestones", "save_gate", { ...seen, addMilestoneIds: [milestone.id] }), linking?.options?.includes(milestone.id) ?? false);
      }
    }
    sawBoth();
  });

  it("new gates, and the approaches they test", async () => {
    const { forms, reaches, rows } = setUp();
    const { agrees, sawBoth } = tally();
    const approaches = rows("SELECT id, statement AS name FROM hypothesis");
    for (const { id, name, kind } of rows<Row & { kind: string }>("SELECT id, name, kind FROM work_item")) {
      const form = having(await forms(`${kind}s/[id]`, id), "createGate", { workItemId: id })[0];
      agrees("createGate", name, await reaches("createGate", "save_gate", { workItemId: id, name: "New" }), form !== undefined);
      for (const approach of approaches) {
        agrees("createGate for an approach", `${approach.name} on ${name}`, await reaches("createGate", "save_gate", { workItemId: id, name: "New", approachIds: [approach.id] }), form?.fields.hypothesisIds?.options?.includes(approach.id) ?? false);
      }
    }
    sawBoth();
  });

  it("baselines of milestones and projects", async () => {
    const { forms, reaches, rows, revision } = setUp();
    const { agrees, sawBoth } = tally();
    for (const { id, name } of rows("SELECT id, name FROM milestone")) {
      const offered = await forms("milestones/[id]", id);
      const seen = { id, revision: revision("milestone", id), date: "2031-01-02" };
      agrees("commitMilestone", name, await reaches("commitMilestone", "preview_baseline", { ...seen, action: "commit" }), having(offered, "commitMilestone", { id }).length > 0);
      agrees("rebaselineMilestone", name, await reaches("rebaselineMilestone", "preview_baseline", { ...seen, action: "rebaseline", reason: "Why" }), having(offered, "rebaselineMilestone", { id }).length > 0);
    }
    for (const { id, name, first, last } of rows<Row & { first: string | null; last: string | null }>("SELECT w.id, w.name, p.baseline_start_date AS first, p.baseline_end_date AS last FROM work_item w JOIN project p ON p.work_item_id = w.id")) {
      const offered = await forms("projects/[id]", id);
      const seen = { id, revision: revision("project", id) };
      // The app fills in whichever of the two is missing.
      const missing = first === null ? { startDate: "2031-01-01" } : { date: "2031-01-02" };
      agrees("commitProjectBaseline", name, await reaches("commitProjectBaseline", "preview_baseline", { ...seen, action: "commit", ...missing }), having(offered, "commitProjectBaseline", { id }).length > 0);
      agrees("rebaselineProject", `${name}, ${first} to ${last}`, await reaches("rebaselineProject", "preview_baseline", { ...seen, action: "rebaseline", date: "2031-01-02", reason: "Why" }), having(offered, "rebaselineProject", { id }).length > 0);
    }
    sawBoth();
  });

  it("scenarios", async () => {
    const { forms, reaches, rows, revision, today } = setUp();
    const { agrees, sawBoth } = tally();
    const people = rows("SELECT id, name FROM person");
    const work = rows("SELECT id, name FROM work_item");
    const lines = rows<Row & { scenario: string }>("SELECT id, id AS name, scenario_id AS scenario FROM allocation WHERE scenario_id IS NOT NULL");
    const amount = { amount: 10, unit: "fte_percent", from: today, openEnded: true };
    for (const { id, name, status } of rows<Row & { status: string }>("SELECT id, name, status FROM scenario")) {
      const offered = await forms("people/scenarios/[id]", id);
      const seen = { id, revision: revision("scenario", id) };
      const form = (action: string) => having(offered, action, { scenarioId: id })[0];
      agrees("promoteScenario", name, await reaches("promoteScenario", "preview_plan_or_settings", { ...seen, action: "promote_scenario", rationale: "Why", decidedBy: "not_recorded" }), form("promoteScenario") !== undefined);
      agrees("discardScenario", name, await reaches("discardScenario", "preview_plan_or_settings", { ...seen, action: "discard_scenario" }), form("discardScenario") !== undefined);
      for (const line of lines) {
        agrees("removeScenarioRow", `${line.id} in ${name}`, await reaches("removeScenarioRow", "save_scenario", { ...seen, action: "remove_line", lineId: line.id }), having(offered, "removeScenarioRow", { scenarioId: id, rowId: line.id }).length > 0);
      }
      const period = form("setScenarioPeriod")?.fields;
      const move = form("addScenarioMove")?.fields;
      const has = (field: { options: string[] | null } | undefined, value: string) => field?.options?.includes(value) ?? false;
      // In a settled one no pair is on offer, so a few show it.
      for (const person of status === "open" ? people : people.slice(0, 2)) {
        for (const item of status === "open" ? work : work.slice(0, 2)) {
          const detail = `${person.name} on ${item.name} in ${name}`;
          agrees("setScenarioPeriod", detail, await reaches("setScenarioPeriod", "save_scenario", { ...seen, action: "set_amount", personId: person.id, workItemId: item.id, ...amount }), has(period?.personId, person.id) && has(period?.workItemId, item.id));
          const from = work.find((row) => row.id !== item.id && (move === undefined || has(move.fromWorkItemId, row.id)));
          const both = has(move?.personId, person.id) && has(move?.fromWorkItemId, from?.id ?? "") && has(move?.toWorkItemId, item.id);
          agrees("addScenarioMove", detail, await reaches("addScenarioMove", "save_scenario", { ...seen, action: "move", personId: person.id, fromWorkItemId: from?.id, toWorkItemId: item.id, ...amount }), both);
        }
      }
    }
    sawBoth();
  });

  it("the decision log, and what evidence supports", async () => {
    const { forms, reaches, rows, revision, today } = setUp();
    const { agrees, sawBoth } = tally();
    const onLog = await forms("risks-decisions", null, { tab: "decisions" });
    const decision = { title: "New", category: "scope", rationale: "Why", decidedBy: "not_recorded", decidedOn: today };
    const fresh = having(onLog, "recordLogDecision").find((form) => !("supersedesId" in form.fields))?.fields;
    for (const { id, name } of rows("SELECT id, name FROM work_item")) agrees("recordLogDecision", name, await reaches("recordLogDecision", "preview_record", { action: "record_decision", ...decision, workItemId: id }), fresh?.workItemId?.options?.includes(id) ?? false);
    for (const { id, name } of rows("SELECT id, name FROM person")) agrees("decided by", name, await reaches("recordLogDecision", "preview_record", { action: "record_decision", ...decision, decidedBy: id }), fresh?.decidedById?.options?.includes(id) ?? false);
    for (const { id, name } of rows("SELECT id, title AS name FROM decision_log UNION ALL SELECT id, rationale FROM gate_decision")) {
      agrees("correcting a log decision", name, await reaches("recordLogDecision", "preview_record", { action: "correct_decision", id, ...decision, reason: "Why" }), having(onLog, "recordLogDecision", { supersedesId: id }).length > 0);
    }

    const onEvidence = await forms("risks-decisions", null, { tab: "evidence", archived: "1" });
    const evidence = rows<Row & { archived: string | null }>("SELECT id, title AS name, archived_at AS archived FROM evidence");
    const targets = rows<Row & { value: string }>(
      "SELECT id, name, 'workItemId:' || id AS value FROM work_item UNION ALL SELECT id, name, 'gateId:' || id FROM gate UNION ALL SELECT id, name, 'milestoneId:' || id FROM milestone UNION ALL SELECT id, statement, 'hypothesisId:' || id FROM hypothesis",
    );
    const linked = new Set(rows<{ pair: string }>("SELECT evidence_id || coalesce(work_item_id, gate_id, milestone_id, hypothesis_id) AS pair FROM evidence_link").map((row) => row.pair));
    for (const item of evidence) {
      const options = having(onEvidence, "linkEvidence", { id: item.id })[0]?.fields.target?.options ?? [];
      // One record against everything, and the rest against a few, because every pair would be hundreds.
      for (const target of item === evidence.find((row) => row.archived === null) ? targets : targets.slice(0, 3)) {
        if (linked.has(`${item.id}${target.id}`)) continue;
        agrees("linkEvidence", `${item.name} to ${target.name}`, await reaches("linkEvidence", "preview_record", { action: "link_evidence", id: item.id, revision: revision("evidence", item.id), supportsId: target.id }), options.includes(target.value));
      }
    }
    sawBoth();
  });

  it("costs, budgets, what people cost, and leave", async () => {
    const { forms, reaches, rows, revision, sqlite, db } = setUp();
    const { agrees, sawBoth } = tally();
    const lines = rows<Row & { work: string }>("SELECT id, name, work_item_id AS work FROM cost_line");
    for (const { id, name, kind, archived } of rows<Row & { kind: string; archived: string | null }>("SELECT id, name, kind, archived_at AS archived FROM work_item")) {
      const offered = await forms(`${kind}s/[id]`, id, { tab: "costs" });
      agrees("createCostLine", name, await reaches("createCostLine", "save_cost", { what: "new_cost_line", id, name: "New", amount: 5 }), having(offered, "createCostLine", { workItemId: id }).length > 0);
      // Without a forecast the page hides the button, and the app's own service refuses, so there the tool leaves it to that.
      const isOffered = having(offered, "setBudget", { workItemId: id }).length > 0;
      const reached = await reaches("setBudget", "preview_cost_change", { action: "set_budget", id, reason: "Why" });
      expect(reached, name).toBe(archived === null);
      if (isOffered) expect(reached, name).toBe(true);
      for (const line of lines.filter((row) => row.work === id)) {
        const seen = { id: line.id, revision: revision("cost_line", line.id) ?? "x" };
        agrees("updateCostLine", line.name, await reaches("updateCostLine", "save_cost", { what: "cost_line", ...seen, note: "Another note" }), having(offered, "updateCostLine", { lineId: line.id }).length > 0);
        agrees("archiveCostLine", line.name, await reaches("archiveCostLine", "archive_item", { ...seen, action: "archive", reason: "Why" }), having(offered, "archiveCostLine", { id: line.id }).length > 0);
        agrees("unarchiveCostLine", line.name, await reaches("unarchiveCostLine", "archive_item", { ...seen, action: "bring_back" }), having(offered, "unarchiveCostLine", { id: line.id }).length > 0);
      }
    }
    expect(getFinanceModel(db).facts.lines.length).toBe(lines.length);

    const rates = rows("SELECT id, id AS name FROM person_cost_rate");
    const leave = rows("SELECT id, id AS name FROM unavailability");
    for (const { id, name } of rows("SELECT id, name FROM person")) {
      const offered = await forms("people/[id]", id);
      const costs = { id, revision: costsRevisionOf(sqlite, id) };
      agrees("setCostRate", name, await reaches("setCostRate", "save_cost", { what: "monthly_cost", ...costs, amount: 5, fromMonth: "2031-01" }), having(offered, "setCostRate", { id }).length > 0);
      for (const rate of rates) agrees("removeCostRate", `${rate.id} of ${name}`, await reaches("removeCostRate", "preview_cost_change", { action: "remove_monthly_cost", ...costs, rateId: rate.id }), having(offered, "removeCostRate", { rateId: rate.id }).length > 0);
      for (const row of leave) agrees("removeUnavailability", `${row.id} of ${name}`, await reaches("removeUnavailability", "preview_plan_or_settings", { action: "remove_unavailability", id, revision: revision("person", id), unavailabilityId: row.id }), having(offered, "removeUnavailability", { unavailabilityId: row.id }).length > 0);
    }
    sawBoth();
  });

  it("a snapshot of the trends, and a first scenario", async () => {
    const { agrees, sawBoth } = tally();
    for (const [template, hasToday] of [["demo", false], ["demo", true], ["empty", false]] as const) {
      const { sqlite, db, onPage, location, today } = bothSides(template);
      sqlite.exec("DROP TRIGGER trend_snapshot_no_delete");
      sqlite.prepare("DELETE FROM trend_snapshot WHERE taken_on = ?").run(today);
      if (hasToday) takeSnapshot({ db, now: () => new Date().toISOString(), newId: () => "offered-snapshot", origin: "person" }, today);
      const agent = agentOn(location);
      const reaches = async (tool: string, input: Record<string, unknown>) => {
        takeSent();
        await agent.act(tool, input).catch(() => undefined);
        return takeSent().length > 0;
      };
      const { screen } = await import("./app-forms.mts");
      const shown = (file: string) => onPage(async () => formsOn(await (await screen(`app/${file}/page.tsx`)).default({ searchParams: Promise.resolve({}) })));
      const detail = `${template}, ${hasToday ? "with" : "without"} one today`;
      const isRefusedByTheApp = template === "empty" || hasToday;
      const isOffered = having(await shown("trends"), "takeSnapshot").length > 0;
      expect(isOffered, detail).toBe(!isRefusedByTheApp);
      if (isOffered) expect(await reaches("workspace_action", { action: "take_snapshot" }), detail).toBe(true);
      agrees("createScenario", detail, await reaches("save_scenario", { action: "create", name: "New" }), having(await shown("people/scenarios"), "createScenario").length > 0);
    }
    sawBoth();
  });
});
