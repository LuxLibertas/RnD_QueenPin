import { z } from "zod";
import { removeUnavailabilityAction } from "@/app/people/actions";
import { discardScenarioAction, promoteScenarioAction } from "@/app/people/scenarios/actions";
import { savePreferences } from "@/app/settings/actions";
import { planPromotion } from "@/domain/scenario";
import type { AppSettings } from "@/domain/settings";
import { CAPACITY_DISPLAY_UNITS } from "@/domain/vocabulary";
import { getPersonDetail } from "@/server/queries/details";
import { getPortfolioSnapshot } from "@/server/queries/portfolio";
import { getScenario } from "@/server/queries/scenarios";
import { getSettings } from "@/server/queries/settings";
import { localCalendarDate } from "@/domain/calendar-date";
import { ChangeRefused, type Change } from "../changes.mts";
import { quoted, type Effect } from "../previews.mts";
import { isFullPath } from "../workspace.mts";
import { bothUnits, recordToChange, refuseArchived, toForm, unavailabilityView } from "../records.mts";
import { revisionOf } from "../revision.mts";
import { changeTool, checkFields, DECIDED_BY, decider, preview, REVISION, type FieldsByAction } from "./change-tool.mts";
import { settingsView } from "./get-workspace.mts";
import { openScenario } from "./save-scenario.mts";

const days = z.int().min(0).optional();
const SETTINGS = z.strictObject({
  capacityDisplay: z.enum(CAPACITY_DISPLAY_UNITS).optional(),
  standardHoursPerWeek: z.number().optional(),
  milestoneLookaheadDays: days,
  gateLookaheadDays: days,
  staleAfterDays: days,
  utilisationWindowDays: days,
  maxSimultaneousPriorities: z.int().optional(),
  overAllocationTolerancePercent: z.number().optional(),
  criticalRiskScore: z.int().optional().describe("Probability × impact, 1 to 25"),
  hotspotMinEvents: z.int().optional(),
  hotspotWindowDays: days,
  planningHorizonMonths: z.int().optional(),
  snapshotIntervalDays: days,
  backupDir: z.string().optional().describe("A full folder path, or empty text for the default beside the database"),
  autoBackupIntervalDays: days.describe("0 turns automatic backups off"),
  autoBackupsKept: z.int().optional().describe("Older automatic backups are deleted"),
});

const input = z.strictObject({
  action: z.enum(["promote_scenario", "discard_scenario", "remove_unavailability", "change_settings"]),
  id: z.string().optional().describe("The scenario, or for remove_unavailability the person"),
  revision: REVISION.optional(),
  rationale: z.string().optional().describe("promote_scenario: why, as the user put it. It becomes the decision's rationale"),
  decidedBy: DECIDED_BY,
  reason: z.string().optional().describe("discard_scenario: why, if the user said"),
  unavailabilityId: z.string().optional().describe("remove_unavailability: from get_person"),
  settings: SETTINGS.optional().describe("change_settings: only those that change"),
});
type Request = z.output<typeof input>;

const FIELDS: FieldsByAction<Request["action"], keyof Request> = {
  promote_scenario: { needs: ["id", "revision", "rationale", "decidedBy"], allows: [] },
  discard_scenario: { needs: ["id", "revision"], allows: ["reason"] },
  remove_unavailability: { needs: ["id", "revision", "unavailabilityId"], allows: [] },
  change_settings: { needs: ["settings"], allows: [] },
};

type Work = (change: Change, request: Request) => Promise<Effect>;

const promote: Work = async (change, { id = "", revision = "", rationale = "", decidedBy = "" }) => {
  const { db } = change;
  const scenario = openScenario(change, id, revision);
  const plan = planPromotion(getPortfolioSnapshot(db), getScenario(db, id)?.lines ?? [], localCalendarDate(new Date()));
  const settings = getSettings(db);
  const steps = plan.steps.filter((step) => step.isChange);
  if (steps.length === 0) throw new ChangeRefused(`Nothing in "${scenario.name}" would change the plan from today on, so it can't be promoted. Nothing was saved.`);
  const changes = steps.map((step) => ({
    person: step.row.personName,
    workItem: step.row.workItemName,
    amount: bothUnits(step.mfte, settings),
    from: step.startDate,
    to: step.endDate,
    planToday: step.current.map((period) => ({ amount: bothUnits(period.mfte, settings), from: period.startDate, to: period.endDate })),
  }));
  const wontApply = [...plan.past, ...plan.notApplicable].map((row) => `${row.personName} on ${row.workItemName}`);
  const period = (row: { amount: string; from: string; to: string | null }) => `${row.amount}, ${row.from} to ${row.to ?? "no end"}`;
  const who = decider(db, decidedBy);
  await change.run(promoteScenarioAction, toForm({ scenarioId: id, rationale, decidedById: who.id }));
  return {
    shown: { scenario: scenario.name, planChanges: changes, ...(wontApply.length === 0 ? {} : { wontApply }), decision: { title: `Promoted scenario "${scenario.name}"`, rationale, decidedBy: who.name }, permanent: "This changes the real plan from today on. It can't be undone in one step: each booking has to be set back with set_capacity. The scenario closes, and the decision log keeps the decision." },
    question: [`Promote the scenario ${quoted(scenario.name)} to the real plan, from today? Your AI prepared this. It can't be undone in one step.`, ...changes.map((row) => `- ${quoted(row.person)} on ${quoted(row.workItem)}: ${period(row)}, instead of ${row.planToday.map(period).join("; ") || "nothing"}`), ...wontApply.map((line) => `- Won't apply: ${quoted(line)}`), `- Rationale: ${quoted(rationale)}`, `- Decided by: ${who.id === null ? "not recorded" : quoted(who.name)}`].join("\n"),
    whenSaved: { id, revision: revisionOf(change.sqlite, "scenario", id) },
  };
};

