// The records people edit, as the change tools need them: found, checked, described before and after, and turned into
// the forms the app's actions read. The app's actions hold the rules. Only those its screens enforce by hiding a button
// are repeated in this folder, and tests/offered.test.mts compares them with the real pages.
import { formatMonth, localCalendarDate } from "@/domain/calendar-date";
import { formatCapacity, ftePercentToMfte, hoursPerWeekToMfte, mfteToFtePercent, mfteToHoursPerWeek, type CapacityDisplayUnit } from "@/domain/capacity";
import { formatMoney, type CostLineFacts } from "@/domain/finance";
import { isCurrentWork, type PortfolioSnapshot } from "@/domain/portfolio";
import type { AppSettings } from "@/domain/settings";
import type { Currency, UnavailabilityKind } from "@/domain/vocabulary";
import type { Db, Sqlite } from "@/server/db/client";
import { getGateDetail, getMilestoneDetail, getObjectiveDetail, getPersonDetail, getProjectDetail, listPeopleCapacity, listPeopleOptions, type ProjectDetail } from "@/server/queries/details";
import { listEvidence } from "@/server/queries/evidence";
import { getFinanceModel } from "@/server/queries/finance";
import { getRiskRegister } from "@/server/queries/register";
import { getScenario } from "@/server/queries/scenarios";
import { getSettings } from "@/server/queries/settings";
import { COST_CATEGORY_LABELS, COST_PROFILE_SHORT_LABELS, COST_TIMING_LABELS, EVIDENCE_LABELS, IMPORTANCE_LABELS, MILESTONE_STATUS_LABELS, PRIORITY_LABELS, RISK_STATUS_LABELS, SCENARIO_STATUS_LABELS, STATUS_LABELS, UNAVAILABILITY_LABELS } from "@/ui/labels";
import { ChangeRefused, type Change } from "./changes.mts";
import { detailsView } from "./objectives.mts";
import { kindOf, revisionOf, type RecordKind } from "./revision.mts";
import { unknownId } from "./tools/shared.mts";

export interface RecordState {
  kind: RecordKind;
  id: string;
  name: string;
  isArchived: boolean;
  /** Its details in the words the read tools use. Two of these, compared, say what a change did. */
  view: Record<string, unknown>;
}

const person = (id: string | null, name: string | null) => (id === null ? null : { id, name });

/** Both units, because the one shown elsewhere depends on a setting. */
export function bothUnits(mfte: number, { standardHoursPerWeek }: Pick<AppSettings, "standardHoursPerWeek">): string {
  return `${formatCapacity(mfte, "fte_percent", standardHoursPerWeek)} (${formatCapacity(mfte, "hours_per_week", standardHoursPerWeek)})`;
}

type Hours = Pick<AppSettings, "standardHoursPerWeek">;

export function toMfte(amount: number, unit: CapacityDisplayUnit, { standardHoursPerWeek }: Hours): number {
  return unit === "fte_percent" ? ftePercentToMfte(amount) : hoursPerWeekToMfte(amount, standardHoursPerWeek);
}

/** The app reads a capacity field in the unit chosen in Settings, whichever unit the caller used. */
export function capacityField(mfte: number, settings: Hours & Pick<AppSettings, "capacityDisplay">): number {
  const amount = settings.capacityDisplay === "fte_percent" ? mfteToFtePercent(mfte) : mfteToHoursPerWeek(mfte, settings.standardHoursPerWeek);
  if (toMfte(amount, settings.capacityDisplay, settings) !== mfte) throw new Error(`${mfte} mFTE doesn't survive the trip through ${settings.capacityDisplay}`);
  return amount;
}

function projectView(detail: ProjectDetail) {
  return {
    name: detail.ref.name,
    owner: person(detail.ownerId, detail.ownerName),
    status: STATUS_LABELS[detail.ref.status],
    priority: PRIORITY_LABELS[detail.priority],
    importance: IMPORTANCE_LABELS[detail.strategicImportance],
    isCritical: detail.isCritical,
    description: detail.description,
    deliverables: detail.deliverables,
    baselineStartDate: detail.baselineStartDate,
    baselineEndDate: detail.baselineEndDate,
    forecastStartDate: detail.forecastStartDate,
    forecastEndDate: detail.forecastEndDate,
    actualStartDate: detail.actualStartDate,
    actualEndDate: detail.actualEndDate,
  };
}

export function unavailabilityView(row: { id: string; kind: string; startDate: string; endDate: string | null; capacityLostPermille: number; note: string }) {
  return { id: row.id, kind: UNAVAILABILITY_LABELS[row.kind as UnavailabilityKind], from: row.startDate, to: row.endDate, capacityLost: `${row.capacityLostPermille / 10}%`, note: row.note };
}

