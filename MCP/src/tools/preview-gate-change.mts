import { z } from "zod";
import { addCriterionAction, addEvidenceAction, lockCriteriaAction, recordDecisionAction, releaseAllocationsAction, resolveConditionAction } from "@/app/gates/actions";
import { localCalendarDate } from "@/domain/calendar-date";
import { latestDecision, openConditions } from "@/domain/gate-status";
import { EVIDENCE_KINDS, GATE_OUTCOMES } from "@/domain/vocabulary";
import type { GateDetail } from "@/server/queries/details";
import { getSettings } from "@/server/queries/settings";
import { EVIDENCE_LABELS, OUTCOME_LABELS } from "@/ui/labels";
import { ChangeRefused, type Change } from "../changes.mts";
import { quoted, type Effect } from "../previews.mts";
import { bothUnits, recordToChange, refuseArchived, toForm } from "../records.mts";
import { revisionOf } from "../revision.mts";
import { changeTool, checkFields, DECIDED_BY, decider, oneToALine, optionalDate, preview, REVISION, type FieldsByAction } from "./change-tool.mts";
import { readGate } from "./save-gate.mts";
import { gateView } from "./views.mts";

const input = z.strictObject({
  action: z.enum(["record_decision", "correct_decision", "add_criterion", "lock_criteria", "add_evidence", "resolve_condition", "release_people"]),
  id: z.string().describe("The gate"),
  revision: REVISION,
  decisionId: z.string().optional().describe("correct_decision: the record that's wrong"),
  outcome: z.enum(GATE_OUTCOMES).optional().describe("The decision"),
  rationale: z.string().optional().describe("The decision: why, as the user put it. Never make one up"),
  decidedBy: DECIDED_BY,
  conditions: z.array(z.string()).default([]).describe("The decision: only for conditional_go, which needs at least one"),
  resourcesAuthorised: z.string().optional().describe("The decision: resources for the next stage"),
  nextReviewDate: optionalDate("The decision: when to look at it again. A deferred gate comes back on this date"),
  criterion: z.string().optional().describe("add_criterion"),
  evidence: z.strictObject({ title: z.string(), kind: z.enum(EVIDENCE_KINDS).default("summary"), location: z.string().default("").describe("A web address or file location"), summary: z.string().default("") }).optional().describe("add_evidence"),
  conditionId: z.string().optional().describe("resolve_condition: an open one, from get_milestone_or_gate"),
  result: z.enum(["met", "waived"]).optional().describe("resolve_condition"),
  note: z.string().optional().describe("resolve_condition"),
  date: optionalDate("The day it was decided, the condition was settled, or the evidence was found"),
  reason: z.string().optional().describe("correct_decision: what was wrong. add_criterion: needed once the criteria are locked. As the user put it: if they gave none, ask"),
  clear: z.array(z.enum(["nextReviewDate"])).default([]).describe("correct_decision: fields to leave empty"),
});
type Request = z.output<typeof input>;
type Action = Request["action"];

const DECISION = ["outcome", "rationale", "decidedBy", "date", "conditions", "resourcesAuthorised", "nextReviewDate"] as const;
const FIELDS: FieldsByAction<Action, keyof Request> = {
  record_decision: { needs: ["outcome", "rationale", "decidedBy", "date"], allows: [...DECISION] },
  correct_decision: { needs: ["decisionId", "reason"], allows: [...DECISION, "clear"] },
  add_criterion: { needs: ["criterion"], allows: ["reason"] },
  lock_criteria: { needs: [], allows: [] },
  add_evidence: { needs: ["evidence", "date"], allows: [] },
  resolve_condition: { needs: ["conditionId", "result", "date"], allows: ["note"] },
  release_people: { needs: [], allows: [] },
};

type Work = (change: Change, request: Request, gate: GateDetail) => Promise<Omit<Effect, "whenSaved">>;

const PERMANENT = "Your AI prepared this. It can't be deleted afterwards.";
const today = () => localCalendarDate(new Date());

