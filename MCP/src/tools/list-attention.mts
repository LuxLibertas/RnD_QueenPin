// The Attention page and the dashboard's list of decisions, with the reasons QueenPin gives for each.
import { z } from "zod";
import { buildAttention, type AttentionGroup, type AttentionItem } from "@/domain/attention";
import { severityCounts } from "@/domain/dashboard-summary";
import { decisionsNeeded } from "@/domain/decisions-needed";
import { page, paging, readTool } from "./shared.mts";

const GROUPS = ["schedule", "resources", "risks", "freshness"] as const satisfies readonly AttentionGroup[];

function aboutView(subject: AttentionItem["subject"]) {
  return { type: subject.type === "workItem" ? subject.kind : subject.type, id: subject.id };
}

export const listAttention = readTool({
  name: "list_attention",
  title: "What needs attention",
  description:
    'Everything needing the user\'s attention, each with the reasons: decisions due (group "decisions"), then flags to act on, then flags to watch. Flags cover schedule (late, blocked, waiting on late work), resources (over capacity, under-resourced, reliance on one person), risks (critical or past review) and freshness (not updated lately). Use it for "what should I do next" and "why is this flagged".',
  input: z.strictObject({
    group: z.enum(["decisions", ...GROUPS]).optional().describe("Only one kind. Leave out for all"),
    level: z.enum(["act", "watch"]).optional().describe("Only flags at this level. Leaves decisions out"),
    ...paging(25),
  }),
  withheld: "over-budget flags are left out, and there can be fewer flags than on QueenPin's dashboard.",
  run: ({ snapshot, settings, today }, { group, level, ...paged }) => {
    const attention = buildAttention(snapshot, today, settings);
    const decisions = decisionsNeeded(snapshot, today, settings).map((decision) => ({
      level: "Decision due",
      group: "decisions",
      title: decision.title,
      context: decision.workItemName,
      about: { type: "gate", id: decision.gateId },
      dueDate: decision.date,
      isOverdue: decision.isOverdue,
      reasons: [decision.why],
    }));
    const flags = GROUPS.flatMap((name) => attention[name]).map((item) => ({ level: item.severity === "act" ? "Act" : "Watch", group: item.group, title: item.title, context: item.context, about: aboutView(item.subject), reasons: item.reasons }));
    const ordered = [...decisions, ...flags.filter((flag) => flag.level === "Act"), ...flags.filter((flag) => flag.level === "Watch")];
    const wanted = ordered.filter((item) => (group === undefined || item.group === group) && (level === undefined || item.level.toLowerCase() === level));
    return {
      counts: { decisionsDue: decisions.length, ...Object.fromEntries(GROUPS.map((name) => [name, severityCounts(attention[name])])) },
      ...page(wanted, paged),
    };
  },
});
