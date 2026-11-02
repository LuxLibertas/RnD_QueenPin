export interface VersionFacts {
  versionNo: number;
  description: string;
  rationale: string;
  targetOutcome: string;
  criteria: readonly {
    criterionId: string;
    metric: string;
    unit: string;
    baselineValue: number | null;
    targetValue: number | null;
  }[];
}

export interface TextChange {
  field: "description" | "rationale" | "targetOutcome";
  before: string;
  after: string;
}

export interface CriterionChange {
  criterionId: string;
  metric: string;
  /** The metric's earlier wording, if it was renamed. */
  previousMetric: string | null;
  unit: string;
  previousUnit: string;
  baseline: { before: number | null; after: number | null } | null;
  /** Set when the goalposts moved, which the app calls out wherever it can. */
  target: { before: number | null; after: number | null } | null;
}

export interface VersionDiff {
  fromVersion: number;
  toVersion: number;
  textChanges: TextChange[];
  addedCriteria: VersionFacts["criteria"][number][];
  removedCriteria: VersionFacts["criteria"][number][];
  changedCriteria: CriterionChange[];
  targetMoved: boolean;
  isEmpty: boolean;
}

const TEXT_FIELDS = ["description", "rationale", "targetOutcome"] as const;

/** What changed between two versions of an objective. Criteria are matched by identity, so a rename isn't a replacement. */
export function diffVersions(before: VersionFacts, after: VersionFacts): VersionDiff {
  const textChanges: TextChange[] = TEXT_FIELDS.filter((field) => before[field] !== after[field]).map((field) => ({ field, before: before[field], after: after[field] }));
  const previous = new Map(before.criteria.map((criterion) => [criterion.criterionId, criterion]));
  const current = new Set(after.criteria.map((criterion) => criterion.criterionId));

  const changedCriteria: CriterionChange[] = after.criteria.flatMap((criterion) => {
    const old = previous.get(criterion.criterionId);
    if (!old) return [];
    const isMetricChanged = old.metric !== criterion.metric;
    const isUnitChanged = old.unit !== criterion.unit;
    const isBaselineChanged = old.baselineValue !== criterion.baselineValue;
    const isTargetChanged = old.targetValue !== criterion.targetValue;
    if (!isMetricChanged && !isUnitChanged && !isBaselineChanged && !isTargetChanged) return [];
    return [
      {
        criterionId: criterion.criterionId,
        metric: criterion.metric,
        previousMetric: isMetricChanged ? old.metric : null,
        unit: criterion.unit,
        previousUnit: old.unit,
        baseline: isBaselineChanged ? { before: old.baselineValue, after: criterion.baselineValue } : null,
        target: isTargetChanged ? { before: old.targetValue, after: criterion.targetValue } : null,
      },
    ];
  });
  const addedCriteria = after.criteria.filter((criterion) => !previous.has(criterion.criterionId));
  const removedCriteria = before.criteria.filter((criterion) => !current.has(criterion.criterionId));

  return {
    fromVersion: before.versionNo,
    toVersion: after.versionNo,
    textChanges,
    addedCriteria,
    removedCriteria,
    changedCriteria,
    targetMoved: changedCriteria.some((change) => change.target !== null),
    isEmpty: textChanges.length === 0 && addedCriteria.length === 0 && removedCriteria.length === 0 && changedCriteria.length === 0,
  };
}

/** Each version compared with the one before it, newest first. */
export function diffHistory(versions: readonly VersionFacts[]): VersionDiff[] {
  const ordered = [...versions].sort((a, b) => a.versionNo - b.versionNo);
  return ordered
    .slice(1)
    .map((version, index) => diffVersions(ordered[index] as VersionFacts, version))
    .reverse();
}
