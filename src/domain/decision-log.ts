import type { DecisionCategory } from "./vocabulary";

export interface LogEntryFacts {
  kind: "gate" | "log";
  title: string;
  rationale: string;
  category: DecisionCategory | null;
  decidedBy: string | null;
  workItemName: string | null;
}

export type DecisionFilter = DecisionCategory | "gate" | null;

/** Every word has to appear somewhere, so "kit scope" finds a kit decision about scope. Corrected records stay findable. */
export function filterDecisions<T extends LogEntryFacts>(entries: readonly T[], query: string, filter: DecisionFilter): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter((entry) => {
    if (filter === "gate" && entry.kind !== "gate") return false;
    if (filter !== null && filter !== "gate" && entry.category !== filter) return false;
    const text = [entry.title, entry.rationale, entry.decidedBy ?? "", entry.workItemName ?? ""].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
