// Records and lists: every figure equals what the app's own functions give for the same data and day.
import { describe, expect, it } from "vitest";
import { buildAttention } from "@/domain/attention";
import { severityCounts } from "@/domain/dashboard-summary";
import { filterDecisions } from "@/domain/decision-log";
import { decisionsNeeded } from "@/domain/decisions-needed";
import { analyseDependencies, describeLinks } from "@/domain/dependencies";
import { buildDsm, DSM_ORDERS, traceFrom, endKey } from "@/domain/dsm";
import { filterEvidence } from "@/domain/evidence";
import { gateState, openConditions } from "@/domain/gate-status";
import { daysLate, isDelayed, isOverdue, varianceDays } from "@/domain/milestone-status";
import { objectiveProgress } from "@/domain/objective-progress";
import { buildPortfolioRows } from "@/domain/portfolio";
import { rippleOf } from "@/domain/ripple";
import { isCriticalRisk, isPastReview, riskScore } from "@/domain/risks";
import { searchEntries } from "@/domain/search";
import { buildTimelineRows } from "@/domain/timeline";
import type { ConfidenceRating, HealthRating } from "@/domain/vocabulary";
import { getGateDetail, getMilestoneDetail, getObjectiveDetail, getProjectDetail, getSearchIndex } from "@/server/queries/details";
import { listEvidence } from "@/server/queries/evidence";
import { loadCurrentCriteria } from "@/server/queries/portfolio";
import { getActivity, getDecisionLog, getRiskRegister } from "@/server/queries/register";
import { formatApproachCounts, formatMeasure } from "@/ui/format";
import { CONFIDENCE_LABELS, HEALTH_LABELS, LINK_STATE_LABELS, OUTCOME_LABELS, STATUS_LABELS } from "@/ui/labels";
import { bothSides, idsOf, TEMPLATES, type Loose } from "./app-side.mts";

const SECTIONS = ["progress", "approaches", "milestones_and_gates", "team", "risks", "decisions", "evidence", "dependencies", "versions", "history"];
const behind = (days: number) => (days === 0 ? "On schedule" : `${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} ${days > 0 ? "behind" : "ahead"}`);

