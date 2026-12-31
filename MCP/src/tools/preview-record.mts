import { z } from "zod";
import { reviseObjectiveAction } from "@/app/objectives/actions";
import { closeRiskAction, linkEvidenceAction, recordLogDecisionAction } from "@/app/risks-decisions/actions";
import type { VersionDiff } from "@/domain/version-diff";
import { DECISION_CATEGORIES } from "@/domain/vocabulary";
import type { Db } from "@/server/db/client";
import { getGateDetail, listWorkItemRefs, type DecisionEntry } from "@/server/queries/details";
import { listEvidence, listEvidenceTargets } from "@/server/queries/evidence";
import { getDecisionLog } from "@/server/queries/register";
import { DECISION_CATEGORY_LABELS } from "@/ui/labels";
import { ChangeRefused, type Change } from "../changes.mts";
import { diffOfLatest, exactValue, formOf, readObjective, substanceOf, type Criterion, type Substance } from "../objectives.mts";
import { quoted, type Effect } from "../previews.mts";
import { findRecord, recordToChange, refuseArchived, stateOf, toForm } from "../records.mts";
import { revisionOf } from "../revision.mts";
import { changeTool, checkFields, DECIDED_BY, decider, optionalDate, preview, REVISION, type FieldsByAction } from "./change-tool.mts";
import { evidenceTarget } from "./save-evidence.mts";

const metric = z.string().describe("What is measured");
const value = z.number().optional();

const input = z.strictObject({
  action: z.enum(["revise_objective", "close_risk", "record_decision", "correct_decision", "link_evidence"]),
  id: z.string().optional().describe("The objective, risk or evidence. correct_decision: the decision, from get_register. Not for record_decision"),
  revision: REVISION.optional().describe("revise_objective, close_risk, link_evidence: from the tool that reads the record"),
  description: z.string().optional().describe("revise_objective: the whole new text"),
  rationale: z.string().optional().describe("revise_objective: the whole new text. A decision: why it was made, as the user put it"),
  targetOutcome: z.string().optional().describe("revise_objective: the whole new text"),
  changeCriteria: z.array(z.strictObject({ criterionId: z.string(), metric: metric.optional(), unit: z.string().optional(), baseline: value, target: value, clear: z.array(z.enum(["baseline", "target"])).default([]).describe("Values to leave empty") })).default([]).describe('revise_objective. Criterion ids come from get_work_item, in its "progress" section. Send only what changes'),
  addCriteria: z.array(z.strictObject({ metric, unit: z.string().default(""), baseline: value, target: value })).default([]).describe("revise_objective"),
  removeCriteria: z.array(z.string()).default([]).describe("revise_objective: criterion ids"),
  title: z.string().optional().describe("A decision: what was decided"),
  category: z.enum(DECISION_CATEGORIES).optional().describe("A decision"),
  workItemId: z.string().optional().describe("A decision: the objective or project it concerns, if it's about one"),
  decidedBy: DECIDED_BY,
  decidedOn: optionalDate("A decision: the day it was made"),
  supportsId: z.string().optional().describe("link_evidence: the objective, project, milestone, gate or approach it also supports"),
  reason: z.string().optional().describe("Why, as the user put it: never make one up. close_risk and correct_decision need one, so ask. revise_objective can go without"),
});
type Request = z.output<typeof input>;

const DECISION = ["title", "category", "workItemId", "rationale", "decidedBy", "decidedOn"] as const;
const FIELDS_OF: FieldsByAction<Request["action"], keyof Request> = {
  record_decision: { needs: ["title", "category", "rationale", "decidedBy", "decidedOn"], allows: ["workItemId"] },
  correct_decision: { needs: ["id", "reason"], allows: [...DECISION] },
  link_evidence: { needs: ["id", "revision", "supportsId"], allows: [] },
  revise_objective: { needs: ["id", "revision"], allows: ["description", "rationale", "targetOutcome", "changeCriteria", "addCriteria", "removeCriteria", "reason"] },
  close_risk: { needs: ["id", "revision", "reason"], allows: [] },
};

const present = <T extends object>(values: T) => Object.fromEntries(Object.entries(values).filter(([, given]) => given !== undefined)) as { [Key in keyof T]: Exclude<T[Key], undefined> };

