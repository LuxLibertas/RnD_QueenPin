// Projects, milestones, risks, evidence, progress and links: what each change saves, that it saves nothing else, and
// what is refused. In the app's own words where the rule is the app's.
import { describe, expect, it } from "vitest";
import { localCalendarDate } from "@/domain/calendar-date";
import { changing } from "./helpers.mts";

const TODAY = localCalendarDate(new Date());
const LIVE = "archived_at IS NULL AND status = 'active'";

describe("projects", () => {
  it("are created with what was given, linked to their objectives, and edited one field at a time", async () => {
    const { act, idOf, added, refused, agent } = changing();
    const objective = idOf(`SELECT id FROM work_item WHERE kind = 'objective' AND ${LIVE} LIMIT 1`);
    const { answer: created, changes } = await act("create_work_item", { type: "project", name: "Assay transfer", deliverables: "A validated protocol", objectiveIds: [objective] });
    expect(created).toMatchObject({ created: true, type: "project", status: "Planned", baselineEndDate: null, startingValuesUsedFor: ["owner", "status", "priority", "importance", "isCritical"] });
    expect(changes).toMatchObject([
      { added: "project", work_item_id: created.id, deliverables: "A validated protocol", baseline_start_date: null },
      { added: "project_objective", project_id: created.id, objective_id: objective },
      { added: "work_item", id: created.id, name: "Assay transfer", status: "planned" },
    ]);
    expect((await agent.act("create_work_item", { type: "project", name: "Assay transfer", deliverables: "A validated protocol", objectiveIds: [objective] })).id).toBe(created.id);

    const dated = await act("edit_work_item", { id: created.id, revision: created.revision, forecastStartDate: "2031-01-10", forecastEndDate: "2031-06-30", status: "active" });
    expect(dated.answer.changed.map((change: { field: string }) => change.field)).toEqual(["status", "forecastStartDate", "forecastEndDate"]);
    expect(dated.changes).toEqual([
      { changed: "project", id: created.id, forecast_start_date: "2031-01-10", forecast_end_date: "2031-06-30" },
      { changed: "work_item", id: created.id, status: "active" },
    ]);
    const cleared = await act("edit_work_item", { id: created.id, revision: dated.answer.revision, clear: ["forecastStartDate"] });
    expect(cleared.changes).toEqual([{ changed: "project", id: created.id, forecast_start_date: null }]);
    expect(added().every((summary) => summary.startsWith("[AI] "))).toBe(true);

    const seen = { id: created.id, revision: cleared.answer.revision };
    await refused("edit_work_item", { ...seen, targetDate: "2031-01-01" }, /targetDate belongs to an objective, and this is a project/);
    await refused("edit_work_item", { ...seen, clear: ["reviewDate"] }, /reviewDate belongs to an objective/);
    await refused("edit_work_item", { ...seen, status: "achieved" }, /A project can't have the status achieved/);
    await refused("edit_work_item", { ...seen, forecastEndDate: "2031-02-30" }, /real date/);
    await refused("edit_work_item", { ...seen, baselineEndDate: "2031-02-20" }, /Unrecognized key/);
    await refused("edit_work_item", { id: created.id, revision: created.revision, name: "Late" }, /has changed since you read it/);
    await refused("create_work_item", { type: "project", name: "x", rationale: "y" }, /rationale belongs to an objective/);
    await refused("create_work_item", { type: "project", name: "x", objectiveIds: [created.id] }, /belongs to the project/);
    await refused("create_work_item", { type: "project", name: "x", objectiveIds: [objective, objective] }, /more than once/);
  });
});

describe("how work is going", () => {
  it("ratings, values and approaches are added, and the earlier ones stay", async () => {
    const { act, idOf, revision, refused, added } = changing();
    const project = idOf(`SELECT id FROM work_item WHERE kind = 'project' AND ${LIVE} LIMIT 1`);
    const objective = idOf(`SELECT w.id FROM work_item w JOIN criterion_measurement m ON 1 JOIN success_criterion c ON c.id = m.criterion_id AND c.objective_id = w.id JOIN project_objective p ON p.objective_id = w.id WHERE w.archived_at IS NULL AND w.status = 'active' LIMIT 1`);
    const linked = idOf(`SELECT project_id FROM project_objective WHERE objective_id = '${objective}' LIMIT 1`);
    const stranger = idOf(`SELECT id FROM work_item WHERE kind = 'project' AND id NOT IN (SELECT project_id FROM project_objective WHERE objective_id = '${objective}') LIMIT 1`);
    const criterion = idOf(`SELECT c.id FROM success_criterion c JOIN criterion_measurement m ON m.criterion_id = c.id WHERE c.objective_id = '${objective}' LIMIT 1`);
    const on = (kind: "objective" | "project", id: string) => ({ id, revision: revision(kind, id) });

    const health = await act("record_progress", { action: "set_rating", ...on("project", project), rating: "off_track", note: "Supplier failed" });
    expect(health.changes).toMatchObject([{ added: "progress_signal", rating: "off_track", note: "Supplier failed", signal_on: TODAY }]);
    expect(health.answer.health.after).toEqual({ rating: "Off track", setOn: TODAY, note: "Supplier failed" });
    await refused("record_progress", { action: "set_rating", ...on("project", project), rating: "off_track", note: "Supplier failed" }, /already the latest rating/);
    const old = await act("record_progress", { action: "set_rating", ...on("project", project), rating: "on_track", note: "How it was", on: "2026-01-05" });
    expect(old.answer.health.after.rating).toBe("Off track");
    expect(old.answer.note).toMatch(/later date/);

    const value = await act("record_progress", { action: "record_value", ...on("objective", objective), criterionId: criterion, value: 41.25, note: "Third run" });
    expect(value.changes).toMatchObject([{ added: "criterion_measurement", criterion_id: criterion, value: 41.25, measured_on: TODAY, note: "Third run" }]);
    expect(value.answer.latestValue.after.on).toBe(TODAY);
    await refused("record_progress", { action: "record_value", ...on("objective", objective), criterionId: criterion, value: 41.25 }, /already has the value/);

    const approach = await act("record_progress", { action: "add_approach", ...on("objective", objective), statement: "A shorter primer", projectIds: [linked] });
    expect(approach.changes.map((change) => change.added)).toEqual(expect.arrayContaining(["hypothesis"]));
    expect(approach.answer.approach).toMatchObject({ statement: "A shorter primer", status: "Open", testedByProjects: [{ id: linked }] });
    await refused("record_progress", { action: "add_approach", ...on("objective", objective), statement: " a shorter PRIMER " }, /already has that approach/);
    await refused("record_progress", { action: "add_approach", ...on("objective", objective), statement: "New", projectIds: [stranger] }, /isn't linked to this objective/);
    const status = await act("record_progress", { action: "set_approach_status", ...on("objective", objective), approachId: approach.answer.approach.id, status: "refuted", reason: "No binding" });
    expect(status.changes).toEqual([{ changed: "hypothesis", id: approach.answer.approach.id, status: "refuted", status_reason: "No binding" }]);
    expect(added()).toHaveLength(5);

    await refused("record_progress", { action: "set_rating", ...on("project", project), rating: "low", note: "x" }, /health is one of on_track/);
    await refused("record_progress", { action: "set_rating", ...on("objective", objective), rating: "on_track", note: "x" }, /confidence is one of/);
    await refused("record_progress", { action: "set_rating", ...on("project", project), rating: "at_risk" }, /set_rating needs note/);
    await refused("record_progress", { action: "set_rating", ...on("project", project), rating: "at_risk", note: "x", on: "2026-13-01" }, /real date/);
    await refused("record_progress", { action: "set_rating", ...on("project", project), rating: "at_risk", note: "x", value: 3 }, /doesn't take value/);
    await refused("record_progress", { action: "add_approach", ...on("project", project), statement: "x" }, /only objectives have/);
    await refused("record_progress", { action: "record_value", ...on("objective", objective), criterionId: "nope", value: 1 }, /no current success criterion/);
    await refused("record_progress", { action: "set_approach_status", ...on("objective", objective), approachId: approach.answer.approach.id, status: "refuted", reason: "No binding" }, /already has this status/);
  });
});

describe("milestones", () => {
  it("are added, moved, renamed and finished, each with its own history, and never touch anything else", async () => {
    const { act, idOf, added, refused, agent } = changing();
    const project = idOf(`SELECT id FROM work_item WHERE kind = 'project' AND ${LIVE} LIMIT 1`);
    const { answer: created, changes } = await act("save_milestone", { workItemId: project, name: "First batch", forecastDate: "2031-03-01" });
    expect(changes).toMatchObject([{ added: "milestone", work_item_id: project, name: "First batch", baseline_date: null, forecast_date: "2031-03-01", status: "not_started" }]);
    await refused("save_milestone", { workItemId: project, name: "first BATCH", forecastDate: "2031-04-01" }, /already a milestone on this work called/);

    const moved = await act("save_milestone", { id: created.id, revision: created.revision, forecastDate: "2031-04-15", name: "First full batch", status: "in_progress", reason: "Column on back order" });
    expect(moved.changes).toEqual([{ changed: "milestone", id: created.id, name: "First full batch", status: "in_progress", forecast_date: "2031-04-15" }]);
    expect(moved.answer.changed).toContainEqual({ field: "forecastDate", before: "2031-03-01", after: "2031-04-15" });
    expect(added().filter((summary) => summary.includes("Column on back order"))).toHaveLength(2);
    const seen = { id: created.id, revision: moved.answer.revision };
    await refused("save_milestone", { ...seen, forecastDate: "2031-05-01" }, /reason is required/i);
    // The status alone would be fine. The bad date takes both down.
    await refused("save_milestone", { ...seen, status: "blocked", forecastDate: "2031-05-32", reason: "x" }, /real date/);
    await refused("save_milestone", { ...seen, status: "blocked", completedOn: TODAY, reason: "x" }, /can't have another status/);
    await refused("save_milestone", { ...seen, status: "completed", reason: "x" }, /Invalid option/);
    await refused("save_milestone", { ...seen, workItemId: project }, /only for a new milestone/);

    const finished = await act("save_milestone", { ...seen, completedOn: TODAY, reason: "Done early" });
    expect(finished.changes).toEqual([{ changed: "milestone", id: created.id, status: "completed", actual_date: TODAY }]);
    expect(finished.answer.note).toMatch(/keeps a reason only for/);
    await refused("save_milestone", { id: created.id, revision: finished.answer.revision, forecastDate: "2031-09-01", reason: "x" }, /was completed on/);
    const reopened = await act("save_milestone", { id: created.id, revision: finished.answer.revision, status: "in_progress", forecastDate: "2031-09-01", reason: "One failed" });
    expect(reopened.changes).toMatchObject([{ changed: "milestone", id: created.id, status: "in_progress", forecast_date: "2031-09-01" }]);
    await refused("save_milestone", { id: idOf("SELECT id FROM gate LIMIT 1"), revision: "x", name: "x" }, /belongs to the gate/);
    expect((await agent.read("get_milestone_or_gate", { id: created.id })).revision).toBe(reopened.answer.revision);
  });
});

describe("risks", () => {
  it("are added, changed, closed after a preview, and reopened", async () => {
    const { act, idOf, refused, revision, sqlite } = changing();
    const project = idOf(`SELECT id FROM work_item WHERE kind = 'project' AND ${LIVE} LIMIT 1`);
    const { answer: created, changes } = await act("save_risk", { workItemId: project, description: "Key reagent runs out", probability: 4 });
    expect(changes).toMatchObject([{ added: "risk", work_item_id: project, probability: 4, impact: 3, status: "open", owner_id: null }]);
    expect(created.startingValuesUsedFor).toEqual(["impact", "owner", "mitigation", "reviewDate"]);
    const edited = await act("save_risk", { id: created.id, revision: created.revision, impact: 5, mitigation: "Second supplier" });
    expect(edited.changes).toEqual([{ changed: "risk", id: created.id, impact: 5, mitigation: "Second supplier" }]);
    await refused("save_risk", { id: created.id, revision: edited.answer.revision, probability: 6 }, /Too big/);
    await refused("save_risk", { id: created.id, revision: edited.answer.revision, status: "closed" }, /Invalid option/);
    await refused("save_risk", { workItemId: project, description: " " }, /A description is required/);

    const seen = { id: created.id, revision: edited.answer.revision };
    await refused("preview_record", { action: "close_risk", ...seen }, /close_risk needs reason/);
    await refused("preview_record", { action: "close_risk", ...seen, reason: "x", rationale: "y" }, /doesn't take rationale/);
    const shown = await act("preview_record", { action: "close_risk", ...seen, reason: "Stock secured" });
    expect(shown.changes).toEqual([]);
    expect(shown.answer).toMatchObject({ saved: false, status: { before: "Open", after: "Closed" } });
    const closed = await act("confirm_change", { confirmation: shown.answer.confirmation });
    expect(closed.changes).toEqual([{ changed: "risk", id: created.id, status: "closed" }]);
    await refused("preview_record", { action: "close_risk", id: created.id, revision: closed.answer.revision, reason: "Again" }, /already closed/);
    expect((await act("save_risk", { id: created.id, revision: closed.answer.revision, status: "open" })).changes).toEqual([{ changed: "risk", id: created.id, status: "open" }]);

    sqlite.prepare("UPDATE work_item SET archived_at = '2026-01-01T00:00:00.000Z' WHERE id = ?").run(project);
    await refused("save_risk", { id: created.id, revision: revision("risk", created.id), impact: 1 }, /belongs to is archived/);
    await refused("save_risk", { workItemId: project, description: "New" }, /is archived/);
  });
});

describe("evidence", () => {
  it("is added to work, milestones and approaches, corrected, but not put on a gate", async () => {
    const { act, idOf, refused } = changing();
    const approach = idOf("SELECT h.id FROM hypothesis h JOIN work_item w ON w.id = h.objective_id WHERE w.archived_at IS NULL LIMIT 1");
    const milestone = idOf("SELECT id FROM milestone WHERE archived_at IS NULL LIMIT 1");
    const { answer: created, changes } = await act("save_evidence", { supportsId: approach, title: "Run 14", kind: "file", location: "S:\\lab\\run14.xlsx" });
    expect(changes).toMatchObject([{ added: "evidence", title: "Run 14", kind: "file", uri: "S:\\lab\\run14.xlsx", recorded_on: TODAY }, { added: "evidence_link", hypothesis_id: approach }]);
    expect((await act("save_evidence", { supportsId: milestone, title: "Run 14" })).changes).toMatchObject([{ added: "evidence" }, { added: "evidence_link", milestone_id: milestone }]);
    const edited = await act("save_evidence", { id: created.id, revision: created.revision, summary: "Yield held", clear: ["location"], kind: "summary" });
    expect(edited.changes).toMatchObject([{ changed: "evidence", id: created.id, summary: "Yield held", kind: "summary" }]);
    expect(edited.answer.changed).toContainEqual({ field: "location", before: "S:\\lab\\run14.xlsx", after: null });
    await refused("save_evidence", { supportsId: idOf("SELECT id FROM gate WHERE archived_at IS NULL LIMIT 1"), title: "x" }, /locks its acceptance criteria/);
    await refused("save_evidence", { supportsId: "nope", title: "x" }, /There is no objective, project, milestone or gate with that id/);
    await refused("save_evidence", { id: created.id, revision: edited.answer.revision, recordedOn: "yesterday" }, /real date/);
    await refused("save_evidence", { id: created.id, revision: edited.answer.revision, supportsId: milestone }, /only for new evidence/);
  });
});

describe("links", () => {
  it("projects and objectives, and what waits for what, each way and back", async () => {
    const { act, idOf, refused, sqlite } = changing();
    const pair = sqlite.prepare<[], { p: string; o: string }>(`SELECT p.id AS p, o.id AS o FROM work_item p, work_item o WHERE p.kind = 'project' AND o.kind = 'objective' AND p.archived_at IS NULL AND o.archived_at IS NULL AND NOT EXISTS (SELECT 1 FROM project_objective WHERE project_id = p.id AND objective_id = o.id) LIMIT 1`).get();
    const ends = { projectId: pair?.p, objectiveId: pair?.o };
    expect((await act("link_items", { action: "link_project", ...ends })).changes).toMatchObject([{ added: "project_objective", project_id: pair?.p, objective_id: pair?.o }]);
    await refused("link_items", { action: "link_project", ...ends }, /already linked/);
    expect((await act("link_items", { action: "unlink_project", ...ends })).changes).toMatchObject([{ removed: "project_objective" }]);
    await refused("link_items", { action: "unlink_project", ...ends }, /isn't linked/);
    await refused("link_items", { action: "link_project", projectId: pair?.o, objectiveId: pair?.p }, /There is no project with that id/);

    const free = (after = "") => idOf(`SELECT id FROM milestone WHERE archived_at IS NULL AND id > '${after}' AND id NOT IN (SELECT coalesce(blocked_milestone_id, '') FROM dependency) AND id NOT IN (SELECT coalesce(blocker_milestone_id, '') FROM dependency) AND work_item_id IN (SELECT id FROM work_item WHERE archived_at IS NULL) ORDER BY id LIMIT 1`);
    const [first, second] = [free(), free(free())];
    const added = await act("link_items", { action: "add_dependency", waitingId: first, waitsForId: second, note: "Needs its samples" });
    expect(added.changes).toMatchObject([{ added: "dependency", id: added.answer.dependencyId, type: "requires_completion", blocked_milestone_id: first, blocker_milestone_id: second, note: "Needs its samples" }]);
    await refused("link_items", { action: "add_dependency", waitingId: first, waitsForId: second }, /already/i);
    await refused("link_items", { action: "add_dependency", waitingId: second, waitsForId: first }, /loop|circle|each other/i);
    await refused("link_items", { action: "add_dependency", waitingId: first, waitsForId: first }, /itself/i);
    await refused("link_items", { action: "add_dependency", waitingId: first }, /needs waitsForId/);
    const removed = await act("link_items", { action: "remove_dependency", dependencyId: added.answer.dependencyId });
    expect(removed.changes).toMatchObject([{ changed: "dependency", id: added.answer.dependencyId, archived_at: expect.any(String) }]);
    await refused("link_items", { action: "remove_dependency", dependencyId: added.answer.dependencyId }, /already removed/);
    await refused("link_items", { action: "remove_dependency", dependencyId: "nope" }, /no dependency with that id/);
  });
});