describe.each(TEMPLATES)("on the %s workspace", (template) => {
  it("list_attention holds the dashboard's decisions and the Attention page's flags", async () => {
    const { ask, snapshot, settings, today } = bothSides(template);
    const answer = await ask("list_attention");
    const attention = buildAttention(snapshot, today, settings);
    const decisions = decisionsNeeded(snapshot, today, settings);
    const flags = Object.values(attention).flat();
    expect(answer.total).toBe(decisions.length + flags.length);
    expect(answer.items.slice(0, decisions.length).map((item: Loose) => [item.about.id, item.dueDate, item.isOverdue, item.reasons[0]])).toEqual(decisions.map((item) => [item.gateId, item.date, item.isOverdue, item.why]));
    const comparable = (rows: readonly { title: string; group: string; reasons: readonly string[] }[]) => rows.map((row) => `${row.group}: ${row.title}: ${row.reasons.join("; ")}`).sort();
    for (const severity of ["act", "watch"] as const) {
      expect(comparable((await ask("list_attention", { level: severity })).items)).toEqual(comparable(flags.filter((flag) => flag.severity === severity)));
    }
    for (const group of ["schedule", "resources", "risks", "freshness"] as const) expect(answer.counts[group]).toEqual(severityCounts(attention[group]));
  });

  it("find_items holds the app's lists, rows and search", async () => {
    const { ask, db, snapshot, settings, today, capacity } = bothSides(template);
    const { objectives, projects } = buildPortfolioRows(snapshot, today, settings);
    const listed = (await ask("find_items", { types: ["objective", "project"] })).items;
    expect(idsOf(listed)).toEqual(idsOf([...objectives, ...projects]));
    for (const [index, row] of [...objectives, ...projects].entries()) {
      expect(listed[index]).toMatchObject({
        name: row.name,
        status: STATUS_LABELS[row.status],
        owner: row.ownerName,
        isCritical: row.isCritical,
        allocated: capacity(row.resources.allocatedMfte),
        required: row.resources.requiredMfte === null ? "Not set" : capacity(row.resources.requiredMfte),
        daysSinceUpdate: row.ageDays,
        isStale: row.isStale,
      });
      expect(listed[index].nextEvent?.id).toBe(row.nextEvent?.id);
      if (row.progress.kind === "project") {
        const { health, schedule } = row.progress;
        expect(listed[index]).toMatchObject({ health: health === null ? "No health set" : HEALTH_LABELS[health.rating as HealthRating], schedule: schedule.basis === "not_set" ? "Not set" : behind(schedule.slipDays), forecastOrBaselineEnd: row.targetDate });
      } else {
        const { confidence, approaches } = row.progress;
        expect(listed[index]).toMatchObject({ confidence: confidence === null ? "No confidence set" : CONFIDENCE_LABELS[confidence.rating as ConfidenceRating], approaches: formatApproachCounts(approaches), targetOrReviewDate: row.targetDate });
      }
    }
    const index = getSearchIndex(db);
    for (const query of ["a", "gate", "archived", "mRNA lead", "zero", "nothing matches this"]) {
      const expected = searchEntries(index.filter((entry) => entry.type !== "Section"), query, 500);
      const found = (await ask("find_items", { query, types: ["objective", "project", "milestone", "gate", "person"] })).items;
      expect(found.map((item: Loose) => item.name)).toEqual(expected.slice(0, 100).map((entry) => entry.name));
      expect(found.map((item: Loose) => item.isArchived === true)).toEqual(expected.slice(0, 100).map((entry) => entry.isArchived));
    }
  });

  it("get_work_item matches each item's page and its row in the list, archived items included", async () => {
    const { ask, db, sqlite, snapshot, settings, today, capacity } = bothSides(template);
    const rows = buildPortfolioRows(snapshot, today, settings, () => true);
    const flags = Object.values(buildAttention(snapshot, today, settings)).flat();
    for (const id of sqlite.prepare<[], string>("SELECT id FROM work_item").pluck().all()) {
      const answer = await ask("get_work_item", { id, sections: SECTIONS, limit: 100 });
      const objective = getObjectiveDetail(db, id);
      const project = getProjectDetail(db, id);
      const detail = objective ?? project;
      if (detail === null) throw new Error("No such item");
      expect(answer).toMatchObject({ name: detail.ref.name, status: STATUS_LABELS[detail.ref.status], isCritical: detail.isCritical });
      expect("archivedOn" in answer).toBe(detail.archivedAt !== null);

      const row = [...rows.objectives, ...rows.projects].find((candidate) => candidate.id === id);
      if (row !== undefined) {
        const { resources } = row;
        expect(answer.resources).toMatchObject({ allocated: capacity(resources.allocatedMfte), required: resources.requiredMfte === null ? "Not set" : capacity(resources.requiredMfte), people: resources.peopleCount, isUnderResourced: resources.isUnderResourced });
        if (row.progress.kind === "project" && row.progress.schedule.basis !== "not_set") expect(answer.schedule.position).toBe(behind(row.progress.schedule.slipDays));
        // An objective's row can show a linked project's event. Its own page shows only its own.
        if (row.nextEventVia === null) expect(answer.nextEvent?.id).toBe(row.nextEvent?.id);
      }
      expect([...answer.flags].sort()).toEqual(flags.filter((flag) => flag.subject.id === id).flatMap((flag) => flag.reasons).sort());

      if (project !== null) {
        expect(answer.dates).toEqual({
          baseline: { start: project.baselineStartDate, end: project.baselineEndDate },
          forecast: { start: project.forecastStartDate, end: project.forecastEndDate },
          actual: { start: project.actualStartDate, end: project.actualEndDate },
        });
        expect(answer.versions.baselineChanges.map((change: Loose) => [change.from, change.to, change.reason])).toEqual(project.rebaselines.map((change) => [change.oldDate, change.newDate, change.reason]));
      }
      if (objective !== null) {
        const { criteria } = objectiveProgress(loadCurrentCriteria(db)[id] ?? []);
        expect(answer.progress.successCriteria.map((item: Loose) => [item.id, item.current, item.target, item.percentOfWayToTarget, item.targetHasMoved])).toEqual(
          criteria.map((item) => [item.id, item.currentValue === null ? null : formatMeasure(item.currentValue, item.unit), item.targetValue === null ? null : formatMeasure(item.targetValue, item.unit), item.fraction === null ? null : Math.round(item.fraction * 100), item.targetMoved]),
        );
        expect(answer.versions.items.map((version: Loose) => version.version)).toEqual(objective.versions.map((version) => version.versionNo).reverse());
      }
      expect(idsOf(answer.risks.items)).toEqual(idsOf(detail.risks));
      expect(idsOf(answer.decisions.items)).toEqual(idsOf(detail.decisions));
      expect(idsOf(answer.evidence.items)).toEqual(idsOf(detail.evidence));
      expect(idsOf(answer.approaches)).toEqual(idsOf(detail.hypotheses));
      expect(answer.team.allocations.items.map((item: Loose) => [item.person.id, item.share, item.from, item.to])).toEqual(detail.allocations.map((item) => [item.personId, capacity(item.mfte), item.startDate, item.endDate]));
      expect(answer.history.items.map((entry: Loose) => entry.summary)).toEqual(detail.changes.map((entry) => entry.summary));
    }
  });

  it("get_milestone_or_gate and list_milestones_and_gates match each page's dates and decisions", async () => {
    const { ask, db, sqlite, snapshot, today } = bothSides(template);
    const all = (await ask("list_milestones_and_gates", { filter: "all" })).items;
    expect(idsOf(all).sort()).toEqual(idsOf([...snapshot.milestones, ...snapshot.gates]).sort());
    for (const id of sqlite.prepare<[], string>("SELECT id FROM milestone").pluck().all()) {
      const detail = getMilestoneDetail(db, id);
      if (detail === null) throw new Error("No such milestone");
      const expected = { baselineDate: detail.baselineDate, forecastDate: detail.forecastDate, actualDate: detail.actualDate, daysFromBaseline: varianceDays(detail), daysLate: daysLate(detail, today), isDelayed: isDelayed(detail, today), isOverdue: isOverdue(detail, today) };
      expect(await ask("get_milestone_or_gate", { id })).toMatchObject({ ...expected, feedsGates: detail.gates });
      if (detail.archivedAt === null && detail.parent?.isArchived !== true) expect(all.find((row: Loose) => row.id === id)).toMatchObject(expected);
    }
    for (const id of sqlite.prepare<[], string>("SELECT id FROM gate").pluck().all()) {
      const detail = getGateDetail(db, id, today);
      if (detail === null) throw new Error("No such gate");
      const state = gateState(detail, today);
      const answer = await ask("get_milestone_or_gate", { id, limit: 100 });
      expect(answer).toMatchObject({ decisionDue: state.dueDate, isOverdue: state.isOverdue, openConditions: openConditions(detail.decisions, detail.conditions).length, baselineDate: detail.baselineDate, forecastDate: detail.forecastDate });
      expect(answer.latestDecision?.outcome).toBe(state.latest === null ? undefined : OUTCOME_LABELS[state.latest.outcome]);
      expect(answer.status === "Decided").toBe(!state.isAwaitingDecision);
      expect(idsOf(answer.decisions).sort()).toEqual(idsOf(detail.decisions).sort());
      expect(answer.acceptanceCriteria.map((item: Loose) => [item.id, item.text, item.addedAfterLocking === true])).toEqual(detail.criteria.map((item) => [item.id, item.description, item.isPostHoc]));
    }
  });

  it("analyse_dependencies matches the timeline, the matrix in every order, and the slip preview", async () => {
    const { ask, snapshot, today } = bothSides(template);
    const analysis = analyseDependencies(snapshot, today);
    const waiting = (await ask("analyse_dependencies")).items;
    const comparable = (rows: readonly { id: string; to: string | null; days: number }[]) => rows.map((row) => `${row.id} ${row.to} ${row.days}`).sort();
    expect(comparable(waiting.map((row: Loose) => ({ id: row.id, to: row.couldSlipTo, days: row.daysLater })))).toEqual(comparable([...analysis.values()].filter((row) => row.blockers.length + row.stoppedBlockers.length > 0).map((row) => ({ id: row.end.id, to: row.couldSlipTo, days: row.daysLater }))));
    // Something that waits on nothing any more isn't waiting, though the app's analysis still has an entry for it.
    if (template === "demo") expect(waiting.length).toBeLessThan(analysis.size);

    const links = describeLinks(snapshot, analysis);
    expect((await ask("analyse_dependencies", { view: "links" })).items.map((link: Loose) => [link.id, link.state])).toEqual(links.map((link) => [link.id, LINK_STATE_LABELS[link.state]]));

    const rows = buildTimelineRows(snapshot, today);
    for (const order of DSM_ORDERS) {
      for (const showMilestones of [false, true]) {
        const model = buildDsm({ rows, links, milestoneParents: new Map(snapshot.milestones.map((row) => [row.id, row.workItemId])), expanded: new Set(showMilestones ? idsOf(rows) : []), order, onlyLinked: true, today });
        const answer = await ask("analyse_dependencies", { view: "matrix", order, showMilestones });
        expect(idsOf(answer.items)).toEqual(model.elements.map((element) => element.end.id));
        expect(answer.items.map((item: Loose) => item.waitsFor.length)).toEqual(model.elements.map((_, index) => model.cells.filter((cell) => cell.row === index).length));
        expect(answer.summary).toMatchObject({ links: model.summary.links, couldPushADate: model.summary.knockOns, onStoppedWork: model.summary.stopped, loops: model.summary.coupledGroups, stagesInLongestChain: model.summary.stages });
        const first = model.elements[0];
        if (first !== undefined && !showMilestones && first.end.kind === "workItem") {
          const trace = traceFrom(model, endKey(first.end));
          const traced = (await ask("analyse_dependencies", { view: "matrix", order, itemId: first.end.id })).trace;
          expect([traced.waitsOnDirectlyOrNot.length, traced.waitingOnItDirectlyOrNot.length]).toEqual([trace.upstream.size, trace.downstream.size]);
        }
      }
    }
    for (const row of snapshot.milestones.filter((milestone) => milestone.status !== "completed")) {
      const { items } = await ask("analyse_dependencies", { view: "slip", itemId: row.id, days: 28 });
      expect(items.map((item: Loose) => [item.id, item.recordedDate, item.expectedNow, item.expectedAfterSlip, item.daysLaterThanExpectedNow])).toEqual(rippleOf(snapshot, { kind: "milestone", id: row.id }, 28, today).map((effect) => [effect.end.id, analysis.get(endKey(effect.end))?.ownDate, effect.from, effect.to, effect.days]));
    }
  });

  it("a milestone named in a dependency says which objective or project it belongs to", async () => {
    const { ask, snapshot } = bothSides(template);
    const parentOf = (milestoneId: string) => {
      const parent = snapshot.workItems.find((item) => item.id === snapshot.milestones.find((row) => row.id === milestoneId)?.workItemId);
      return parent === undefined ? undefined : { type: parent.kind, id: parent.id, name: parent.name };
    };
    const ends: Loose[] = [];
    for (const { id } of snapshot.milestones) {
      ends.push(...(await ask("get_milestone_or_gate", { id })).dependencies.flatMap((link: Loose) => [link.waiting, link.waitsFor]));
      if (snapshot.milestones.some((row) => row.id === id && row.status !== "completed")) ends.push(...(await ask("analyse_dependencies", { view: "slip", itemId: id })).items);
    }
    for (const { id } of snapshot.workItems) ends.push(...(await ask("get_work_item", { id, sections: ["dependencies"] })).dependencies.links.flatMap((link: Loose) => [link.waiting, link.waitsFor]));
    ends.push(...(await ask("analyse_dependencies", { view: "links" })).items.flatMap((link: Loose) => [link.waiting, link.waitsFor]));
    ends.push(...(await ask("analyse_dependencies")).items.flatMap((item: Loose) => [item, ...item.waitsFor, ...item.stoppedBlockers]));
    for (const end of ends) expect(end.belongsTo, end.name).toEqual(end.type === "milestone" ? parentOf(end.id) : undefined);
    if (template === "demo") expect(ends.filter((end) => end.belongsTo !== undefined).length).toBeGreaterThan(0);
  });

  it("a dependency on an item's own page says whether it's met, as the timeline draws it", async () => {
    const { ask, db, snapshot, today } = bothSides(template);
    const states = new Map(describeLinks(snapshot, analyseDependencies(snapshot, today)).map((link) => [link.id, LINK_STATE_LABELS[link.state]]));
    const seen = new Set<string>();
    const check = (links: Loose[]) => {
      for (const link of links) {
        expect(link.state, link.waiting.name).toBe(states.get(link.id));
        seen.add(link.state);
      }
    };
    for (const { id } of snapshot.workItems) check((await ask("get_work_item", { id, sections: ["dependencies"] })).dependencies.links);
    for (const { id } of snapshot.milestones) check((await ask("get_milestone_or_gate", { id })).dependencies);
    if (template === "demo") expect(seen).toContain("Already met");
    // Nothing tracks what an archived item waits on, so its page mustn't call that met.
    for (const entry of getSearchIndex(db).filter((row) => row.type === "Milestone" && row.isArchived)) {
      const id = entry.href.split("/").at(-1);
      for (const link of (await ask("get_milestone_or_gate", { id })).dependencies) if (link.waiting.id === id) expect(link.state).toMatch(/archived/);
    }
  });

  it("get_register matches the risk register, the decision log and the evidence repository", async () => {
    const { ask, db, settings, today } = bothSides(template);
    const risks = getRiskRegister(db);
    const seen: Loose[] = [];
    for (const riskState of ["live", "closed", "archived"]) seen.push(...(await ask("get_register", { register: "risks", riskState })).items);
    expect(idsOf(seen).sort()).toEqual(idsOf(risks).sort());
    for (const risk of risks) expect(seen.find((row) => row.id === risk.id)).toMatchObject({ score: riskScore(risk), isCritical: isCriticalRisk(risk, settings.criticalRiskScore), isPastReview: isPastReview(risk, today) });

    for (const [query, type] of [["", null], ["cost", null], ["", "gate"], ["", "approach"]] as const) {
      const expected = filterDecisions(getDecisionLog(db), query, type);
      expect(idsOf((await ask("get_register", { register: "decisions", query, ...(type === null ? {} : { decisionType: type }) })).items)).toEqual(idsOf(expected));
    }
    for (const filter of [{}, { kind: "link" }, { supports: "gate" }, { age: "older" }, { includeArchived: true }] as const) {
      const given = { query: "", kind: null, supports: null, age: null, includeArchived: false, ...filter };
      const expected = filterEvidence(listEvidence(db), given, today, settings.staleAfterDays);
      const input = { ...(given.kind === null ? {} : { evidenceKind: given.kind }), ...(given.supports === null ? {} : { evidenceSupports: given.supports }), ...(given.age === null ? {} : { evidenceAge: given.age }), includeArchivedEvidence: given.includeArchived };
      expect(idsOf((await ask("get_register", { register: "evidence", ...input })).items)).toEqual(idsOf(expected));
    }
  });

  it("get_changes holds every history entry since then, no more and no fewer", async () => {
    const { ask, db, sqlite } = bothSides(template);
    const { entries } = getActivity(db, 10_000);
    const all: Loose[] = [];
    for (let offset = 0; offset <= entries.length; offset += 100) all.push(...(await ask("get_changes", { since: "2020-01-01", limit: 100, offset })).items);
    expect(all.map((entry) => entry.summary)).toEqual(entries.map((entry) => entry.summary));
    for (const since of ["2026-12-01", "2099-01-01"]) {
      const answer = await ask("get_changes", { since });
      expect(answer.total).toBe(sqlite.prepare("SELECT count(*) FROM change_event WHERE occurred_at >= ?").pluck().get(new Date(`${since}T00:00:00`).toISOString()));
      expect(answer.madeByAI + answer.madeByPeople).toBe(answer.total);
    }
  });
});

it("get_changes tells the AI's changes from people's", async () => {
  const { ask, sqlite, today } = bothSides("demo");
  const add = sqlite.prepare("INSERT INTO change_event (id, occurred_at, entity_type, entity_id, action, summary, is_significant, origin) VALUES (?, ?, 'person', 'x', 'updated', ?, 0, ?)");
  const now = new Date().toISOString();
  add.run("one", now, "Changed something", "ai");
  add.run("two", now, "Changed something else", "person");
  expect(await ask("get_changes", { since: today })).toMatchObject({ madeByAI: 1, madeByPeople: 1, total: 2 });
  expect((await ask("get_changes", { since: today, by: "AI" })).items.map((entry: Loose) => [entry.by, entry.summary])).toEqual([["AI", "Changed something"]]);
});