/** Where the gate stands, in the words of the read tools. */
function standing(gate: GateDetail) {
  const { status, decisionDue, latestDecision } = gateView(gate, today());
  return { status, decisionDue, latestDecision };
}

interface Decision {
  outcome: (typeof GATE_OUTCOMES)[number];
  rationale: string;
  resourcesAuthorised: string;
  nextReviewDate: string | null;
  decidedBy: { id: string | null; name: string };
  decidedOn: string;
  conditions: readonly string[];
}

/** Records a decision, or a correction of one, and says where that leaves the gate. */
async function decide(change: Change, gate: GateDetail, decision: Decision, correction: { supersedesId: string; correctionReason: string } | null) {
  const { decidedBy, conditions, ...rest } = decision;
  await change.run(recordDecisionAction, toForm({ id: gate.id, ...rest, decidedById: decidedBy.id, conditions: oneToALine(conditions, "condition"), ...correction }));
  const after = readGate(change, gate.id);
  // QueenPin follows only the conditions of the decision that counts.
  const noLongerTracked = openConditions(gate.decisions, gate.conditions).map((row) => gate.conditions.find(({ id }) => id === row.id)?.description ?? "");
  return {
    recorded: { ...rest, outcome: OUTCOME_LABELS[rest.outcome], decidedBy: decidedBy.name, conditions },
    gate: { before: standing(gate), after: standing(after) },
    also: {
      ...(gate.criteriaLockedAt === null ? { criteriaNotLocked: "The acceptance criteria aren't locked, so more could still be added without a mark." } : {}),
      ...(noLongerTracked.length === 0 ? {} : { noLongerTracked }),
    },
    alsoAsked: [...(gate.criteriaLockedAt === null ? ["- The acceptance criteria aren't locked, so more could still be added without a mark."] : []), ...noLongerTracked.map((condition) => `- No longer tracked: the open condition ${quoted(condition)}`)],
  };
}

const decisionLines = ({ outcome, rationale, resourcesAuthorised, nextReviewDate, decidedBy, decidedOn, conditions }: Decision) => [
  `- Outcome: ${OUTCOME_LABELS[outcome]}`,
  `- Rationale: ${quoted(rationale)}`,
  `- Decided by: ${decidedBy.id === null ? "not recorded" : quoted(decidedBy.name)}, on ${decidedOn}`,
  ...conditions.map((condition) => `- Condition: ${quoted(condition)}`),
  ...(resourcesAuthorised === "" ? [] : [`- Resources authorised: ${quoted(resourcesAuthorised)}`]),
  ...(nextReviewDate === null ? [] : [`- Next review: ${nextReviewDate}`]),
];

const recordDecision: Work = async (change, request, gate) => {
  const { outcome = "go", rationale = "", decidedBy = "", date = "", conditions, resourcesAuthorised = "", nextReviewDate = null } = request;
  const decision: Decision = { outcome, rationale, resourcesAuthorised, nextReviewDate, decidedBy: decider(change.db, decidedBy), decidedOn: date, conditions };
  const { recorded, gate: positions, also, alsoAsked } = await decide(change, gate, decision, null);
  const isEnding = outcome === "no_go" || outcome === "pivot";
  return {
    shown: {
      gate: gate.name,
      belongsTo: gate.parent?.name ?? null,
      decision: recorded,
      standing: positions,
      ...also,
      permanent: "A decision can't be edited or deleted. A mistake is corrected by another record, and both stay visible.",
      changesNothingElse: isEnding
        ? `The work carries on as planned until someone changes it. Ask the user whether to release its people (${gate.allocationsToday} bookings today) with release_people, change its status, or archive it.`
        : "The work's status, dates and people stay as they are.",
    },
    question: [`Record a decision at the gate ${quoted(gate.name)}? ${PERMANENT}`, ...decisionLines(decision), ...alsoAsked].join("\n"),
  };
};

