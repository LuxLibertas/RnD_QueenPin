import { describe, expect, it } from "vitest";
import { NO_FILTERS } from "@/domain/timeline";
import { parseArrangement, parseTimelineView, timelineHref } from "./href";

describe("timelineHref", () => {
  it("leaves the defaults out of the URL", () => {
    expect(timelineHref(NO_FILTERS, "gantt")).toBe("/timeline");
    expect(timelineHref(NO_FILTERS, "matrix", "plan")).toBe("/timeline?view=matrix");
  });

  it("keeps filters, view and arrangement together", () => {
    expect(timelineHref({ ...NO_FILTERS, kind: "project" }, "matrix", "flow")).toBe("/timeline?kind=project&view=matrix&arrange=flow");
  });

  it("drops the arrangement outside the matrix, where it means nothing", () => {
    expect(timelineHref({ ...NO_FILTERS, priority: "high" }, "gantt", "date")).toBe("/timeline?priority=high");
  });
});

describe("parsing the URL", () => {
  it("reads known values and falls back to the defaults for anything else", () => {
    expect(parseArrangement("flow")).toBe("flow");
    expect(parseArrangement("sideways")).toBe("plan");
    expect(parseArrangement(null)).toBe("plan");
    expect(parseTimelineView("matrix")).toBe("matrix");
    expect(parseTimelineView("pie")).toBe("gantt");
  });
});
