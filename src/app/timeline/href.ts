import { DSM_ORDERS, type DsmOrder } from "@/domain/dsm";
import type { PeriodSize } from "@/domain/finance";
import type { TimelineFilters } from "@/domain/timeline";

/** The Gantt, the month-by-month layers (ADR 0011), and the dependency matrix. */
export const TIMELINE_VIEWS = ["gantt", "people", "costs", "combined", "matrix"] as const;
export type TimelineView = (typeof TIMELINE_VIEWS)[number];

/** Whether a view lays things out month by month. */
export function isLayerView(view: TimelineView): view is "people" | "costs" | "combined" {
  return view === "people" || view === "costs" || view === "combined";
}

const PARAMS = { ownerId: "owner", priority: "priority", kind: "kind", status: "status" } as const;

/** A view the app doesn't know is the Gantt, so a bad link still shows a chart. */
export function parseTimelineView(value: string | undefined): TimelineView {
  return TIMELINE_VIEWS.find((view) => view === value) ?? "gantt";
}

/** Months unless quarters were asked for. */
export function parsePeriodSize(value: string | undefined): PeriodSize {
  return value === "quarter" ? "quarter" : "month";
}

/** The matrix's arrangement. Anything else is the plan's order, so a bad link still shows the matrix. */
export function parseArrangement(value: string | null | undefined): DsmOrder {
  return DSM_ORDERS.find((order) => order === value) ?? "plan";
}

/**
 * The timeline's URL for some filters, a view, the matrix's arrangement and the layers' period. Defaults (the Gantt,
 * the plan's order, months) leave no trace in the URL; an arrangement only means something in the matrix, and a
 * period only in the layers.
 */
export function timelineHref(filters: TimelineFilters, view: TimelineView, arrange: DsmOrder = "plan", period: PeriodSize = "month"): string {
  const params = new URLSearchParams();
  for (const key of Object.keys(PARAMS) as (keyof TimelineFilters)[]) {
    const value = filters[key];
    if (value !== null) params.set(PARAMS[key], value);
  }
  if (view !== "gantt") params.set("view", view);
  if (view === "matrix" && arrange !== "plan") params.set("arrange", arrange);
  if (isLayerView(view) && period === "quarter") params.set("period", "quarter");
  const query = params.toString();
  return query ? `/timeline?${query}` : "/timeline";
}