const correctDecision: Work = async (change, request, gate) => {
  const { decisionId = "", reason = "", decidedBy, date, clear, conditions } = request;
  const wrong = gate.decisions.find((row) => row.id === decisionId);
  if (wrong === undefined) throw new ChangeRefused(`"${gate.name}" has no decision with that id, so nothing was saved. Read the gate again with get_milestone_or_gate.`);
  if (gate.decisions.some((row) => row.supersedesId === decisionId)) throw new ChangeRefused("That record has already been corrected, so nothing was saved. Correct the later record that replaced it.");
  const given = [request.outcome, request.rationale, request.resourcesAuthorised, request.nextReviewDate, decidedBy, date].some((value) => value !== undefined) || conditions.length + clear.length > 0;
  if (!given) throw new ChangeRefused("Nothing in the correction differs from the record, so nothing was saved. Send the fields that were wrong.");
  const old = gate.conditions.filter((row) => row.decisionId === decisionId);
  const outcome = request.outcome ?? wrong.outcome;
  if (outcome === "conditional_go" && conditions.length === 0) {
    throw new ChangeRefused(`A corrected CONDITIONAL GO has to state its conditions again, and each starts open. Nothing was saved. The record being corrected has: ${old.map((row) => `"${row.description}" (${row.status})`).join(", ") || "none"}.`);
  }
  const decision: Decision = {
    outcome,
    rationale: request.rationale ?? wrong.rationale,
    resourcesAuthorised: request.resourcesAuthorised ?? wrong.resourcesAuthorised,
    nextReviewDate: clear.includes("nextReviewDate") ? null : (request.nextReviewDate ?? wrong.nextReviewDate),
    decidedBy: decidedBy === undefined ? { id: wrong.decidedById, name: wrong.decidedBy ?? "Not recorded" } : decider(change.db, decidedBy),
    decidedOn: date ?? wrong.decidedOn,
    conditions,
  };
  const { recorded, gate: positions, also, alsoAsked } = await decide(change, gate, decision, { supersedesId: decisionId, correctionReason: reason });
  return {
    shown: {
      gate: gate.name,
      corrects: { outcome: OUTCOME_LABELS[wrong.outcome], rationale: wrong.rationale, resourcesAuthorised: wrong.resourcesAuthorised, nextReviewDate: wrong.nextReviewDate, decidedBy: wrong.decidedBy ?? "Not recorded", decidedOn: wrong.decidedOn, conditions: old.map((row) => `${row.description} (${row.status})`) },
      correction: recorded,
      reason,
      standing: positions,
      ...also,
      permanent: "The first record stays visible, marked as corrected, and the correction is the one that counts. Neither can be edited or deleted.",
    },
    question: [
      `Correct a decision at the gate ${quoted(gate.name)}? ${PERMANENT} The first record stays visible.`,
      `- The record being corrected: ${OUTCOME_LABELS[wrong.outcome]} on ${wrong.decidedOn}, ${quoted(wrong.rationale)}`,
      ...decisionLines(decision),
      `- Reason for the correction: ${quoted(reason)}`,
      ...alsoAsked,
    ].join("\n"),
  };
};

/** Criteria still in force, as the gate's own page works them out. */
function criteriaInForce({ criteria }: GateDetail): string[] {
  const replaced = new Set(criteria.map((row) => row.supersedesId));
  return criteria.filter((row) => !row.isWithdrawn && !replaced.has(row.id)).map((row) => row.description);
}

const addCriterion: Work = async (change, { criterion = "", reason }, gate) => {
  const isLocked = gate.criteriaLockedAt !== null;
  if (isLocked && !reason?.trim()) throw new ChangeRefused(`The acceptance criteria of "${gate.name}" are locked, so those on record can't be edited or removed. One can be added after the lock, with a reason, and it stays marked as added late. Nothing was saved. Ask the user whether they want that, and why.`);
  await change.run(addCriterionAction, toForm({ id: gate.id, description: criterion, ...(isLocked ? { postHocReason: reason } : {}) }));
  return {
    shown: {
      gate: gate.name,
      newCriterion: criterion,
      alreadyInForce: criteriaInForce(gate),
      ...(isLocked ? { addedAfterLocking: true, reason } : {}),
      ...(!isLocked && reason !== undefined ? { note: "QueenPin keeps a reason only for a criterion added after the lock, so this one won't be saved." } : {}),
      permanent: isLocked ? "It will be marked for good as added after the lock. Criteria can't be edited or deleted." : "Criteria can't be edited or deleted, only added to.",
    },
    question: [`Add an acceptance criterion to the gate ${quoted(gate.name)}${isLocked ? ", after its criteria were locked" : ""}? ${PERMANENT}`, `- Criterion: ${quoted(criterion)}`, ...(isLocked ? [`- Reason: ${quoted(reason ?? "")}`, "- It will be marked as added late."] : [])].join("\n"),
  };
};