const discard: Work = async (change, { id = "", revision = "", reason }) => {
  const scenario = openScenario(change, id, revision);
  await change.run(discardScenarioAction, toForm({ scenarioId: id, reason: reason ?? "" }));
  return {
    shown: { scenario: scenario.name, status: { before: "Open", after: "Discarded" }, reason: reason ?? "None given", permanent: "The real plan doesn't change. The scenario stays on record and can't be reopened." },
    question: [`Discard the scenario ${quoted(scenario.name)}? Your AI prepared this. It stays on record and can't be reopened. The real plan doesn't change.`, `- Reason: ${reason === undefined ? "none given" : quoted(reason)}`].join("\n"),
    whenSaved: { id, revision: revisionOf(change.sqlite, "scenario", id) },
  };
};

const removeUnavailability: Work = async (change, { id = "", revision = "", unavailabilityId = "" }) => {
  const person = recordToChange(change, ["person"], id, revision);
  refuseArchived(person);
  const row = getPersonDetail(change.db, id)?.unavailability.find((candidate) => candidate.id === unavailabilityId);
  if (row === undefined) throw new ChangeRefused(`${person.name} has no such period on record, so nothing was saved. Read them again with get_person.`);
  const { kind, from, to, capacityLost, note } = unavailabilityView(row);
  await change.run(removeUnavailabilityAction, toForm({ unavailabilityId }));
  return {
    shown: { person: person.name, removed: { kind, from, to, capacityLost, note }, permanent: "QueenPin deletes this record. To put it back, add it again with save_person." },
    question: [`Delete a period of unavailability for ${quoted(person.name)}? Your AI prepared this.`, `- ${kind}, ${from} to ${to ?? "no end"}, ${capacityLost} of their capacity`, ...(note ? [`- Note: ${quoted(note)}`] : [])].join("\n"),
    whenSaved: { id, revision: revisionOf(change.sqlite, "person", id) },
  };
};

/** The app saves its settings as one form, so everything else goes back as it is. */
export async function saveSettings(change: Change, given: { [Field in keyof AppSettings]?: AppSettings[Field] | undefined }, includeFinance: boolean) {
  const before = getSettings(change.db);
  const sent = Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined));
  await change.run(savePreferences, toForm({ ...before, ...sent }));
  const [old, now] = [settingsView(before, includeFinance), settingsView(getSettings(change.db), includeFinance)] as [Record<string, unknown>, Record<string, unknown>];
  const changed = Object.keys(old).filter((name) => old[name] !== now[name]).map((name) => ({ setting: name, before: old[name], after: now[name] }));
  if (changed.length === 0) throw new ChangeRefused("The settings already have these values, so nothing was saved.");
  return { before, changed };
}

export const settingsQuestion = (changed: readonly { setting: string; before: unknown; after: unknown }[]) => [`Change QueenPin's settings? Your AI prepared this. The history won't show the old values.`, ...changed.map((row) => `- ${row.setting}: ${quoted(String(row.before))} becomes ${quoted(String(row.after))}`)];

const changeSettings: Work = async (change, { settings = {} }) => {
  const { autoBackupsKept, autoBackupIntervalDays, backupDir } = settings;
  if (backupDir !== undefined && backupDir.trim() !== "" && !isFullPath(backupDir.trim())) throw new ChangeRefused("The backup folder has to be a full path, such as D:\\QueenPin backups or /Users/you/QueenPin backups, so nothing was saved. Ask the user for it.");
  const { before, changed } = await saveSettings(change, settings, false);
  const warnings = [
    ...(autoBackupsKept !== undefined && autoBackupsKept < before.autoBackupsKept ? ["QueenPin deletes automatic backups beyond this number the next time it takes one."] : []),
    ...(autoBackupIntervalDays === 0 ? ["QueenPin stops backing up by itself."] : []),
    ...(backupDir === undefined ? [] : ["Copies of the whole workspace, finance included, go to this folder from now on. Existing backups stay where they are."]),
  ];
  return {
    shown: { changed, ...(warnings.length === 0 ? {} : { warnings }), effect: "Flags and figures across the portfolio follow these settings at once.", toReverse: 'Change them back to the values under "before". QueenPin\'s history says only that settings changed, so this answer is the only record of the old ones.' },
    question: [...settingsQuestion(changed), ...warnings.map((warning) => `- ${warning}`)].join("\n"),
    whenSaved: {},
  };
};

const WORK: Record<Request["action"], Work> = { promote_scenario: promote, discard_scenario: discard, remove_unavailability: removeUnavailability, change_settings: changeSettings };

export const previewPlanOrSettings = changeTool({
  name: "preview_plan_or_settings",
  title: "Preview settling a scenario, deleting leave, or new settings",
  description:
    "The first step of a change that needs the user's confirmation. It only shows what would change: confirm_change then saves it. promote_scenario: puts a what-if scenario into the real plan from today, and records the decision. discard_scenario: closes one without using it. remove_unavailability: deletes a period of leave or reduced capacity. change_settings: QueenPin's thresholds, display and backups, which affect every flag and figure.",
  input,
  annotations: { readOnlyHint: true, openWorldHint: false },
  run: (context, request) => {
    checkFields(FIELDS, request.action, request);
    return preview(context, { work: (change) => WORK[request.action](change, request) });
  },
});
