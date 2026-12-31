// Risks & Decisions: the risk register, the decision log and the evidence repository.
import { z } from "zod";
import { filterDecisions } from "@/domain/decision-log";
import { EVIDENCE_SUPPORT_TYPES, filterEvidence } from "@/domain/evidence";
import { compareRisks, isCriticalRisk, isPastReview } from "@/domain/risks";
import { DECISION_CATEGORIES, EVIDENCE_KINDS } from "@/domain/vocabulary";
import { listEvidence } from "@/server/queries/evidence";
import { getDecisionLog, getRiskRegister } from "@/server/queries/register";
import { checkFilter, page, paging, readTool, revisionFor, ToolInputError, WORK } from "./shared.mts";
import { decisionView, evidenceView, refView, riskView } from "./views.mts";

const hasWords = (query: string, texts: readonly (string | null)[]) => query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => texts.join(" ").toLowerCase().includes(word));

const FILTER_OF = { riskState: "risks", decisionType: "decisions", evidenceKind: "evidence", evidenceSupports: "evidence", evidenceAge: "evidence", includeArchivedEvidence: "evidence" } as const;

export const getRegister = readTool({
  name: "get_register",
  title: "Risks, decisions and evidence",
  description:
    'Registers across the whole portfolio. "risks": highest score first, live ones unless you ask for closed or archived. "decisions": every gate and other decision with its rationale, newest first, corrections and archived work included. "evidence": what supports each item, newest first. A filter for another register is refused.',
  input: z.strictObject({
    register: z.enum(["risks", "decisions", "evidence"]),
    query: z.string().trim().default("").describe("Words to look for in the text"),
    workItemId: z.string().optional().describe("Only records on this objective or project itself. For all its evidence, use get_work_item"),
    riskState: z.enum(["live", "critical", "past_review", "closed", "archived"]).optional().describe("risks: which ones. Default: live"),
    decisionType: z.enum(["gate", ...DECISION_CATEGORIES]).optional().describe("decisions: gate decisions, or one category of the others"),
    evidenceKind: z.enum(EVIDENCE_KINDS).optional().describe("evidence: only this kind"),
    evidenceSupports: z.enum(EVIDENCE_SUPPORT_TYPES).optional().describe("evidence: only what supports this type of item. hypothesis means an approach"),
    evidenceAge: z.enum(["recent", "older"]).optional().describe("evidence: against the days after which work counts as stale"),
    includeArchivedEvidence: z.boolean().default(false),
    ...paging(20),
  }),
  run: (session, input) => {
    const { db, settings, today } = session;
    const { query, workItemId, register, riskState = "live" } = input;
    for (const [name, home] of Object.entries(FILTER_OF)) {
      const value = input[name as keyof typeof FILTER_OF];
      if (home !== register && value !== undefined && value !== false) throw new ToolInputError(`${name} applies only to the ${home} register. Leave it out, or ask for that register.`);
    }
    // The risk register leaves out archived work. The other two keep it, as history.
    checkFilter(db, workItemId, WORK, { hasArchived: register !== "risks" });
    const onItem = (id: string | undefined) => workItemId === undefined || id === workItemId;
    if (register === "decisions") {
      const found = filterDecisions(getDecisionLog(db), query, input.decisionType ?? null).filter((row) => onItem(row.workItem?.id));
      return { register, ...page(found.map(decisionView), input) };
    }
    if (register === "evidence") {
      const filter = { query, kind: input.evidenceKind ?? null, supports: input.evidenceSupports ?? null, age: input.evidenceAge ?? null, includeArchived: input.includeArchivedEvidence };
      const found = filterEvidence(listEvidence(db), filter, today, settings.staleAfterDays).filter((row) => workItemId === undefined || row.supports.some((support) => support.id === workItemId));
      return { register, ...page(found.map((row) => ({ ...evidenceView(row), supports: row.supports.map(({ type, id, name }) => ({ type: type === "hypothesis" ? "approach" : type, id, name })), ...revisionFor(session, "evidence", row.id) })), input) };
    }
    const all = getRiskRegister(db).sort(compareRisks);
    const active = all.filter((risk) => !risk.isArchived);
    const live = active.filter((risk) => risk.status !== "closed");
    const wanted = {
      live,
      critical: live.filter((risk) => isCriticalRisk(risk, settings.criticalRiskScore)),
      past_review: live.filter((risk) => isPastReview(risk, today)),
      closed: active.filter((risk) => risk.status === "closed"),
      archived: all.filter((risk) => risk.isArchived),
    }[riskState];
    const found = wanted.filter((risk) => onItem(risk.workItemId) && hasWords(query, [risk.description, risk.mitigation, risk.ownerName, risk.workItem.name]));
    return { register, showing: riskState, criticalFromScore: settings.criticalRiskScore, ...page(found.map((risk) => ({ ...riskView(session, risk), workItem: refView(risk.workItem), ...revisionFor(session, "risk", risk.id) })), input) };
  },
});
