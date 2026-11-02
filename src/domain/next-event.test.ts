import { describe, expect, it } from "vitest";
import { openEvents, type EventGate, type EventMilestone } from "./next-event";

const TODAY = "2026-11-02";

function milestone(id: string, date: string | null, overrides: Partial<EventMilestone> = {}): EventMilestone {
  return { id, workItemId: "w", name: id, status: "in_progress", baselineDate: date, forecastDate: date, actualDate: null, isCritical: false, ...overrides };
}

function gate(id: string, date: string | null, overrides: Partial<EventGate> = {}): EventGate {
  return { id, workItemId: "w", name: id, baselineDate: date, forecastDate: date, decisions: [], ...overrides };
}

describe("openEvents", () => {
  it("merges milestones and gates, earliest first, so overdue items lead", () => {
    const events = openEvents([milestone("later", "2026-12-01"), milestone("late", "2026-10-01")], [gate("soon", "2026-11-10")], TODAY);
    expect(events.map((event) => event.id)).toEqual(["late", "soon", "later"]);
    expect(events[0]?.isOverdue).toBe(true);
    expect(events[1]?.isOverdue).toBe(false);
  });

  it("uses the forecast date", () => {
    const events = openEvents([milestone("m", "2026-11-01", { forecastDate: "2026-12-01" })], [], TODAY);
    expect(events[0]?.date).toBe("2026-12-01");
  });

  it("leaves out completed milestones", () => {
    expect(openEvents([milestone("done", "2026-12-01", { status: "completed", actualDate: "2026-11-01" })], [], TODAY)).toEqual([]);
  });

  it("leaves out decided gates", () => {
    const decided = gate("g", "2026-12-01", {
      decisions: [{ id: "d", outcome: "go", decidedOn: "2026-10-01", nextReviewDate: null, supersedesId: null, createdAt: "2026-10-01T09:00:00.000Z" }],
    });
    expect(openEvents([], [decided], TODAY)).toEqual([]);
  });

  it("dates a deferred gate by its review", () => {
    const deferred = gate("g", "2026-09-01", {
      decisions: [{ id: "d", outcome: "defer", decidedOn: "2026-09-01", nextReviewDate: "2026-12-01", supersedesId: null, createdAt: "2026-09-01T09:00:00.000Z" }],
    });
    expect(openEvents([], [deferred], TODAY)[0]).toMatchObject({ date: "2026-12-01", isOverdue: false });
  });

  it("leaves out items with no date", () => {
    expect(openEvents([milestone("m", null)], [gate("g", null)], TODAY)).toEqual([]);
  });

  it("treats gates as critical, and keeps a milestone's own flag", () => {
    const events = openEvents([milestone("m", "2026-11-05"), milestone("c", "2026-11-06", { isCritical: true })], [gate("g", "2026-11-07")], TODAY);
    expect(events.map((event) => event.isCritical)).toEqual([false, true, true]);
  });

  it("is empty with nothing open", () => {
    expect(openEvents([], [], TODAY)).toEqual([]);
  });
});