/** Every criterion that isn't named stays as it is, so none can be lost by being left out. */
function revised(current: Substance, request: Request): Substance {
  const { changeCriteria, addCriteria, removeCriteria, description, rationale, targetOutcome } = request;
  const named = [...changeCriteria.map((row) => row.criterionId), ...removeCriteria];
  const unknown = named.find((id) => !current.criteria.some((row) => row.criterionId === id));
  if (unknown !== undefined) throw new ChangeRefused(`This objective has no current success criterion with id ${unknown}. Read them with get_work_item, section "progress".`);
  if (new Set(named).size < named.length) throw new ChangeRefused("The same criterion is named more than once. Change it or remove it, once.");
  const both = changeCriteria.find((edit) => edit.clear.some((field) => edit[field] !== undefined));
  if (both !== undefined) throw new ChangeRefused(`Criterion ${both.criterionId} has a value both given and cleared. Send one or the other.`);
  const edited = (row: Criterion): Criterion => {
    const edit = changeCriteria.find((candidate) => candidate.criterionId === row.criterionId);
    if (edit === undefined) return row;
    const { clear, ...given } = edit;
    return { ...row, ...present(given), ...Object.fromEntries(clear.map((field) => [field, null])) };
  };
  const kept = current.criteria
    .filter((row) => row.criterionId === null || !removeCriteria.includes(row.criterionId))
    .map(edited);
  const added = addCriteria.map((row): Criterion => ({ criterionId: null, metric: row.metric, unit: row.unit, baseline: row.baseline ?? null, target: row.target ?? null }));
  return { ...current, ...present({ description, rationale, targetOutcome }), criteria: [...kept, ...added] };
}

const FIELDS = { description: "Description", rationale: "Rationale", targetOutcome: "Target outcome" } as const;

function changesIn(diff: VersionDiff) {
  const whole = (row: VersionDiff["addedCriteria"][number]) => ({ metric: row.metric, baseline: exactValue(row.baselineValue, row.unit), target: exactValue(row.targetValue, row.unit) });
  return {
    texts: diff.textChanges.map((change) => ({ field: FIELDS[change.field], before: change.before, after: change.after })),
    criteriaAdded: diff.addedCriteria.map(whole),
    criteriaRemoved: diff.removedCriteria.map(whole),
    criteriaChanged: diff.changedCriteria.map((change) => ({
      metric: change.metric,
      ...(change.previousMetric === null ? {} : { previousName: change.previousMetric }),
      ...(change.unit === change.previousUnit ? {} : { unit: { before: change.previousUnit || "none", after: change.unit || "none" } }),
      ...(change.baseline === null ? {} : { baseline: { before: exactValue(change.baseline.before, change.previousUnit), after: exactValue(change.baseline.after, change.unit) } }),
      ...(change.target === null ? {} : { target: { before: exactValue(change.target.before, change.previousUnit), after: exactValue(change.target.after, change.unit) } }),
    })),
    targetMoved: diff.targetMoved,
  };
}

function questionFor(name: string, version: number, changes: ReturnType<typeof changesIn>, reason: string | null): string {
  const fromTo = ({ before, after }: { before: string; after: string }) => `${quoted(before)} becomes ${quoted(after)}`;
  const criterion = (row: { metric: string; baseline: string; target: string }) => `${quoted(row.metric)}, baseline ${quoted(row.baseline)}, target ${quoted(row.target)}`;
  return [
    `Save version ${version} of the objective ${quoted(name)}? Your AI prepared this. It can't be deleted afterwards.`,
    ...changes.texts.map((change) => `- ${change.field}: ${fromTo(change)}`),
    ...changes.criteriaAdded.map((row) => `- New success criterion: ${criterion(row)}`),
    ...changes.criteriaRemoved.map((row) => `- Success criterion removed: ${criterion(row)}`),
    ...changes.criteriaChanged.map(
      (row) => `- Success criterion ${quoted(row.metric)}: ${[row.previousName === undefined ? null : `was called ${quoted(row.previousName)}`, row.unit && `unit ${fromTo(row.unit)}`, row.baseline && `baseline ${fromTo(row.baseline)}`, row.target && `target ${fromTo(row.target)}`].filter(Boolean).join("; ")}`,
    ),
    `- Reason: ${reason === null ? "none given" : quoted(reason)}`,
  ].join("\n");
}

/** What was set against an earlier version, and will go on pointing at it. */
function tiedToEarlierVersions(db: Db, id: string) {
  const { gates, evidence } = readObjective(db, id);
  return { gates: gates.filter((row) => !row.isArchived).map((row) => row.name), evidence: evidence.filter((row) => !row.isArchived && row.versionNo !== null).map((row) => ({ title: row.title, version: row.versionNo })) };
}

