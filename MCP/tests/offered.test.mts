// The app enforces some rules only by not showing a button. This runs its real pages on every record of an awkward
// workspace, and checks that the tools reach an action exactly when a page offers it for that record.
import { describe, expect, it, vi } from "vitest";
import { listPeopleOptions } from "@/server/queries/details";
import { checkOwner } from "../src/records.mts";
import { propsOf, type Form } from "./app-forms.mts";
import { idsOf, type Loose } from "./app-side.mts";
import { having, setUp, tally } from "./offered.mts";

vi.mock("@/app/objectives/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/projects/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/milestones/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/gates/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/people/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/risks-decisions/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));
vi.mock("@/app/timeline/actions", async (original) => (await import("./app-forms.mts")).noted(await original<object>(), { thenStop: true }));

describe("a tool changes a record exactly when a page offers to", () => {
  it("objectives and projects", async () => {
    const { forms, reaches, rows, revision, db } = setUp();
    const { agrees, sawBoth } = tally();
    const owners = idsOf(listPeopleOptions(db)).sort();
    for (const { id, name, kind } of rows<{ id: string; name: string; kind: "objective" | "project" }>("SELECT id, name, kind FROM work_item")) {
      const offered = await forms(`${kind}s/[id]`, id);
      const seen = { id, revision: revision(kind, id) };
      const check = async (action: string, tool: string, input: object, values: Record<string, string> = { id }) => agrees(action, name, await reaches(action, tool, { ...seen, ...input }), having(offered, action, values).length > 0);

      await check(kind === "objective" ? "updateObjective" : "updateProject", "edit_work_item", { name: "Another name" });
      await check("archiveWorkItem", "archive_item", { action: "archive", reason: "Why" });
      await check("unarchiveWorkItem", "archive_item", { action: "bring_back" });
      await check(kind === "objective" ? "recordConfidence" : "recordHealth", "record_progress", { action: "set_rating", rating: kind === "objective" ? "low" : "at_risk", note: "A new note" });
      agrees("createMilestone", name, await reaches("createMilestone", "save_milestone", { workItemId: id, name: "New" }), having(offered, "createMilestone", { workItemId: id }).length > 0);
      agrees("addEvidence", name, await reaches("addEvidence", "save_evidence", { supportsId: id, title: "New" }), having(offered, "addEvidence", { targetKind: "workItemId", targetId: id }).length > 0);
      if (kind === "objective") {
        await check("reviseObjective", "preview_record", { action: "revise_objective", rationale: "New" });
        await check("addHypothesis", "record_progress", { action: "add_approach", statement: "New" });
        const measurable = having(offered, "recordMeasurement", { id }).flatMap((form) => form.fields.criterionId?.options ?? []);
        for (const criterion of rows<{ id: string }>("SELECT id FROM success_criterion")) {
          agrees("recordMeasurement", `${name}, ${criterion.id}`, await reaches("recordMeasurement", "record_progress", { ...seen, action: "record_value", criterionId: criterion.id, value: 1.2345 }), measurable.includes(criterion.id));
        }
        for (const approach of rows<{ id: string; objective_id: string }>("SELECT id, objective_id FROM hypothesis")) {
          agrees("setHypothesisStatus", `${name}, ${approach.id}`, await reaches("setHypothesisStatus", "record_progress", { ...seen, action: "set_approach_status", approachId: approach.id, status: "refuted", reason: "New" }), having(offered, "setHypothesisStatus", { hypothesisId: approach.id }).length > 0);
          if (approach.objective_id === id) agrees("addEvidence to an approach", approach.id, await reaches("addEvidence", "save_evidence", { supportsId: approach.id, title: "New" }), having(offered, "addEvidence", { targetId: approach.id }).length > 0);
        }
      }
      for (const form of [...having(offered, "updateObjective"), ...having(offered, "updateProject"), ...having(offered, "createMilestone")]) expect(form.fields.ownerId?.options?.slice().sort()).toEqual(owners);
    }
    sawBoth();
    const allowed = rows("SELECT id, name FROM person").filter(({ id }) => {
      try {
        checkOwner(db, id);
        return true;
      } catch {
        return false;
      }
    });
    expect(idsOf(allowed).sort()).toEqual(owners);
  });

  it("milestones", async () => {
    const { forms, reaches, rows, revision } = setUp();
    const { agrees, sawBoth } = tally();
    for (const { id, name, status } of rows<{ id: string; name: string; status: string }>("SELECT id, name, status FROM milestone")) {
      const offered = await forms("milestones/[id]", id);
      const seen = { id, revision: revision("milestone", id) };
      for (const [action, tool, input] of [
        ["updateMilestone", "save_milestone", { name: "Another name" }],
        ["moveMilestoneForecast", "save_milestone", { forecastDate: "2031-01-02", reason: "Why" }],
        ["completeMilestone", "save_milestone", { completedOn: "2026-01-02" }],
        ["setMilestoneStatus", "save_milestone", { status: status === "blocked" ? "in_progress" : "blocked", reason: "Why" }],
        ["archiveMilestone", "archive_item", { action: "archive", reason: "Why" }],
        ["unarchiveMilestone", "archive_item", { action: "bring_back" }],
      ] as const) {
        agrees(action, name, await reaches(action, tool, { ...seen, ...input }), having(offered, action, { id }).length > 0);
      }
      agrees("addEvidence", name, await reaches("addEvidence", "save_evidence", { supportsId: id, title: "New" }), having(offered, "addEvidence", { targetKind: "milestoneId", targetId: id }).length > 0);
    }
    sawBoth();
  });

  it("risks and evidence", async () => {
    const { forms, reaches, rows, revision } = setUp();
    const { agrees, sawBoth } = tally();
    const onRisks = await forms("risks-decisions", null);
    for (const { id, name, status } of rows<{ id: string; name: string; status: string }>("SELECT id, description AS name, status FROM risk")) {
      const seen = { id, revision: revision("risk", id) };
      agrees("updateRisk", name, await reaches("updateRisk", "save_risk", { ...seen, mitigation: "New" }), having(onRisks, "updateRisk", { id }).length > 0);
      agrees("closeRisk", `${name}, ${status}`, await reaches("closeRisk", "preview_record", { ...seen, action: "close_risk", reason: "Why" }), having(onRisks, "closeRisk", { id }).length > 0 || (status === "closed" && having(onRisks, "updateRisk", { id }).length > 0));
      agrees("archiveRisk", name, await reaches("archiveRisk", "archive_item", { ...seen, action: "archive", reason: "Why" }), having(onRisks, "archiveRisk", { id }).length > 0);
      agrees("unarchiveRisk", name, await reaches("unarchiveRisk", "archive_item", { ...seen, action: "bring_back" }), having(onRisks, "unarchiveRisk", { id }).length > 0);
    }
    const canHaveRisks = having(onRisks, "createRisk")[0]?.fields.workItemId?.options ?? [];
    for (const { id, name } of rows("SELECT id, name FROM work_item")) agrees("createRisk", name, await reaches("createRisk", "save_risk", { workItemId: id, description: "New" }), canHaveRisks.includes(id));

    const onEvidence = await forms("risks-decisions", null, { tab: "evidence", archived: "1" });
    for (const { id, name } of rows("SELECT id, title AS name FROM evidence")) {
      const seen = { id, revision: revision("evidence", id) };
      agrees("updateEvidence", name, await reaches("updateEvidence", "save_evidence", { ...seen, summary: "New" }), having(onEvidence, "updateEvidence", { id }).length > 0);
      agrees("archiveEvidence", name, await reaches("archiveEvidence", "archive_item", { ...seen, action: "archive", reason: "Why" }), having(onEvidence, "archiveEvidence", { id }).length > 0);
      agrees("unarchiveEvidence", name, await reaches("unarchiveEvidence", "archive_item", { ...seen, action: "bring_back" }), having(onEvidence, "unarchiveEvidence", { id }).length > 0);
    }
    sawBoth();
  });

  it("links between projects and objectives, and dependencies", async () => {
    const { forms, page, onPage, reaches, rows } = setUp();
    const { agrees, sawBoth } = tally();
    const objectives = rows("SELECT id, name FROM work_item WHERE kind = 'objective'");
    const projects = rows("SELECT id, name FROM work_item WHERE kind = 'project'");
    const milestones = rows("SELECT id, name FROM milestone");
    const pages: Form[] = [];
    for (const { id } of objectives) pages.push(...(await forms("objectives/[id]", id)));
    for (const { id } of projects) pages.push(...(await forms("projects/[id]", id)));
    for (const { id } of milestones) pages.push(...(await forms("milestones/[id]", id)));

    const offers = (form: Form, name: string, value: string) => form.fields[name]?.starts === value || form.fields[name]?.options?.includes(value) === true;
    for (const project of projects) {
      for (const objective of objectives) {
        for (const [action, name] of [["linkProject", "link_project"], ["unlinkProject", "unlink_project"]] as const) {
          const isOffered = having(pages, action).some((form) => offers(form, "projectId", project.id) && offers(form, "objectiveId", objective.id));
          agrees(action, `${project.name} and ${objective.name}`, await reaches(action, "link_items", { action: name, projectId: project.id, objectiveId: objective.id }), isOffered);
        }
      }
    }

    // The matrix offers any two of the items it lists, and any milestone of theirs it can place on a date.
    const matrix = await onPage(async () => propsOf(await page("timeline", null, { view: "matrix" }), "DependencyMatrix"));
    const onMatrix = new Set(matrix.rows.flatMap((row: Loose) => [row.id, ...row.markers.filter((marker: Loose) => marker.kind === "milestone").map((marker: Loose) => marker.id)]));

    // Every pair would be thousands, so this takes some of each: archived, on archived work, stopped, and ordinary.
    const named = (list: { id: string; name: string }[], names: RegExp) => list.filter((row) => names.test(row.name));
    const ends = [...named(objectives, /Archived|Achieved/), ...objectives.slice(0, 2), ...named(projects, /Archived|Stopped/), projects[0], ...named(milestones, /Archived|on archived|Never/), milestones[0]].filter((row) => row !== undefined);
    const value = (id: string) => (milestones.some((row) => row.id === id) ? `milestone:${id}` : `workItem:${id}`);
    for (const waiting of ends) {
      for (const waitsFor of ends) {
        if (waiting === waitsFor) continue;
        const between = (one: string, other: string) => having(pages, "addDependency").some((form) => form.fields.self?.starts === value(one) && form.fields.other?.options?.includes(value(other)));
        agrees("addDependency", `${waiting.name} waits for ${waitsFor.name}`, await reaches("addDependency", "link_items", { action: "add_dependency", waitingId: waiting.id, waitsForId: waitsFor.id }), between(waiting.id, waitsFor.id) || between(waitsFor.id, waiting.id) || [waiting, waitsFor].every(({ id }) => onMatrix.has(id)));
      }
    }
    const dependencies = rows<{ id: string; one: string; other: string }>("SELECT id, coalesce(blocked_work_item_id, blocked_milestone_id) AS one, coalesce(blocker_work_item_id, blocker_milestone_id) AS other FROM dependency");
    for (const { id, one, other } of dependencies) {
      agrees("removeDependency", id, await reaches("removeDependency", "link_items", { action: "remove_dependency", dependencyId: id }), having(pages, "removeDependency", { id }).length > 0 || (onMatrix.has(one) && onMatrix.has(other)));
    }
    sawBoth();
  });
});
