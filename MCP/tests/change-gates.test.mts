// Decision gates and committed dates: what each change does to the database, and what is refused.
import { describe, expect, it } from "vitest";
import { addDays, localCalendarDate } from "@/domain/calendar-date";
import { changing, type Answer } from "./helpers.mts";

const TODAY = localCalendarDate(new Date());
const day = (offset: number) => addDays(TODAY, offset);

function setUp(template: "demo" | "awkward" = "demo", options: Parameters<typeof changing>[1] = {}) {
  const all = changing(template, options);
  const { act, agent, revision, idOf } = all;
  const project = idOf("SELECT id FROM work_item WHERE kind = 'project' AND archived_at IS NULL AND status = 'active' AND id IN (SELECT work_item_id FROM milestone WHERE archived_at IS NULL) ORDER BY id LIMIT 1");
  /** Previews a change, shows that nothing was saved yet, then saves it. */
  const twoSteps = async (tool: string, input: Record<string, unknown>): Promise<{ shown: Answer; saved: Answer; changes: Record<string, unknown>[] }> => {
    const { answer: shown, changes: early } = await act(tool, input);
    expect(early).toEqual([]);
    expect(shown.saved).toBe(false);
    const { answer: saved, changes } = await act("confirm_change", { confirmation: shown.confirmation });
    expect(saved.saved).toBe(true);
    return { shown, saved, changes };
  };
  const newGate = async (input: object = {}): Promise<Answer> => agent.act("save_gate", { workItemId: project, name: "New gate", ...input });
  const gate = (id: string, input: object) => ({ id, revision: revision("gate", id), ...input });
  const step = (id: string, input: object) => twoSteps("preview_gate_change", gate(id, input));
  const refusedStep = (id: string, input: object, message: RegExp) => all.refused("preview_gate_change", gate(id, input), message);
  return { ...all, project, twoSteps, newGate, gate, step, refusedStep };
}

const GO = { action: "record_decision", outcome: "go", rationale: "The assay works", decidedBy: "not_recorded", date: TODAY };