async function revise(change: Change, request: Request): Promise<Effect> {
  const { id = "", revision = "" } = request;
  refuseArchived(recordToChange(change, ["objective"], id, revision));
  const before = readObjective(change.db, id);
  const reason = request.reason?.trim() ? request.reason.trim() : null;
  await change.run(reviseObjectiveAction, formOf({ id, substance: revised(substanceOf(before), request), reason }));
  const diff = diffOfLatest(before, readObjective(change.db, id));
  if (diff.isEmpty) throw new ChangeRefused(`"${before.ref.name}" already says this, so there is nothing to revise.`);
  const changes = changesIn(diff);
  return {
    shown: {
      objective: before.ref.name,
      version: { before: diff.fromVersion, after: diff.toVersion },
      changes,
      reason: reason ?? "None given. The version history will show that, and a reason can't be added later.",
      permanent: `Version ${diff.toVersion} can't be edited or deleted. Changing it back would be version ${diff.toVersion + 1}.`,
      keepsItsEarlierVersion: tiedToEarlierVersions(change.db, id),
    },
    question: questionFor(before.ref.name, diff.toVersion, changes, reason),
    whenSaved: { id, revision: revisionOf(change.sqlite, "objective", id) },
  };
}

async function closeRisk(change: Change, { id = "", revision = "", reason = "" }: Request): Promise<Effect> {
  const risk = recordToChange(change, ["risk"], id, revision);
  refuseArchived(risk);
  await change.run(closeRiskAction, toForm({ id, reason }));
  return {
    shown: { risk: risk.name, status: { before: risk.view.status, after: stateOf(change, "risk", id).view.status }, reason, effect: "It leaves the live risks and raises no more flags, but stays on record. It can be reopened by setting its status with save_risk." },
    question: [`Close the risk ${quoted(risk.name)}? Your AI prepared this. It stays on record and can be reopened.`, `- Reason: ${quoted(reason)}`].join("\n"),
    whenSaved: { id, revision: revisionOf(change.sqlite, "risk", id) },
  };
}

/** Decisions on this or that piece of work: the app offers only what isn't archived. */
function concerning(change: Change, workItemId: string): string {
  const found = listWorkItemRefs(change.db).find((item) => item.id === workItemId);
  if (found !== undefined) return found.name;
  refuseArchived(findRecord(change, ["objective", "project"], workItemId));
  throw new Error(`${workItemId} is neither listed nor archived`);
}

function decisionToCorrect({ db }: Change, id: string): DecisionEntry {
  const found = getDecisionLog(db).find((row) => row.id === id);
  if (found === undefined) throw new ChangeRefused('There is no decision with that id, so nothing was saved. Find it with get_register, register "decisions".');
  if (found.kind === "gate") throw new ChangeRefused("That decision was made at a gate, so it's corrected with preview_gate_change. Nothing was saved.");
  if (found.isCorrected) throw new ChangeRefused("That record has already been corrected, so nothing was saved. Correct the later record that replaced it.");
  return found;
}

