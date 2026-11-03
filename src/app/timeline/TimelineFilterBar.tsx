"use client";

import { useRouter } from "next/navigation";
import { FILTERABLE_STATUSES, NO_FILTERS, type TimelineFilters } from "@/domain/timeline";
import { PRIORITIES } from "@/domain/vocabulary";
import { PRIORITY_LABELS, STATUS_LABELS } from "@/ui/labels";
import styles from "./filters.module.css";

const PARAMS = { ownerId: "owner", priority: "priority", kind: "kind", status: "status" } as const;

/** Filters live in the URL, so a view can be bookmarked. Moving between them keeps the chart's zoom and open rows. */
export function TimelineFilterBar({ filters, people }: { filters: TimelineFilters; people: readonly { id: string; name: string }[] }) {
  const router = useRouter();

  function go(next: TimelineFilters) {
    const params = new URLSearchParams();
    for (const key of Object.keys(PARAMS) as (keyof TimelineFilters)[]) {
      const value = next[key];
      if (value !== null) params.set(PARAMS[key], value);
    }
    const query = params.toString();
    router.replace(query ? `/timeline?${query}` : "/timeline", { scroll: false });
  }

  function set(key: keyof TimelineFilters, value: string) {
    go({ ...filters, [key]: value === "" ? null : value });
  }

  const hasFilters = Object.values(filters).some((value) => value !== null);

  return (
    <div className={styles.bar} role="group" aria-label="Filter the timeline">
      <label>
        Owner
        <select value={filters.ownerId ?? ""} onChange={(event) => set("ownerId", event.target.value)}>
          <option value="">Anyone</option>
          {people.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Priority
        <select value={filters.priority ?? ""} onChange={(event) => set("priority", event.target.value)}>
          <option value="">Any</option>
          {PRIORITIES.map((value) => (
            <option key={value} value={value}>
              {PRIORITY_LABELS[value]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Type
        <select value={filters.kind ?? ""} onChange={(event) => set("kind", event.target.value)}>
          <option value="">Objectives and projects</option>
          <option value="objective">Objectives</option>
          <option value="project">Projects</option>
        </select>
      </label>
      <label>
        Status
        <select value={filters.status ?? ""} onChange={(event) => set("status", event.target.value)}>
          <option value="">Any current</option>
          {FILTERABLE_STATUSES.map((value) => (
            <option key={value} value={value}>
              {STATUS_LABELS[value]}
            </option>
          ))}
        </select>
      </label>
      {hasFilters ? (
        <button type="button" className={styles.clear} onClick={() => go(NO_FILTERS)}>
          Clear filters
        </button>
      ) : null}
    </div>
  );
}