describe("a gate", () => {
  it("is added without a date, and changed a field at a time", async () => {
    const { act, refused, project, idOf, gate, sqlite } = setUp();
    const owner = idOf("SELECT id FROM person WHERE archived_at IS NULL LIMIT 1");
    const input = { workItemId: project, name: "Scale-up decision", decisionOwnerId: owner, scientificQuestion: "Does it scale?", acceptanceCriteria: ["Yield above 80%", "Two clean runs"] };
    const { answer, changes } = await act("save_gate", input);
    expect(changes.map((change) => change.added).sort()).toEqual(["gate", "gate_criterion", "gate_criterion"]);
    expect(changes.find((change) => change.added === "gate")).toMatchObject({ work_item_id: project, decision_owner_id: owner, baseline_date: null, forecast_date: null, criteria_locked_at: null, scientific_question: "Does it scale?" });
    expect(answer).toMatchObject({ created: true, acceptanceCriteria: ["Yield above 80%", "Two clean runs"], startingValuesUsedFor: ["originalHypothesis", "evidenceRequired", "keyUncertainties"] });
    expect((await act("save_gate", input)).answer.created).toBe(false);

    const { id } = answer;
    const edited = await act("save_gate", gate(id, { evidenceRequired: "Two runs", clear: ["decisionOwnerId"] }));
    expect(edited.changes.filter((change) => change.changed === "gate")).toEqual([{ changed: "gate", id, evidence_required: "Two runs", decision_owner_id: null }]);
    const moved = await act("save_gate", gate(id, { forecastDate: day(40), reason: "Late samples" }));
    expect(moved.changes.filter((change) => change.changed)).toEqual([{ changed: "gate", id, forecast_date: day(40) }]);
    expect(moved.answer.addedToHistory).toEqual([expect.stringMatching(/^Decision date for "Scale-up decision" moved from no date .*: Late samples$/)]);

    const [milestone, other] = sqlite.prepare<unknown[], string>("SELECT id FROM milestone WHERE work_item_id = ? AND archived_at IS NULL ORDER BY id").pluck().all(project);
    const linked = await act("save_gate", gate(id, { addMilestoneIds: [milestone] }));
    expect(linked.changes.filter((change) => change.added === "milestone_gate")).toMatchObject([{ milestone_id: milestone, gate_id: id }]);
    if (other !== undefined) {
      await act("save_gate", gate(id, { addMilestoneIds: [other] }));
      expect(sqlite.prepare("SELECT count(*) FROM milestone_gate WHERE gate_id = ?").pluck().get(id)).toBe(2);
    }
    await act("save_gate", gate(id, { removeMilestoneIds: [milestone] }));
    expect(sqlite.prepare("SELECT count(*) FROM milestone_gate WHERE gate_id = ? AND milestone_id = ?").pluck().get(id, milestone)).toBe(0);

    const foreign = idOf(`SELECT id FROM milestone WHERE work_item_id <> '${project}' LIMIT 1`);
    await refused("save_gate", gate(id, { addMilestoneIds: [foreign] }), /isn't a current milestone of the same work/);
    await refused("save_gate", gate(id, { forecastDate: day(50) }), /reason is required/i);
    await refused("save_gate", gate(id, { forecastDate: "2027-02-30", reason: "x" }), /real date/);
    await refused("save_gate", gate(id, { acceptanceCriteria: ["x"] }), /preview_gate_change/);
    await refused("save_gate", { workItemId: project, name: "x", acceptanceCriteria: ["one\ntwo"] }, /one line/);
    await refused("save_gate", { workItemId: project, name: "x", forecastDate: TODAY }, /only for a gate that exists/);
    await refused("save_gate", { workItemId: project, name: "x", approachIds: [idOf("SELECT id FROM hypothesis LIMIT 1")] }, /isn't an approach of this work/);
  });

  it("keeps the link to a milestone archived since, when another is added", async () => {
    const { act, agent, newGate, gate, project, refused, revision, sqlite } = setUp();
    const { id } = await newGate();
    const one = await agent.act("save_milestone", { workItemId: project, name: "First" });
    const two = await agent.act("save_milestone", { workItemId: project, name: "Second" });
    await agent.act("save_gate", gate(id, { addMilestoneIds: [one.id] }));
    await agent.act("archive_item", { id: one.id, revision: revision("milestone", one.id), action: "archive", reason: "Why" });
    await act("save_gate", gate(id, { addMilestoneIds: [two.id] }));
    expect(sqlite.prepare("SELECT milestone_id FROM milestone_gate WHERE gate_id = ? ORDER BY milestone_id").pluck().all(id)).toEqual([one.id, two.id].sort());
    // It isn't offered as one to link, because the app wouldn't link it afresh.
    await refused("save_gate", gate(id, { addMilestoneIds: ["nope"] }), /^(?!.*"First").*"Second"/);
  });

  it("gets a decision, which stays for good and changes nothing else", async () => {
    const { newGate, step, refusedStep, refused, gate, idOf, sqlite } = setUp();
    const person = idOf("SELECT id FROM person WHERE archived_at IS NULL LIMIT 1");
    const { id } = await newGate({ decisionOwnerId: person });
    // The app's form suggests the gate's owner as the one who decided. Here that has to be said.
    await refusedStep(id, { ...GO, decidedBy: undefined }, /needs decidedBy/);
    await refusedStep(id, { ...GO, rationale: undefined }, /needs rationale/);
    await refusedStep(id, { ...GO, date: undefined }, /needs date/);
    await refusedStep(id, { ...GO, decidedBy: "someone" }, /There is no person/);
    await refusedStep(id, { ...GO, conditions: ["x"] }, /Only a CONDITIONAL GO/);
    await refusedStep(id, { ...GO, outcome: "conditional_go" }, /needs at least one condition/);
    await refusedStep(id, { ...GO, outcome: "conditional_go", conditions: ["a\nb"] }, /one line/);

    const { shown, changes } = await step(id, { ...GO, outcome: "conditional_go", conditions: ["Find a second supplier", "Repeat run 4"], resourcesAuthorised: "Two people", nextReviewDate: day(30) });
    expect(shown).toMatchObject({ decision: { outcome: "CONDITIONAL GO", decidedBy: "Not recorded" }, standing: { before: { status: "Awaiting a decision" }, after: { status: "Decided" } }, criteriaNotLocked: expect.any(String) });
    expect(changes).toHaveLength(3);
    expect(changes).toEqual(expect.arrayContaining([expect.objectContaining({ added: "gate_decision", gate_id: id, outcome: "conditional_go", decided_by_id: null, decided_on: TODAY, resources_authorised: "Two people", next_review_date: day(30), supersedes_id: null }), expect.objectContaining({ added: "gate_condition", description: "Find a second supplier", status: "open" }), expect.objectContaining({ added: "gate_condition", description: "Repeat run 4", status: "open" })]));
    await refused("save_gate", gate(id, { forecastDate: day(3), reason: "x" }), /was decided on/);

    // Settling one of its conditions.
    const conditionId = idOf(`SELECT c.id FROM gate_condition c WHERE description = 'Repeat run 4'`);
    const settled = await step(id, { action: "resolve_condition", conditionId, result: "met", date: TODAY, note: "Clean" });
    expect(settled.changes).toEqual([{ changed: "gate_condition", id: conditionId, status: "met", resolved_on: TODAY, resolution_note: "Clean" }]);
    expect(settled.shown.stillOpen).toEqual(["Find a second supplier"]);
    await refusedStep(id, { action: "resolve_condition", conditionId, result: "waived", date: TODAY }, /no open condition/);

    // Correcting the decision.
    const decisionId = idOf(`SELECT id FROM gate_decision WHERE gate_id = '${id}'`);
    await refusedStep(id, { action: "correct_decision", decisionId, reason: "Typo" }, /Nothing in the correction differs/);
    await refusedStep(id, { action: "correct_decision", decisionId, rationale: "Better", reason: "Typo" }, /has to state its conditions again.*Find a second supplier.*Repeat run 4/);
    await refusedStep(id, { action: "correct_decision", decisionId, outcome: "go" }, /needs reason/);
    const corrected = await step(id, { action: "correct_decision", decisionId, outcome: "go", decidedBy: person, clear: ["nextReviewDate"], reason: "It was a plain GO" });
    expect(corrected.changes).toMatchObject([{ added: "gate_decision", outcome: "go", rationale: "The assay works", resources_authorised: "Two people", next_review_date: null, decided_by_id: person, decided_on: TODAY, supersedes_id: decisionId, correction_reason: "It was a plain GO" }]);
    await refusedStep(id, { action: "correct_decision", decisionId, outcome: "defer", reason: "x" }, /already been corrected/);
    expect(sqlite.prepare("SELECT count(*) FROM gate_decision WHERE gate_id = ?").pluck().get(id)).toBe(2);
  });

  it("keeps who decided when a record is corrected, even once that person has been archived", async () => {
    const { agent, newGate, step, refusedStep, sqlite, revision } = setUp();
    const { id } = await newGate();
    const { id: decidedBy } = await agent.act("save_person", { name: "Leaving Soon" });
    await step(id, { ...GO, decidedBy });
    await agent.act("archive_item", { id: decidedBy, revision: revision("person", decidedBy), action: "archive", reason: "Left" });
    const decisionId = sqlite.prepare("SELECT id FROM gate_decision WHERE gate_id = ?").pluck().get(id);
    const { changes, shown } = await step(id, { action: "correct_decision", decisionId, rationale: "The assay works twice", reason: "Clearer" });
    expect(changes).toMatchObject([{ added: "gate_decision", outcome: "go", decided_by_id: decidedBy, supersedes_id: decisionId }]);
    expect(shown.correction.decidedBy).toBe("Leaving Soon");
    const elsewhere = sqlite.prepare("SELECT id FROM gate_decision WHERE gate_id <> ? LIMIT 1").pluck().get(id);
    await refusedStep(id, { action: "correct_decision", decisionId: elsewhere, outcome: "defer", reason: "x" }, /has no decision with that id/);
  });

  it("locks its criteria once, by itself or with the first evidence, and what's on record can't be edited", async () => {
    const { newGate, step, refusedStep, refused, gate, sqlite } = setUp();
    const { id } = await newGate({ acceptanceCriteria: ["Yield above 80%"] });
    const early = await step(id, { action: "add_criterion", criterion: "Two clean runs", reason: "Unneeded" });
    expect(early.shown.note).toMatch(/only for a criterion added after the lock/);
    expect(early.changes).toMatchObject([{ added: "gate_criterion", description: "Two clean runs", is_post_hoc: 0, post_hoc_reason: null }]);

    const locked = await step(id, { action: "lock_criteria" });
    expect(locked.shown.criteria).toEqual(["Yield above 80%", "Two clean runs"]);
    expect(locked.changes).toEqual([{ changed: "gate", id, criteria_locked_at: expect.any(String) }]);
    await refusedStep(id, { action: "lock_criteria" }, /already locked/);

    // An edit to a locked criterion: no tool takes one, and the refusal offers the way that exists.
    await refused("save_gate", gate(id, { acceptanceCriteria: ["Yield above 60%"] }), /preview_gate_change/);
    await refusedStep(id, { action: "add_criterion", criterion: "Yield above 60%" }, /are locked, so those on record can't be edited or removed/);
    const late = await step(id, { action: "add_criterion", criterion: "Yield above 60%", reason: "New equipment" });
    expect(late.shown).toMatchObject({ addedAfterLocking: true, reason: "New equipment" });
    expect(late.shown.permanent).toMatch(/marked for good/);
    expect(late.changes).toMatchObject([{ added: "gate_criterion", is_post_hoc: 1, post_hoc_reason: "New equipment", supersedes_id: null }]);
    expect(sqlite.prepare("SELECT description FROM gate_criterion WHERE gate_id = ? AND is_post_hoc = 0").pluck().all(id)).toEqual(["Yield above 80%", "Two clean runs"]);

    const second = await newGate({ name: "Second gate", acceptanceCriteria: ["It works"] });
    await refused("save_evidence", { supportsId: second.id, title: "Run 1" }, /first evidence locks its acceptance criteria/);
    const evidence = { title: "Run 1", kind: "file", location: "S:\\lab\\run1.xlsx", summary: "It worked" };
    const found = await step(second.id, { action: "add_evidence", evidence, date: day(-2) });
    expect(found.shown).toMatchObject({ criteriaLocked: { before: false, after: true }, criteria: ["It works"] });
    expect(found.changes).toHaveLength(3);
    expect(found.changes).toEqual(expect.arrayContaining([expect.objectContaining({ added: "evidence", title: "Run 1", uri: "S:\\lab\\run1.xlsx", recorded_on: day(-2) }), expect.objectContaining({ added: "evidence_link", gate_id: second.id }), { changed: "gate", id: second.id, criteria_locked_at: expect.any(String) }]));
    const again = await step(second.id, { action: "add_evidence", evidence, date: day(-2) });
    expect(again.shown.check).toMatch(/already has evidence with that title/);
    expect(again.shown).not.toHaveProperty("criteriaLocked");
  });

  it("releases the people on its work only after a NO-GO or PIVOT, and only from today", async () => {
    const { agent, newGate, step, refusedStep, sqlite, revision, idOf } = setUp();
    const gated = idOf("SELECT work_item_id FROM allocation a JOIN work_item w ON w.id = a.work_item_id WHERE a.scenario_id IS NULL AND w.archived_at IS NULL AND a.start_date < date('now', '-1 day') AND a.end_date IS NULL LIMIT 1");
    const { id } = await newGate({ workItemId: gated });
    await refusedStep(id, { action: "release_people" }, /not made yet/);
    await step(id, GO);
    await refusedStep(id, { action: "release_people" }, /is GO/);
    const stop = await step(id, { ...GO, outcome: "no_go", rationale: "It doesn't scale" });
    expect(stop.shown.changesNothingElse).toMatch(/release_people/);
    const person = idOf("SELECT id FROM person WHERE archived_at IS NULL ORDER BY id DESC LIMIT 1");
    await agent.act("set_capacity", { what: "allocation", personId: person, workItemId: gated, revision: revision("person", person), amount: 10, unit: "fte_percent", from: day(20), to: day(30) });
    const ahead = () => sqlite.prepare("SELECT count(*) FROM allocation WHERE work_item_id = ? AND scenario_id IS NULL AND (end_date IS NULL OR end_date >= ?)").pluck().get(gated, TODAY) as number;
    const past = () => sqlite.prepare("SELECT count(*) FROM allocation WHERE work_item_id = ? AND scenario_id IS NULL AND start_date < ?").pluck().get(gated, TODAY) as number;
    const [before, history] = [ahead(), past()];
    expect(before).toBeGreaterThan(1);
    const { shown } = await step(id, { action: "release_people" });
    expect(shown.bookedFromToday.before).toHaveLength(before);
    expect(shown.bookedFromToday.after).toEqual([]);
    expect([ahead(), past()]).toEqual([0, history]);
    await refusedStep(id, { action: "release_people" }, /Nobody is booked/);
  });
});

describe("a baseline", () => {
  it("is committed once, then changed only with a reason, for a project, milestone and gate", async () => {
    const { agent, twoSteps, refused, revision, newGate, project: work, sqlite } = setUp();
    const milestone = await agent.act("save_milestone", { workItemId: work, name: "Undated" });
    const gate = await newGate();
    for (const [kind, id] of [["milestone", milestone.id], ["gate", gate.id]] as const) {
      const on = (input: object) => ({ id, revision: revision(kind, id), ...input });
      await refused("preview_baseline", on({ action: "rebaseline", date: day(5), reason: "x" }), /isn't committed to a date yet/);
      await refused("preview_baseline", on({ action: "commit" }), /needs date/);
      await refused("preview_baseline", on({ action: "commit", date: day(5), startDate: day(1) }), /only for a project/);
      await refused("preview_baseline", on({ action: "commit", date: day(5), reason: "x" }), /keeps no reason/);
      const first = await twoSteps("preview_baseline", on({ action: "commit", date: day(30) }));
      expect(first.changes).toEqual([{ changed: kind, id, baseline_date: day(30), forecast_date: day(30) }]);
      await refused("preview_baseline", on({ action: "commit", date: day(40) }), /already committed/);
      await refused("preview_baseline", on({ action: "rebaseline", date: day(40) }), /reason is required/i);
      await refused("preview_baseline", on({ action: "rebaseline", date: day(30), reason: "x" }), /same as the current one/);
      const second = await twoSteps("preview_baseline", on({ action: "rebaseline", date: day(40), reason: "New scope" }));
      expect(second.changes).toEqual(expect.arrayContaining([{ changed: kind, id, baseline_date: day(40) }, expect.objectContaining({ added: "rebaseline", old_date: day(30), new_date: day(40), reason: "New scope" })]));
      expect(second.changes).toHaveLength(2);
      expect(second.shown.changed).toEqual([{ field: "baselineDate", before: day(30), after: day(40) }]);
    }

    const project = await agent.act("create_work_item", { type: "project", name: "Undated project" });
    const on = (input: object) => ({ id: project.id, revision: revision("project", project.id), ...input });
    await refused("preview_baseline", on({ action: "commit" }), /needs date or startDate/);
    await twoSteps("preview_baseline", on({ action: "commit", startDate: day(10) }));
    await refused("preview_baseline", on({ action: "commit", startDate: day(11), date: day(90) }), /already has a baseline start/);
    await refused("preview_baseline", on({ action: "rebaseline", startDate: day(11), reason: "x" }), /doesn't have both baseline dates/);
    await twoSteps("preview_baseline", on({ action: "commit", date: day(90) }));
    const dates = () => sqlite.prepare("SELECT baseline_start_date AS s, baseline_end_date AS e, forecast_start_date AS fs, forecast_end_date AS fe FROM project WHERE work_item_id = ?").get(project.id);
    expect(dates()).toEqual({ s: day(10), e: day(90), fs: day(10), fe: day(90) });
    // Both later than the old end, and both earlier than the old start: neither order of saving may trip over the other.
    await twoSteps("preview_baseline", on({ action: "rebaseline", startDate: day(100), date: day(200), reason: "Funding came late" }));
    const { changes } = await twoSteps("preview_baseline", on({ action: "rebaseline", startDate: day(1), date: day(9), reason: "Funding came early" }));
    expect(changes.filter((change) => change.added === "rebaseline")).toHaveLength(2);
    expect(dates()).toEqual({ s: day(1), e: day(9), fs: day(10), fe: day(90) });
    await refused("preview_baseline", on({ action: "rebaseline", startDate: day(50), reason: "x" }), /dates are in order/);
  });
});

it("what the person is asked names the change, the gate and who decided, and a no saves nothing", async () => {
  const { act, agent, newGate, gate, sqlite, idOf } = setUp("demo", { ask: true, person: { action: "decline", approve: false } });
  const { name: decider, id: decidedBy } = sqlite.prepare("SELECT id, name FROM person WHERE archived_at IS NULL LIMIT 1").get() as { id: string; name: string };
  const { id } = await newGate({ acceptanceCriteria: ["It works"] });
  const { answer } = await act("preview_gate_change", gate(id, { ...GO, decidedBy }));
  await expect(agent.act("confirm_change", { confirmation: answer.confirmation })).rejects.toThrow(/said no/);
  expect(agent.questions).toEqual([[`Record a decision at the gate "New gate"? Your AI prepared this. It can't be deleted afterwards.`, "- Outcome: GO", '- Rationale: "The assay works"', `- Decided by: "${decider}", on ${TODAY}`, "- The acceptance criteria aren't locked, so more could still be added without a mark."].join("\n")]);
  expect(idOf(`SELECT count(*) FROM gate_decision WHERE gate_id = '${id}'`)).toBe(0);
});