async function logDecision(change: Change, request: Request): Promise<Effect> {
  const { reason = "", title, category, workItemId, rationale, decidedBy, decidedOn } = request;
  const wrong = request.action === "correct_decision" ? decisionToCorrect(change, request.id ?? "") : null;
  if (wrong !== null && [title, category, workItemId, rationale, decidedBy, decidedOn].every((given) => given === undefined)) throw new ChangeRefused("Nothing in the correction differs from the record, so nothing was saved. Send the fields that were wrong.");
  const about = workItemId ?? wrong?.workItem?.id ?? null;
  const who = decidedBy === undefined ? { id: wrong?.decidedById ?? null, name: wrong?.decidedBy ?? "Not recorded" } : decider(change.db, decidedBy);
  const values = { title: title ?? wrong?.title ?? "", category: category ?? wrong?.category ?? "other", rationale: rationale ?? wrong?.rationale ?? "", decidedOn: decidedOn ?? wrong?.decidedOn ?? "" };
  const workItem = workItemId === undefined ? (wrong?.workItemName ?? null) : concerning(change, workItemId);
  await change.run(recordLogDecisionAction, toForm({ ...values, workItemId: about, decidedById: who.id, ...(wrong === null ? {} : { supersedesId: wrong.id, correctionReason: reason }) }));
  const newId = change.sqlite.prepare("SELECT id FROM decision_log ORDER BY rowid DESC LIMIT 1").pluck().get();
  return {
    shown: {
      ...(wrong === null ? {} : { corrects: { title: wrong.title, category: wrong.category === null ? null : DECISION_CATEGORY_LABELS[wrong.category], workItem: wrong.workItemName, rationale: wrong.rationale, decidedBy: wrong.decidedBy ?? "Not recorded", decidedOn: wrong.decidedOn } }),
      decision: { title: values.title, category: DECISION_CATEGORY_LABELS[values.category], workItem: workItem ?? "The whole portfolio", rationale: values.rationale, decidedBy: who.name, decidedOn: values.decidedOn },
      ...(wrong === null ? {} : { reason }),
      permanent: wrong === null ? "A decision can't be edited or deleted. A mistake is corrected by another record, and both stay visible. Recording it changes nothing else." : "The first record stays visible, marked as corrected, and the correction is the one that counts.",
    },
    question: [
      wrong === null ? "Record this decision in the decision log? Your AI prepared this. It can't be deleted afterwards." : `Correct the decision ${quoted(wrong.title)}? Your AI prepared this. It can't be deleted afterwards, and the first record stays visible.`,
      `- Decision: ${quoted(values.title)}`,
      `- About: ${workItem === null ? "the whole portfolio" : quoted(workItem)}`,
      `- Rationale: ${quoted(values.rationale)}`,
      `- Decided by: ${who.id === null ? "not recorded" : quoted(who.name)}, on ${values.decidedOn}`,
      ...(wrong === null ? [] : [`- Reason for the correction: ${quoted(reason)}`]),
    ].join("\n"),
    whenSaved: { id: newId },
  };
}

async function linkEvidence(change: Change, { id = "", revision = "", supportsId = "" }: Request): Promise<Effect> {
  const evidence = recordToChange(change, ["evidence"], id, revision);
  refuseArchived(evidence);
  const { targetKind } = evidenceTarget(change, supportsId);
  const target = listEvidenceTargets(change.db).find((row) => row.value === `${targetKind}:${supportsId}`);
  if (target === undefined) throw new ChangeRefused("The work that item belongs to is archived, so new evidence can't be linked to it. Nothing was saved. The work can be brought back first, with archive_item.");
  const gate = targetKind === "gateId" ? getGateDetail(change.db, supportsId, "") : null;
  const locksNow = gate !== null && gate.criteriaLockedAt === null;
  await change.run(linkEvidenceAction, toForm({ id, target: target.value }));
  const criteria = gate?.criteria.map((row) => row.description) ?? [];
  return {
    shown: {
      evidence: evidence.name,
      alsoSupports: target.label,
      ...(locksNow ? { criteriaLocked: { before: false, after: true }, criteria } : {}),
      permanent: `A link can't be removed, because a gate decision may rest on it.${locksNow ? " This is the gate's first evidence, so it also locks the acceptance criteria for good." : ""}`,
    },
    question: [`Link the evidence ${quoted(evidence.name)} to something else? Your AI prepared this. A link can't be removed.`, `- It will also support: ${quoted(target.label)}`, ...(locksNow ? ["- This locks the gate's acceptance criteria, which can't be undone:", ...criteria.map((criterion) => `- ${quoted(criterion)}`)] : [])].join("\n"),
    whenSaved: { id, supports: listEvidence(change.db).find((row) => row.id === id)?.supports.map((row) => row.name), revision: revisionOf(change.sqlite, "evidence", id) },
  };
}

const WORK = { revise_objective: revise, close_risk: closeRisk, record_decision: logDecision, correct_decision: logDecision, link_evidence: linkEvidence };

export const previewRecord = changeTool({
  name: "preview_record",
  title: "Preview a revised objective, a decision or another lasting record",
  description:
    "The first step of a change that needs the user's confirmation. It only shows what would change: confirm_change then saves it. revise_objective: changes what an objective is for (its description, rationale, target outcome or success criteria). QueenPin keeps every version for good. Texts and criteria you don't mention stay as they are. close_risk: ends a risk, with a reason. record_decision: puts a decision that wasn't made at a gate into the decision log, once the user says it was made. correct_decision: replaces a wrong one, which stays visible; send only the fields that were wrong. link_evidence: makes evidence support something else too. For decisions at a gate, use preview_gate_change.",
  input,
  annotations: { readOnlyHint: true, openWorldHint: false },
  run: (context, request) => {
    checkFields(FIELDS_OF, request.action, request);
    return preview(context, { work: (change) => WORK[request.action](change, request) });
  },
});
