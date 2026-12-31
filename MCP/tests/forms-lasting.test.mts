// Gates, baselines, scenarios, decisions, money and settings, each compared with the form its page shows. See filled-in.mts.
import { expect, it, vi } from "vitest";
import { getSettings } from "@/server/queries/settings";
import { costsRevisionOf, type RecordKind } from "../src/revision.mts";
import { formsOn, screen } from "./app-forms.mts";
import { choices, namesIn, optionsOf, setUp } from "./filled-in.mts";

vi.mock("@/app/objectives/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>()));
vi.mock("@/app/projects/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>()));
vi.mock("@/app/milestones/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>()));
vi.mock("@/app/gates/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>()));
vi.mock("@/app/people/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>()));
vi.mock("@/app/people/scenarios/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>()));
vi.mock("@/app/risks-decisions/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>()));
vi.mock("@/app/timeline/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>()));
vi.mock("@/app/timeline/finance-actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>()));
vi.mock("@/app/settings/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>()));
vi.mock("@/app/trends/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>()));

// The awkward workspace shows capacity in hours, and the demo in per cent.
it.each(["demo", "awkward"] as const)("every form is filled in as its page would, on the %s workspace", async (template) => {
  const { forms, sends, idOf, revision, today, agent, sqlite, db, onPage } = setUp(template);
  const on = (kind: RecordKind, id: string) => ({ id, revision: revision(kind, id) });
  const objective = idOf("SELECT w.id FROM work_item w JOIN hypothesis h ON h.objective_id = w.id WHERE w.archived_at IS NULL AND w.status = 'active' LIMIT 1");
  const project = idOf("SELECT w.id FROM work_item w JOIN project p ON p.work_item_id = w.id WHERE w.archived_at IS NULL AND w.status = 'active' AND p.baseline_start_date IS NOT NULL AND p.baseline_end_date IS NOT NULL LIMIT 1");
  const gate = idOf("SELECT g.id FROM gate g WHERE g.archived_at IS NULL AND g.baseline_date IS NOT NULL AND g.decision_owner_id IS NOT NULL AND EXISTS (SELECT 1 FROM milestone_gate WHERE gate_id = g.id) AND NOT EXISTS (SELECT 1 FROM gate_decision WHERE gate_id = g.id) LIMIT 1");
  const person = idOf("SELECT id FROM person WHERE archived_at IS NULL AND id NOT IN (SELECT person_id FROM person_cost_rate WHERE effective_from >= '2031-01-01') ORDER BY id LIMIT 1");
  const onGate = (id: string) => forms("gates/[id]", id);

  // Gates.
  await sends(await forms("objectives/[id]", objective), "createGate", "save_gate", { workItemId: objective, name: "New gate" }, ["name"]);
  const created = await agent.act("save_gate", { workItemId: project, name: "Another gate", acceptanceCriteria: ["One", "Two"] });
  await sends(await onGate(gate), "updateGate", "save_gate", { ...on("gate", gate), keyUncertainties: "New text" }, ["keyUncertainties"]);
  await sends(await onGate(gate), "moveGateForecast", "save_gate", { ...on("gate", gate), forecastDate: "2031-05-06", reason: "Late data" }, ["forecastDate", "why"]);
  const sibling = optionsOf(await onGate(created.id), "setGateMilestones", "milestoneIds")[0];
  await sends(await onGate(created.id), "setGateMilestones", "save_gate", { ...on("gate", created.id), addMilestoneIds: [sibling] }, ["milestoneIds"]);
  await sends(await onGate(created.id), "commitGate", "preview_baseline", { action: "commit", ...on("gate", created.id), date: "2031-01-02" }, ["baselineDate"]);
  await sends(await onGate(created.id), "rebaselineGate", "preview_baseline", { action: "rebaseline", ...on("gate", created.id), date: "2031-02-02", reason: "New plan" }, ["newDate", "reason"]);
  const atGate = (id: string, input: object) => ({ ...on("gate", id), ...input });
  await sends(await onGate(created.id), "addCriterion", "preview_gate_change", atGate(created.id, { action: "add_criterion", criterion: "Three" }), ["description"]);
  await sends(await onGate(created.id), "lockCriteria", "preview_gate_change", atGate(created.id, { action: "lock_criteria" }), []);
  await sends(await onGate(created.id), "addCriterion", "preview_gate_change", atGate(created.id, { action: "add_criterion", criterion: "Four", reason: "Learned later" }), ["description", "postHocReason"]);
  await sends(await onGate(created.id), "addEvidence", "preview_gate_change", atGate(created.id, { action: "add_evidence", evidence: { title: "Finding" }, date: today }), ["title"]);
  // The page starts with the gate's owner as the decider. The tool never assumes who decided, so it has to be told.
  await sends(await onGate(gate), "recordDecision", "preview_gate_change", atGate(gate, { action: "record_decision", outcome: "conditional_go", conditions: ["First", "Second"], rationale: "Promising", decidedBy: "not_recorded", date: today }), ["outcome", "conditions", "rationale", "decidedById"]);
  const condition = idOf("SELECT id FROM gate_condition WHERE description = 'Second'");
  await sends(await onGate(gate), "resolveCondition", "preview_gate_change", atGate(gate, { action: "resolve_condition", conditionId: condition, result: "waived", date: today }), ["status"]);
  const decided = idOf(`SELECT id FROM gate_decision WHERE gate_id = '${gate}'`);
  await sends(await onGate(gate), "recordDecision", "preview_gate_change", atGate(gate, { action: "correct_decision", decisionId: decided, outcome: "no_go", reason: "Written down wrongly" }), ["outcome", "correctionReason"]);
  if (optionsOf(await onGate(gate), "releaseAllocations", "workItemId") !== undefined && sqlite.prepare("SELECT 1 FROM allocation WHERE scenario_id IS NULL AND work_item_id = (SELECT work_item_id FROM gate WHERE id = ?) AND start_date <= ? AND (end_date IS NULL OR end_date >= ?)").get(gate, today, today) !== undefined) {
    await sends(await onGate(gate), "releaseAllocations", "preview_gate_change", atGate(gate, { action: "release_people" }), []);
  }

  // Baselines.
  const milestone = (await agent.act("save_milestone", { workItemId: project, name: "Fresh", forecastDate: "2031-03-03" })).id;
  await sends(await forms("milestones/[id]", milestone), "commitMilestone", "preview_baseline", { action: "commit", ...on("milestone", milestone), date: "2031-03-03" }, []);
  await sends(await forms("milestones/[id]", milestone), "rebaselineMilestone", "preview_baseline", { action: "rebaseline", ...on("milestone", milestone), date: "2031-04-04", reason: "New plan" }, ["newDate", "reason"]);
  await sends(await forms("projects/[id]", project), "rebaselineProject", "preview_baseline", { action: "rebaseline", ...on("project", project), date: "2031-04-04", reason: "New plan" }, ["newDate", "reason"]);
  const plain = (await agent.act("create_work_item", { type: "project", name: "Fresh project" })).id;
  await sends(await forms("projects/[id]", plain), "commitProjectBaseline", "preview_baseline", { action: "commit", ...on("project", plain), date: "2031-04-04" }, ["endDate"]);

  // The decision log and evidence.
  const onLog = () => forms("risks-decisions", null, { tab: "decisions" });
  const log = await sends(await onLog(), "recordLogDecision", "preview_record", { action: "record_decision", title: "New decision", category: "scope", rationale: "Why", decidedBy: person, decidedOn: today, workItemId: project }, ["title", "category", "rationale", "decidedById", "workItemId"]);
  expect(log.decidedById).toEqual([person]);
  const logged = idOf("SELECT id FROM decision_log WHERE title = 'New decision'");
  await sends(await onLog(), "recordLogDecision", "preview_record", { action: "correct_decision", id: logged, title: "Better words", reason: "Unclear" }, ["title", "correctionReason"]);
  const evidence = idOf("SELECT id FROM evidence WHERE title = 'Finding'");
  await sends(await forms("risks-decisions", null, { tab: "evidence" }), "linkEvidence", "preview_record", { action: "link_evidence", ...on("evidence", evidence), supportsId: objective }, ["target"]);

  // Scenarios.
  await sends(await forms("people/scenarios"), "createScenario", "save_scenario", { action: "create", name: "What if" }, ["name"]);
  const scenario = idOf("SELECT id FROM scenario WHERE name = 'What if'");
  const onScenario = () => forms("people/scenarios/[id]", scenario);
  const workOptions = optionsOf(await onScenario(), "setScenarioPeriod", "workItemId");
  await sends(await onScenario(), "setScenarioPeriod", "save_scenario", { action: "set_amount", ...on("scenario", scenario), personId: person, workItemId: workOptions[0], amount: 40, unit: "fte_percent", openEnded: true }, ["personId", "workItemId", "value"]);
  await sends(await onScenario(), "addScenarioMove", "save_scenario", { action: "move", ...on("scenario", scenario), personId: person, fromWorkItemId: workOptions[0], toWorkItemId: workOptions[1], amount: 10, unit: "fte_percent", openEnded: true }, ["personId", "fromWorkItemId", "toWorkItemId", "value"]);
  const line = idOf(`SELECT id FROM allocation WHERE scenario_id = '${scenario}' AND work_item_id = '${workOptions[1]}'`);
  await sends(await onScenario(), "removeScenarioRow", "save_scenario", { action: "remove_line", ...on("scenario", scenario), lineId: line }, []);
  await sends(await onScenario(), "promoteScenario", "preview_plan_or_settings", { action: "promote_scenario", ...on("scenario", scenario), rationale: "Better", decidedBy: person }, ["rationale", "decidedById"]);
  const other = (await agent.act("save_scenario", { action: "create", name: "Second" })).id;
  await sends(await forms("people/scenarios/[id]", other), "discardScenario", "preview_plan_or_settings", { action: "discard_scenario", ...on("scenario", other) }, []);

  // Money.
  const onCosts = () => forms("projects/[id]", project, { tab: "costs" });
  await sends(await onCosts(), "createCostLine", "save_cost", { what: "new_cost_line", id: project, name: "New line", amount: 700 }, ["name", "amount"]);
  const cost = idOf("SELECT id FROM cost_line WHERE name = 'New line'");
  const costLine = (input: object) => ({ what: "cost_line", ...on("cost_line", cost), ...input });
  await sends(await onCosts(), "updateCostLine", "save_cost", costLine({ note: "More" }), ["note"]);
  await agent.act("save_cost", costLine({ pattern: "spread", amount: 900, fromMonth: "2031-01", toMonth: "2031-03" }));
  const pinned = await sends(await onCosts(), "updateCostLine", "save_cost", costLine({ name: "Pinned line" }), ["name"]);
  expect(pinned).toMatchObject({ timing: ["set_months"], fromMonth: ["2031-01"], toMonth: ["2031-03"], amount: ["900"] });
  await agent.act("save_cost", costLine({ pattern: "custom", monthAmounts: [{ month: "2031-01", amount: 5 }, { month: "2031-03", amount: 7 }] }));
  // The page sends every month, empty ones too. The app drops those, so the tool sends only the ones with an amount.
  const custom = await sends(await onCosts(), "updateCostLine", "save_cost", costLine({ category: "equipment" }), ["category", "monthKey", "monthAmount"]);
  expect(custom).toMatchObject({ profile: ["custom"], timing: ["set_months"], monthKey: ["2031-01-01", "2031-03-01"], monthAmount: ["5", "7"] });
  await sends(await onCosts(), "setBudget", "preview_cost_change", { action: "set_budget", id: project, reason: "Agreed" }, ["reason"]);
  const onPerson = () => forms("people/[id]", person);
  const costs = () => ({ id: person, revision: costsRevisionOf(sqlite, person) });
  await sends(await onPerson(), "setCostRate", "save_cost", { what: "monthly_cost", ...costs(), amount: 5000, fromMonth: "2031-01" }, ["monthlyCost", "effectiveFrom"]);
  const rate = idOf("SELECT id FROM person_cost_rate WHERE effective_from = '2031-01-01'");
  await sends(await onPerson(), "removeCostRate", "preview_cost_change", { action: "remove_monthly_cost", ...costs(), rateId: rate }, []);
  await agent.act("save_person", { ...on("person", person), addUnavailability: { kind: "leave", from: "2031-01-01", to: "2031-01-02" } });
  const leave = idOf("SELECT id FROM unavailability WHERE start_date = '2031-01-01'");
  await sends(await onPerson(), "removeUnavailability", "preview_plan_or_settings", { action: "remove_unavailability", ...on("person", person), unavailabilityId: leave }, []);

  // Settings, each half with its own tool, and the snapshot. The whole page would look for the app's own folder.
  const onSettings = () => onPage(async () => formsOn((await screen("app/settings/Preferences.tsx")).Preferences({ settings: getSettings(db) })));
  await sends(await onSettings(), "savePreferences", "preview_plan_or_settings", { action: "change_settings", settings: { staleAfterDays: 33 } }, ["staleAfterDays"]);
  await sends(await onSettings(), "savePreferences", "preview_cost_change", { action: "change_money_settings", budgetTolerancePercent: 7 }, ["budgetTolerancePercent"]);
  const [fields] = (await onSettings()).filter((form) => form.action === "savePreferences").map((form) => Object.keys(form.fields));
  expect([...namesIn("preview_plan_or_settings", "settings"), "currency", "budgetTolerancePercent"].sort()).toEqual(fields?.sort());
  sqlite.exec("DROP TRIGGER trend_snapshot_no_delete");
  sqlite.prepare("DELETE FROM trend_snapshot WHERE taken_on = ?").run(today);
  await sends(await forms("trends"), "takeSnapshot", "workspace_action", { action: "take_snapshot" }, []);

  // The same choices as the page, so that none is missing and none is extra.
  for (const [page, action, field, tool, property] of [
    [await onGate(gate), "recordDecision", "outcome", "preview_gate_change", "outcome"],
    [await onGate(created.id), "addEvidence", "kind", "preview_gate_change", "evidence.kind"],
    [await onLog(), "recordLogDecision", "category", "preview_record", "category"],
    [await onCosts(), "createCostLine", "category", "save_cost", "category"],
    [await onCosts(), "createCostLine", "profile", "save_cost", "pattern"],
    [await onCosts(), "createCostLine", "timing", "save_cost", "timing"],
    [await onSettings(), "savePreferences", "currency", "preview_cost_change", "currency"],
    [await onSettings(), "savePreferences", "capacityDisplay", "preview_plan_or_settings", "settings.capacityDisplay"],
  ] as const) {
    expect(choices(tool, property).sort(), `${action}, ${field}`).toEqual([...optionsOf(page, action, field)].sort());
  }
});
