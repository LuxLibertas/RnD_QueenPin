import { daysBetween, type CalendarDate } from "./calendar-date";
import type { EvidenceKind } from "./vocabulary";

export type EvidenceLocation = { type: "web"; href: string } | { type: "path"; text: string };

/**
 * How to offer where evidence lives. Only http and https become links: browsers refuse file:// from a web page, and a
 * stored javascript: value must never run. Everything else is text to copy.
 */
export function evidenceLocation(uri: string | null): EvidenceLocation | null {
  if (uri === null || uri.trim() === "") return null;
  const text = uri.trim();
  if (/^https?:\/\//i.test(text) && URL.canParse(text)) return { type: "web", href: text };
  return { type: "path", text };
}

export const EVIDENCE_SUPPORT_TYPES = ["objective", "project", "gate", "milestone", "hypothesis"] as const;
export type EvidenceSupportType = (typeof EVIDENCE_SUPPORT_TYPES)[number];

export interface EvidenceSupport {
  type: EvidenceSupportType;
  id: string;
  name: string;
}

export interface EvidenceFacts {
  kind: EvidenceKind;
  title: string;
  uri: string | null;
  summary: string;
  recordedOn: CalendarDate;
  isArchived: boolean;
  supports: readonly EvidenceSupport[];
}

export type EvidenceAge = "recent" | "older";

export interface EvidenceFilter {
  query: string;
  kind: EvidenceKind | null;
  supports: EvidenceSupportType | null;
  age: EvidenceAge | null;
  includeArchived: boolean;
}

/** Newest first. Age is measured against a threshold from Settings, and the search covers what's shown of each record. */
export function filterEvidence<T extends EvidenceFacts>(entries: readonly T[], filter: EvidenceFilter, today: CalendarDate, recentDays: number): T[] {
  const needle = filter.query.trim().toLowerCase();
  return entries
    .filter((entry) => filter.includeArchived || !entry.isArchived)
    .filter((entry) => filter.kind === null || entry.kind === filter.kind)
    .filter((entry) => filter.supports === null || entry.supports.some((support) => support.type === filter.supports))
    .filter((entry) => {
      if (filter.age === null) return true;
      const isRecent = daysBetween(entry.recordedOn, today) <= recentDays;
      return filter.age === "recent" ? isRecent : !isRecent;
    })
    .filter((entry) => {
      if (needle === "") return true;
      return [entry.title, entry.summary, entry.uri ?? "", ...entry.supports.map((support) => support.name)].some((text) => text.toLowerCase().includes(needle));
    })
    .sort((a, b) => b.recordedOn.localeCompare(a.recordedOn) || a.title.localeCompare(b.title));
}
