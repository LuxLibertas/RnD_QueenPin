import { DSM_ORDERS, type DsmOrder } from "@/domain/dsm";
import type { TimelineFilters } from "@/domain/timeline";

export type TimelineView = "gantt" | "matrix";

const PARAMS = { ownerId: "owner", priority: "priority", kind: "kind", status: "status" } as const;

/** A view that isn't the matrix is the Gantt, so a bad link still shows a chart. */
export function parseTimelineView(value: string | undefined): TimelineView {
  return value === "matrix" ? "matrix" : "gantt";
}

/** The matrix's arrangement. Anything else is the plan's order, so a bad link still shows the matrix. */
export function parseArrangement(value: string | null | undefined): DsmOrder {
  return DSM_ORDERS.find((order) => order === value) ?? "plan";
}

/**
 * The timeline's URL for some filters, a view and the matrix's arrangement. Defaults (the Gantt, the plan's order)
 * leave no trace in the URL, and an arrangement only means something in the matrix.
 */
export function timelineHref(filters: TimelineFilters, view: TimelineView, arrange: DsmOrder = "plan"): string {
  const params = new URLSearchParams();
  for (const key of Object.keys(PARAMS) as (keyof TimelineFilters)[]) {
    const value = filters[key];
    if (value !== null) params.set(PARAMS[key], value);
  }
  if (view === "matrix") params.set("view", "matrix");
  if (view === "matrix" && arrange !== "plan") params.set("arrange", arrange);
  const query = params.toString();
  return query ? `/timeline?${query}` : "/timeline";
}