/** Planned spend in words. The same fields every time, so that two of these can be compared. */
export function costLineView(line: CostLineFacts & { note: string }, currency: Currency) {
  return {
    name: line.name,
    category: COST_CATEGORY_LABELS[line.category],
    pattern: COST_PROFILE_SHORT_LABELS[line.profile],
    amount: line.amount === null ? null : `${formatMoney(line.amount, currency)}${line.profile === "monthly" ? " a month" : " in all"}`,
    months: line.amount === null ? line.monthAmounts.map((month) => ({ month: formatMonth(month.month), amount: formatMoney(month.amount, currency) })) : null,
    timing: line.timing === "follows_work" ? COST_TIMING_LABELS.follows_work : `${formatMonth(line.fromMonth as string)} to ${formatMonth(line.toMonth as string)}`,
    note: line.note,
  };
}

type Loaded = Omit<RecordState, "kind" | "id"> | null;

const LOAD: Record<RecordKind, (db: Db, id: string) => Loaded> = {
  objective: (db, id) => {
    const found = getObjectiveDetail(db, id);
    return found && { name: found.ref.name, isArchived: found.ref.isArchived, view: detailsView(found) };
  },
  project: (db, id) => {
    const found = getProjectDetail(db, id);
    return found && { name: found.ref.name, isArchived: found.ref.isArchived, view: projectView(found) };
  },
  milestone: (db, id) => {
    const found = getMilestoneDetail(db, id);
    if (found === null) return null;
    const { name, description, isCritical, baselineDate, forecastDate, actualDate } = found;
    return { name, isArchived: found.isArchived, view: { name, description, owner: person(found.ownerId, found.ownerName), isCritical, status: MILESTONE_STATUS_LABELS[found.status], baselineDate, forecastDate, actualDate } };
  },
  person: (db, id) => {
    const found = getPersonDetail(db, id);
    if (found === null) return null;
    const { name, role, notes, skills } = found;
    return { name, isArchived: found.archivedAt !== null, view: { name, role, capacity: bothUnits(found.capacityMfte, getSettings(db)), skills: [...skills].sort(), notes, unavailability: found.unavailability.map(unavailabilityView) } };
  },
  risk: (db, id) => {
    const found = getRiskRegister(db).find((row) => row.id === id);
    // The app's own rule: a risk leaves the register with its work, and can't be changed until the work is back.
    if (found === undefined) throw new ChangeRefused("The work this risk belongs to is archived, so the risk can't be changed. The work can be brought back first, with archive_item.");
    const { description, probability, impact, mitigation, reviewDate } = found;
    return { name: description, isArchived: found.isArchived, view: { description, probability, impact, owner: person(found.ownerId, found.ownerName), mitigation, reviewDate, status: RISK_STATUS_LABELS[found.status] } };
  },
  evidence: (db, id) => {
    const found = listEvidence(db).find((row) => row.id === id);
    if (found === undefined) return null;
    const { title, uri, summary, recordedOn } = found;
    return { name: title, isArchived: found.isArchived, view: { title, kind: EVIDENCE_LABELS[found.kind], location: uri, summary, recordedOn } };
  },
  gate: (db, id) => {
    const found = getGateDetail(db, id, localCalendarDate(new Date()));
    if (found === null) return null;
    const { name, scientificQuestion, originalHypothesis, evidenceRequired, keyUncertainties, ownerRecommendation, baselineDate, forecastDate } = found;
    const linkedMilestones = found.milestones.map((row) => row.name).sort();
    return { name, isArchived: found.isArchived, view: { name, decisionOwner: person(found.decisionOwnerId, found.decisionOwnerName), scientificQuestion, originalHypothesis, evidenceRequired, keyUncertainties, ownerRecommendation, baselineDate, forecastDate, linkedMilestones } };
  },
  scenario: (db, id) => {
    const found = getScenario(db, id);
    if (found === null) return null;
    const settings = getSettings(db);
    // Without ids, because the app replaces a line rather than change it.
    const lines = found.lines.map((line) => ({ person: line.personName, workItem: line.workItemName, amount: bothUnits(line.mfte, settings), from: line.startDate, to: line.endDate }));
    return { name: found.name, isArchived: false, view: { name: found.name, description: found.description, status: SCENARIO_STATUS_LABELS[found.status], lines } };
  },
  cost_line: (db, id) => {
    const model = getFinanceModel(db);
    const found = model.facts.lines.find((line) => line.id === id);
    if (found === undefined) return null;
    // The app's own rule: the costs of archived work are only for reading.
    if (model.items.some((item) => item.id === found.workItemId && item.isArchived)) throw new ChangeRefused("The work this cost line belongs to is archived, so its costs can't be changed. The work can be brought back first, with archive_item.");
    return { name: found.name, isArchived: found.isArchived, view: costLineView(found, getSettings(db).currency) };
  },
};

