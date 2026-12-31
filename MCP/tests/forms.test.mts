// Everyday changes, each compared with the form its page shows. See filled-in.mts.
import { expect, it, vi } from "vitest";
import type { RecordKind } from "../src/revision.mts";
import { choices, optionsOf, setUp } from "./filled-in.mts";

vi.mock("@/app/objectives/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>()));
vi.mock("@/app/projects/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>()));
vi.mock("@/app/milestones/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>()));
vi.mock("@/app/gates/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>()));
vi.mock("@/app/people/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>()));
vi.mock("@/app/risks-decisions/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>()));
vi.mock("@/app/timeline/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>()));

// The awkward workspace shows capacity in hours, and the demo in per cent.
it.each(["demo", "awkward"] as const)("every form is filled in as its page would, on the %s workspace", async (template) => {
  const { forms, sends, idOf, revision, today } = setUp(template);
  const objective = idOf("SELECT w.id FROM work_item w JOIN success_criterion c ON c.objective_id = w.id JOIN hypothesis h ON h.objective_id = w.id WHERE w.archived_at IS NULL AND w.status = 'active' AND w.owner_id IS NOT NULL LIMIT 1");
  const project = idOf("SELECT w.id FROM work_item w JOIN project p ON p.work_item_id = w.id WHERE w.archived_at IS NULL AND w.status = 'active' AND w.is_critical = 1 AND p.forecast_end_date IS NOT NULL LIMIT 1");
  const milestone = idOf("SELECT id FROM milestone WHERE archived_at IS NULL AND status <> 'completed' AND owner_id IS NOT NULL AND is_critical = 1 LIMIT 1");
  const risk = idOf("SELECT r.id FROM risk r JOIN work_item w ON w.id = r.work_item_id WHERE r.archived_at IS NULL AND r.status = 'open' AND w.archived_at IS NULL LIMIT 1");
  const evidence = idOf("SELECT id FROM evidence WHERE archived_at IS NULL LIMIT 1");
  const person = idOf("SELECT p.id FROM person p JOIN person_skill s ON s.person_id = p.id WHERE p.archived_at IS NULL AND p.capacity_mfte > 0 LIMIT 1");
  const on = (kind: RecordKind, id: string) => ({ id, revision: revision(kind, id) });

  // Creating: whatever isn't mentioned gets the page's own starting value.
  const [objectives, projects, people] = [await forms("objectives"), await forms("projects"), await forms("people")];
  await sends(objectives, "createObjective", "create_work_item", { type: "objective", name: "New objective", successCriteria: [{ metric: "One" }] }, ["name", "criterionId", "metric", "unit", "baseline", "target"]);
  await sends(projects, "createProject", "create_work_item", { type: "project", name: "New project", objectiveIds: [objective], isCritical: true }, ["name", "objectiveIds", "isCritical"]);
  await sends(people, "createPerson", "save_person", { name: "New person", addSkills: ["Chemistry", "Assays"] }, ["name", "skills"]);
  await sends(people, "createPerson", "save_person", { name: "Another person", role: "Analyst", capacity: 60, capacityUnit: "fte_percent" }, ["name", "role", "capacity"]);

  const onProject = [...(await forms("projects/[id]", project)), ...(await forms("projects/[id]", project, { tab: "milestones-gates" })), ...(await forms("projects/[id]", project, { tab: "team" })), ...(await forms("projects/[id]", project, { tab: "evidence" }))];
  await sends(onProject, "createMilestone", "save_milestone", { workItemId: project, name: "New milestone" }, ["name"]);
  await sends(onProject, "addEvidence", "save_evidence", { supportsId: project, title: "New evidence" }, ["title"]);
  await sends(onProject, "recordHealth", "record_progress", { ...on("project", project), action: "set_rating", rating: "at_risk", note: "Slipping" }, ["rating", "note"]);
  await sends(onProject, "setRequirement", "set_capacity", { what: "requirement", workItemId: project, revision: revision("project", project), amount: 123, unit: "fte_percent" }, ["value"]);
  await sends(onProject, "updateProject", "edit_work_item", { ...on("project", project), name: "Renamed project" }, ["name"]);

  const onObjective = await forms("objectives/[id]", objective);
  await sends(onObjective, "updateObjective", "edit_work_item", { ...on("objective", objective), reviewDate: "2031-02-03" }, ["reviewDate"]);
  await sends(onObjective, "reviseObjective", "preview_record", { ...on("objective", objective), action: "revise_objective", rationale: "New" }, ["rationale", "criterionId", "metric", "unit", "baseline", "target"]);
  await sends(onObjective, "recordConfidence", "record_progress", { ...on("objective", objective), action: "set_rating", rating: "low", note: "Doubtful" }, ["rating", "note"]);
  const criterionId = optionsOf(onObjective, "recordMeasurement", "criterionId").at(-1);
  await sends(onObjective, "recordMeasurement", "record_progress", { ...on("objective", objective), action: "record_value", criterionId, value: 12.5 }, ["criterionId", "value"]);
  await sends(onObjective, "addHypothesis", "record_progress", { ...on("objective", objective), action: "add_approach", statement: "Try the other way" }, ["statement"]);
  const approachId = idOf(`SELECT id FROM hypothesis WHERE objective_id = '${objective}' LIMIT 1`);
  await sends(onObjective, "setHypothesisStatus", "record_progress", { ...on("objective", objective), action: "set_approach_status", approachId, status: "refuted", reason: "It failed" }, ["status", "reason"]);

  const onMilestone = await forms("milestones/[id]", milestone);
  await sends(onMilestone, "updateMilestone", "save_milestone", { ...on("milestone", milestone), description: "New text" }, ["description"]);
  await sends(onMilestone, "moveMilestoneForecast", "save_milestone", { ...on("milestone", milestone), forecastDate: "2031-05-06", reason: "Late parts" }, ["forecastDate", "why"]);
  await sends(onMilestone, "setMilestoneStatus", "save_milestone", { ...on("milestone", milestone), status: "blocked", reason: "No samples" }, ["status", "why"]);
  await sends(onMilestone, "completeMilestone", "save_milestone", { ...on("milestone", milestone), completedOn: today }, []);
  const target = idOf(`SELECT id FROM work_item WHERE archived_at IS NULL AND id NOT IN ('${project}') AND kind = 'objective' ORDER BY created_at DESC, id LIMIT 1`);
  await sends(onMilestone, "addDependency", "link_items", { action: "add_dependency", waitingId: milestone, waitsForId: target }, ["other"]);

  const onRisks = await forms("risks-decisions");
  await sends(onRisks, "createRisk", "save_risk", { workItemId: project, description: "New risk" }, ["workItemId", "description"]);
  await sends(onRisks, "updateRisk", "save_risk", { ...on("risk", risk), mitigation: "Second supplier" }, ["mitigation"]);
  await sends(onRisks, "closeRisk", "preview_record", { ...on("risk", risk), action: "close_risk", reason: "Passed" }, ["reason"]);
  const onEvidence = await forms("risks-decisions", null, { tab: "evidence" });
  await sends(onEvidence, "updateEvidence", "save_evidence", { ...on("evidence", evidence), summary: "Clearer" }, ["summary"]);

  const onPerson = await forms("people/[id]", person);
  await sends(onPerson, "updatePerson", "save_person", { ...on("person", person), notes: "New notes" }, ["notes"]);
  await sends(onPerson, "addUnavailability", "save_person", { ...on("person", person), addUnavailability: { kind: "leave", from: today } }, []);
  const overTime = await forms("people/allocations", null, { view: "time" });
  await sends(overTime, "setRequirementPeriod", "set_capacity", { what: "requirement", workItemId: project, revision: revision("project", project), amount: 222, unit: "fte_percent", openEnded: true }, ["value"]);
  const booked = overTime.find((form) => form.action === "setAllocationPeriodAction" && form.fields.workItemId?.type === "Hidden")?.fields;
  const [bookedPerson, bookedWork] = [String(booked?.personId?.starts), String(booked?.workItemId?.starts)];
  await sends(overTime, "setAllocationPeriod", "set_capacity", { what: "allocation", personId: bookedPerson, workItemId: bookedWork, revision: revision("person", bookedPerson), amount: 33, unit: "fte_percent", openEnded: true }, ["value"]);
  const spent = await forms("people", null, { view: "consumption" });
  const listed = spent.find((form) => form.action === "recordActualAction" && form.fields.personId?.type === "Hidden")?.fields;
  await sends(spent, "recordActual", "set_capacity", { what: "actual", personId: listed?.personId?.starts, workItemId: listed?.workItemId?.starts, revision: revision("person", String(listed?.personId?.starts)), month: today.slice(0, 7), amount: 21, unit: "fte_percent" }, ["month", "value"]);

  // The same choices as the page, so that none is missing and none is extra.
  for (const [page, action, field, tool, property] of [
    [onProject, "recordHealth", "rating", "record_progress", "rating"],
    [onObjective, "recordConfidence", "rating", "record_progress", "rating"],
    [onObjective, "setHypothesisStatus", "status", "record_progress", "status"],
    [onProject, "updateProject", "status", "edit_work_item", "status"],
    [onObjective, "updateObjective", "status", "edit_work_item", "status"],
    [projects, "createProject", "status", "create_work_item", "status"],
  ] as const) {
    expect(choices(tool, property), `${action}, ${field}`).toEqual(expect.arrayContaining(optionsOf(page, action, field)));
  }
  for (const [page, action, field, tool, property] of [
    [onProject, "updateProject", "priority", "edit_work_item", "priority"],
    [onProject, "updateProject", "strategicImportance", "edit_work_item", "importance"],
    [onProject, "addEvidence", "kind", "save_evidence", "kind"],
    [onMilestone, "setMilestoneStatus", "status", "save_milestone", "status"],
    [onMilestone, "addDependency", "type", "link_items", "until"],
    [onPerson, "addUnavailability", "kind", "save_person", "addUnavailability.kind"],
  ] as const) {
    expect(choices(tool, property).sort(), `${action}, ${field}`).toEqual([...optionsOf(page, action, field)].sort());
  }
  // Closing is left out, because it takes a reason and has its own step.
  expect([...choices("save_risk", "status"), "closed"].sort()).toEqual([...optionsOf(onRisks, "updateRisk", "status")].sort());
});