const lockCriteria: Work = async (change, _request, gate) => {
  if (gate.criteriaLockedAt !== null) throw new ChangeRefused(`The acceptance criteria of "${gate.name}" are already locked, so nothing was saved.`);
  await change.run(lockCriteriaAction, toForm({ id: gate.id }));
  const criteria = criteriaInForce(gate);
  return {
    shown: { gate: gate.name, criteriaLocked: { before: false, after: true }, criteria, permanent: "A lock can't be undone. A criterion added later needs a reason and stays marked as added late." },
    question: [`Lock the acceptance criteria of the gate ${quoted(gate.name)}? Your AI prepared this. A lock can't be undone.`, ...(criteria.length === 0 ? ["- It has no criteria yet."] : criteria.map((criterion) => `- ${quoted(criterion)}`))].join("\n"),
  };
};

const addEvidence: Work = async (change, { evidence, date = "" }, gate) => {
  if (evidence === undefined) throw new Error("checkFields lets no request through without evidence");
  const locksNow = gate.criteriaLockedAt === null;
  const isRepeat = gate.evidence.some((row) => !row.isArchived && row.title.trim().toLowerCase() === evidence.title.trim().toLowerCase());
  const { title, kind, location, summary } = evidence;
  await change.run(addEvidenceAction, toForm({ targetKind: "gateId", targetId: gate.id, kind, title, uri: location, summary, recordedOn: date }));
  return {
    shown: {
      gate: gate.name,
      evidence: { title, kind: EVIDENCE_LABELS[kind], location: location || null, summary, recordedOn: date },
      ...(isRepeat ? { check: "This gate already has evidence with that title. Make sure the user wants a second record." } : {}),
      ...(locksNow ? { criteriaLocked: { before: false, after: true }, criteria: criteriaInForce(gate) } : {}),
      permanent: locksNow ? "This is the gate's first evidence, so it locks the acceptance criteria for good. The evidence itself can be corrected or archived." : "The evidence can be corrected or archived, but not deleted.",
    },
    question: [
      `Add evidence to the gate ${quoted(gate.name)}? Your AI prepared this.${locksNow ? " It locks the gate's acceptance criteria, which can't be undone." : ""}`,
      `- Evidence: ${quoted(title)}, found on ${date}`,
      ...(summary === "" ? [] : [`- Summary: ${quoted(summary)}`]),
      ...(location === "" ? [] : [`- Location: ${quoted(location)}`]),
      ...(locksNow ? criteriaInForce(gate).map((criterion) => `- Criterion to be locked: ${quoted(criterion)}`) : []),
    ].join("\n"),
  };
};

const resolveCondition: Work = async (change, { conditionId = "", result = "met", date = "", note = "" }, gate) => {
  const open = openConditions(gate.decisions, gate.conditions);
  const condition = open.find((row) => row.id === conditionId);
  if (condition === undefined) throw new ChangeRefused(`"${gate.name}" has no open condition with that id, so nothing was saved. Open now: ${open.map((row) => `"${row.description}" (${row.id})`).join(", ") || "none"}.`);
  await change.run(resolveConditionAction, toForm({ conditionId, status: result, resolvedOn: date, note }));
  return {
    shown: { gate: gate.name, condition: condition.description, status: { before: "Open", after: result === "met" ? "Met" : "Waived" }, on: date, note, stillOpen: open.filter((row) => row.id !== conditionId).map((row) => row.description), permanent: "QueenPin has no way to open it again." },
    question: [`Mark a condition of the gate ${quoted(gate.name)} as ${result}? Your AI prepared this. It can't be opened again.`, `- Condition: ${quoted(condition.description)}`, `- On: ${date}`, ...(note === "" ? [] : [`- Note: ${quoted(note)}`])].join("\n"),
  };
};

