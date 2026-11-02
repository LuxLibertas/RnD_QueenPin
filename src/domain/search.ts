export interface SearchEntry {
  type: "Objective" | "Project" | "Milestone" | "Gate" | "Person" | "Section";
  name: string;
  href: string;
  isArchived: boolean;
}

/**
 * Every word must appear in the name or the kind of record, so "gate" lists the gates. Names starting with the query come first,
 * and archived records come last, because they stay reachable but are rarely what's wanted.
 */
export function searchEntries(entries: readonly SearchEntry[], query: string, limit = 12): SearchEntry[] {
  const trimmed = query.trim().toLowerCase();
  if (trimmed === "") return entries.filter((entry) => entry.type === "Section").slice(0, limit);

  const words = trimmed.split(/\s+/);
  const rank = (entry: SearchEntry) => (entry.isArchived ? 2 : entry.name.toLowerCase().startsWith(trimmed) ? 0 : 1);
  return entries
    .filter((entry) => {
      const haystack = `${entry.name} ${entry.type}`.toLowerCase();
      return words.every((word) => haystack.includes(word));
    })
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))
    .slice(0, limit);
}