export function stateOf({ db }: Pick<Change, "db">, kind: RecordKind, id: string): RecordState {
  const found = LOAD[kind](db, id);
  if (found === null) throw new Error(`No ${kind} has the id ${id}`);
  return { kind, id, ...found };
}

const listOf = (kinds: readonly string[]) => (kinds.length < 3 ? kinds.join(" or ") : `${kinds.slice(0, -1).join(", ")} or ${kinds.at(-1)}`);
const a = (noun: string) => `${/^[aeio]/.test(noun) ? "an" : "a"} ${noun}`;

/** Finds a record of one of these kinds, or says what the id really belongs to. */
export function findRecord({ db, sqlite }: { db: Db; sqlite: Sqlite }, kinds: readonly RecordKind[], id: string): RecordState {
  const kind = kindOf(sqlite, id);
  if (kind !== null && kinds.includes(kind)) return stateOf({ db: db as Change["db"] }, kind, id);
  if (kind === "risk" || kind === "evidence") throw new ChangeRefused(`That id belongs to ${kind === "risk" ? "a risk" : "a piece of evidence"}, not to ${a(listOf(kinds))}, so nothing was saved.`);
  throw unknownId(db, id, listOf(kinds));
}

const READ_WITH: Record<RecordKind, string> = { objective: "get_work_item", project: "get_work_item", milestone: "get_milestone_or_gate", person: "get_person", risk: "get_register", evidence: "get_register", gate: "get_milestone_or_gate", scenario: "get_scenario", cost_line: "get_finance" };

/** Finds a record to change, and refuses if it has changed since the caller read it. */
export function recordToChange(change: Change, kinds: readonly RecordKind[], id: string, revision: string): RecordState {
  const found = findRecord(change, kinds, id);
  if (revisionOf(change.sqlite, found.kind, id) !== revision) {
    throw new ChangeRefused(`"${found.name}" has changed since you read it, or this isn't its revision, so nothing was saved. Read it again with ${READ_WITH[found.kind]}, check what changed, then repeat this only if it still makes sense.`);
  }
  return found;
}

/** The app offers nothing but "Bring back" on an archived record. */
export function refuseArchived({ name, isArchived }: Pick<RecordState, "name" | "isArchived">): void {
  if (isArchived) throw new ChangeRefused(`"${name}" is archived, so it can't be changed. It can be brought back first, with archive_item.`);
}

/** Time is planned only on work that's under way. */
export function isUnderWay({ workItems }: Pick<PortfolioSnapshot, "workItems">, id: string): boolean {
  return workItems.some((item) => item.id === id && isCurrentWork(item));
}

/** The app's lists of people to choose from hold only current ones. */
export function checkPerson(db: Db, id: string, purpose: string): void {
  if (listPeopleOptions(db).some((candidate) => candidate.id === id)) return;
  const archived = listPeopleCapacity(db).find((candidate) => candidate.id === id);
  if (archived !== undefined) throw new ChangeRefused(`${archived.name} is archived, so ${purpose}. Choose someone current.`);
  throw unknownId(db, id, "person");
}
export const checkOwner = (db: Db, id: string) => checkPerson(db, id, "can't be made the owner");

export interface FieldChange {
  field: string;
  before: unknown;
  after: unknown;
}

export function differences(before: Record<string, unknown>, after: Record<string, unknown>): FieldChange[] {
  return Object.entries(before).flatMap(([field, value]) => (JSON.stringify(value) === JSON.stringify(after[field]) ? [] : [{ field, before: value, after: after[field] }]));
}

/** Runs an edit and says what it did to the record. An edit that would change nothing is refused, so none is recorded. */
export async function edit(change: Change, before: RecordState, work: () => Promise<void>): Promise<{ name: string; changed: FieldChange[]; revision: string | null }> {
  await work();
  const after = stateOf(change, before.kind, before.id);
  const changed = differences(before.view, after.view);
  if (changed.length === 0) throw new ChangeRefused(`"${before.name}" already has these values, so nothing was saved.`);
  return { name: after.name, changed, revision: revisionOf(change.sqlite, before.kind, before.id) };
}

type FormValue = string | number | boolean | null | undefined | readonly string[];

/** A form as a browser would send it: an unticked box isn't sent, and an empty choice is empty text. */
export function toForm(values: Record<string, FormValue>): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) {
    if (value === true) form.set(name, "on");
    else if (value === false || value === undefined) continue;
    else if (Array.isArray(value)) for (const item of value) form.append(name, item);
    else form.set(name, value === null ? "" : String(value));
  }
  return form;
}

/** What the caller sent, over what is there now, with the cleared fields emptied. */
export function merged<T extends object>(current: T, given: { [Key in keyof T]?: T[Key] | undefined }, clear: readonly string[] = []): T {
  const sent = Object.fromEntries(Object.entries(given).filter(([key, value]) => value !== undefined && key in current));
  return { ...current, ...sent, ...Object.fromEntries(clear.map((field) => [field, null])) };
}