/** Everyone booked on the work from today on. */
function bookedOn({ db, sqlite }: Change, workItemId: string) {
  const settings = getSettings(db);
  return sqlite
    .prepare<unknown[], { name: string; startDate: string; endDate: string | null; mfte: number }>(
      "SELECT p.name, a.start_date AS startDate, a.end_date AS endDate, a.mfte FROM allocation a JOIN person p ON p.id = a.person_id WHERE a.work_item_id = ? AND a.scenario_id IS NULL AND (a.end_date IS NULL OR a.end_date >= ?) ORDER BY p.name, a.start_date",
    )
    .all(workItemId, today())
    .map((row) => ({ person: row.name, amount: bothUnits(row.mfte, settings), from: row.startDate, to: row.endDate }));
}

const releasePeople: Work = async (change, _request, gate) => {
  const outcome = latestDecision(gate.decisions)?.outcome;
  const { parent } = gate;
  if ((outcome !== "no_go" && outcome !== "pivot") || parent === null) throw new ChangeRefused(`QueenPin releases people from a gate only after a NO-GO or PIVOT, and the latest decision at "${gate.name}" is ${outcome === undefined ? "not made yet" : OUTCOME_LABELS[outcome]}. Nothing was saved. set_capacity changes one person's time.`);
  if (gate.allocationsToday === 0) throw new ChangeRefused(`Nobody is booked on "${parent.name}" today, so there is nobody to release and nothing was saved.`);
  const before = bookedOn(change, parent.id);
  await change.run(releaseAllocationsAction, toForm({ workItemId: parent.id }));
  return {
    shown: { workItem: { type: parent.kind, id: parent.id, name: parent.name }, bookedFromToday: { before, after: bookedOn(change, parent.id) }, effect: "Everyone's planned time on this work ends yesterday, and bookings that haven't started are removed. What was planned before today stays on record. To undo it, each booking has to be made again with set_capacity." },
    question: [`Release everyone from ${quoted(parent.name)}, from today? Your AI prepared this. To undo it, each booking has to be made again.`, ...before.map((row) => `- ${quoted(row.person)}: ${row.amount}, ${row.from} to ${row.to ?? "no end"}`)].join("\n"),
  };
};

const WORK: Record<Action, Work> = { record_decision: recordDecision, correct_decision: correctDecision, add_criterion: addCriterion, lock_criteria: lockCriteria, add_evidence: addEvidence, resolve_condition: resolveCondition, release_people: releasePeople };

export const previewGateChange = changeTool({
  name: "preview_gate_change",
  title: "Preview a decision or another permanent change at a gate",
  description:
    "The first step of a permanent change at a decision gate. It only shows what would change: confirm_change then saves it. record_decision: what the people responsible decided, never your own judgement. correct_decision: replaces a wrong record, which stays visible; send only the fields that were wrong. add_criterion. lock_criteria. add_evidence: a gate's first evidence locks its criteria for good. resolve_condition: one a CONDITIONAL GO carries. release_people: after a NO-GO or PIVOT, ends everyone's planned time on the work from today. Criteria and decisions on record can't be edited.",
  input,
  annotations: { readOnlyHint: true, openWorldHint: false },
  run: (context, request) => {
    checkFields(FIELDS, request.action, request, ["id", "revision"]);
    return preview(context, {
      work: async (change) => {
        refuseArchived(recordToChange(change, ["gate"], request.id, request.revision));
        const effect = await WORK[request.action](change, request, readGate(change, request.id));
        return { ...effect, whenSaved: { id: request.id, revision: revisionOf(change.sqlite, "gate", request.id) } };
      },
    });
  },
});
