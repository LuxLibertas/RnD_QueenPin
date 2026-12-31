// Every read tool, called every way that matters, on every record in a workspace. Shared by the tests that look for
// something that must never happen in any answer.
import type { Sqlite } from "@/server/db/client";
import { call, direct, type TestWorkspace } from "./helpers.mts";

export interface Call {
  name: string;
  input: Record<string, unknown>;
}

export function everyCall(sqlite: Sqlite, { withFinance }: { withFinance: boolean }): Call[] {
  const ids = (table: string) => sqlite.prepare<[], string>(`SELECT id FROM ${table} ORDER BY id`).pluck().all();
  const work = ids("work_item");
  const milestones = ids("milestone");
  const people = ids("person");
  const limit = 100;
  const calls = (name: string, inputs: Record<string, unknown>[]): Call[] => inputs.map((input) => ({ name, input }));
  const sections = ["progress", "approaches", "milestones_and_gates", "team", "risks", "decisions", "evidence", "dependencies", "versions", "history"];
  const resourceViews = ["people", "work", "today", "people_ahead", "work_ahead", "planned_and_actual", "booked_by_period", "single_points_of_failure"];

  return [
    ...calls("portfolio_overview", [{}]),
    ...calls("list_attention", [{ limit }, { group: "decisions" }, { level: "act" }, { group: "resources", limit }]),
    ...calls("find_items", [...["current", "active", "finished", "archived", "any"].map((state) => ({ state, limit })), { state: "any", limit, offset: limit }, { query: "a", limit }, { priority: "high" }, ...people.slice(0, 3).map((ownerId) => ({ ownerId }))]),
    ...calls("get_work_item", work.flatMap((id) => [{ id }, { id, sections, limit }])),
    ...calls("get_milestone_or_gate", [...milestones, ...ids("gate")].map((id) => ({ id, limit }))),
    ...calls("list_milestones_and_gates", ["open", "due_soon", "overdue", "awaiting_decision", "all"].map((filter) => ({ filter, limit }))),
    ...calls("get_resources", [...resourceViews.map((view) => ({ view, limit })), { view: "booked_by_period", period: "quarter", limit }, ...people.map((personId) => ({ view: "planned_and_actual", personId, limit }))]),
    ...calls("get_person", people.map((id) => ({ id, limit }))),
    ...calls("get_scenario", [{}, ...ids("scenario").map((id) => ({ id }))]),
    ...calls("analyse_dependencies", [{ view: "waiting", limit }, { view: "links", limit }, ...milestones.map((itemId) => ({ view: "links", itemId, limit })), ...["plan", "date", "flow"].flatMap((order) => [false, true].map((showMilestones) => ({ view: "matrix", order, showMilestones, limit })))]),
    ...calls("get_register", [...["live", "critical", "past_review", "closed", "archived"].map((riskState) => ({ register: "risks", riskState, limit })), { register: "decisions", limit }, { register: "evidence", includeArchivedEvidence: true, limit }]),
    ...calls("get_trends", [{}, { view: "work" }]),
    ...calls("get_changes", [0, 1, 2, 3, 4].map((step) => ({ since: "2020-01-01", limit, offset: step * limit }))),
    ...calls("get_workspace", [{}]),
    ...(withFinance ? calls("get_finance", [{ limit }, ...people.map((id) => ({ id })), { period: "month" }, { view: "rates", limit }, ...work.map((id) => ({ view: "work_item", id, period: "month" }))]) : []),
  ];
}

export interface Answer {
  label: string;
  text: string;
  answer: object;
}

export async function everyAnswer({ location, file }: TestWorkspace, withFinance: boolean): Promise<Answer[]> {
  const answers: Answer[] = [];
  for (const { name, input } of everyCall(direct(file), { withFinance })) {
    const answer = await call(location, name, input, withFinance);
    answers.push({ label: `${name} ${JSON.stringify(input)}`, text: JSON.stringify(answer), answer });
  }
  return answers;
}
