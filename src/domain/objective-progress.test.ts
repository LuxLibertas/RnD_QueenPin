import { describe, expect, it } from "vitest";
import { criterionProgress, objectiveProgress, type CriterionFacts, type Measurement } from "./objective-progress";

function measured(value: number, measuredOn: string, createdAt = `${measuredOn}T09:00:00.000Z`): Measurement {
  return { value, measuredOn, createdAt };
}

function criterion(overrides: Partial<CriterionFacts>): CriterionFacts {
  return { id: "c", metric: "Yield", unit: "%", baselineValue: 18, targetValue: 60, measurements: [], targetHistory: [60], ...overrides };
}

describe("criterionProgress", () => {
  it("measures the distance from baseline to target", () => {
    const progress = criterionProgress(criterion({ measurements: [measured(39, "2026-10-01")] }));
    expect(progress.currentValue).toBe(39);
    expect(progress.fraction).toBeCloseTo(0.5);
  });

  it("handles a target that goes down, such as cost", () => {
    const progress = criterionProgress(criterion({ baselineValue: 14, targetValue: 8, measurements: [measured(11, "2026-10-01")] }));
    expect(progress.fraction).toBeCloseTo(0.5);
  });

  it("goes below zero when moving away from target, and above one past it", () => {
    expect(criterionProgress(criterion({ measurements: [measured(10, "2026-10-01")] })).fraction).toBeLessThan(0);
    expect(criterionProgress(criterion({ measurements: [measured(70, "2026-10-01")] })).fraction).toBeGreaterThan(1);
  });

  it("has no fraction without a measurement", () => {
    expect(criterionProgress(criterion({})).fraction).toBeNull();
  });

  it("has no fraction when baseline equals target, rather than dividing by zero", () => {
    expect(criterionProgress(criterion({ baselineValue: 60, measurements: [measured(60, "2026-10-01")] })).fraction).toBeNull();
  });

  it("has no fraction for a qualitative criterion", () => {
    const progress = criterionProgress(criterion({ baselineValue: null, targetValue: null, measurements: [measured(1, "2026-10-01")] }));
    expect(progress.fraction).toBeNull();
  });

  it("uses the most recently dated value, whatever order they were entered in", () => {
    const progress = criterionProgress(criterion({ measurements: [measured(40, "2026-10-01"), measured(20, "2026-08-01")] }));
    expect(progress.currentValue).toBe(40);
    expect(progress.measuredOn).toBe("2026-10-01");
    expect(progress.history.map((row) => row.value)).toEqual([20, 40]);
  });

  it("breaks a same-day tie by when it was recorded", () => {
    const progress = criterionProgress(
      criterion({ measurements: [measured(30, "2026-10-01", "2026-10-01T12:00:00.000Z"), measured(25, "2026-10-01", "2026-10-01T09:00:00.000Z")] }),
    );
    expect(progress.currentValue).toBe(30);
  });

  it("reads the trend against the direction of the target", () => {
    const rising = [measured(20, "2026-08-01"), measured(30, "2026-09-01")];
    expect(criterionProgress(criterion({ measurements: rising })).trend).toBe("towards");
    expect(criterionProgress(criterion({ baselineValue: 40, targetValue: 8, measurements: rising })).trend).toBe("away");
  });

  it("reports a flat trend, and none with too few measurements", () => {
    expect(criterionProgress(criterion({ measurements: [measured(20, "2026-08-01"), measured(20, "2026-09-01")] })).trend).toBe("flat");
    expect(criterionProgress(criterion({ measurements: [measured(20, "2026-08-01")] })).trend).toBeNull();
  });

  it("flags a target that changed between versions", () => {
    expect(criterionProgress(criterion({ targetHistory: [40, 60, 60] })).targetMoved).toBe(true);
    expect(criterionProgress(criterion({ targetHistory: [60, 60] })).targetMoved).toBe(false);
    expect(criterionProgress(criterion({ targetHistory: [60] })).targetMoved).toBe(false);
  });
});

describe("objectiveProgress", () => {
  it("picks the criterion furthest from target", () => {
    const progress = objectiveProgress([
      criterion({ id: "near", measurements: [measured(50, "2026-10-01")] }),
      criterion({ id: "far", measurements: [measured(25, "2026-10-01")] }),
    ]);
    expect(progress.furthestFromTarget?.id).toBe("far");
  });

  it("offers no overall percentage", () => {
    const progress = objectiveProgress([criterion({ measurements: [measured(50, "2026-10-01")] })]);
    expect(Object.keys(progress).sort()).toEqual(["anyTargetMoved", "criteria", "furthestFromTarget", "unmeasuredCount"]);
  });

  it("counts criteria with a target but no measurement yet", () => {
    const progress = objectiveProgress([
      criterion({ id: "measured", measurements: [measured(50, "2026-10-01")] }),
      criterion({ id: "new", measurements: [] }),
      criterion({ id: "qualitative", baselineValue: null, targetValue: null }),
    ]);
    expect(progress.unmeasuredCount).toBe(1);
    expect(progress.furthestFromTarget?.id).toBe("measured");
  });

  it("has nothing to pick when no criterion can be measured", () => {
    expect(objectiveProgress([criterion({ baselineValue: null, targetValue: null })]).furthestFromTarget).toBeNull();
    expect(objectiveProgress([]).furthestFromTarget).toBeNull();
  });

  it("flags when any target moved", () => {
    expect(objectiveProgress([criterion({}), criterion({ targetHistory: [40, 60] })]).anyTargetMoved).toBe(true);
  });
});
