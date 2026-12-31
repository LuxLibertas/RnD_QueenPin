import {
  CONFIDENCE_RATINGS,
  EVIDENCE_KINDS,
  GATE_OUTCOMES,
  HEALTH_RATINGS,
  HYPOTHESIS_STATUSES,
  OBJECTIVE_STATUSES,
  PRIORITIES,
  PROJECT_STATUSES,
  STRATEGIC_IMPORTANCE,
  UNAVAILABILITY_KINDS,
} from "@/domain/vocabulary";
import { CONFIDENCE_LABELS, EVIDENCE_LABELS, HEALTH_LABELS, HYPOTHESIS_LABELS, IMPORTANCE_LABELS, OUTCOME_LABELS, PRIORITY_LABELS, STATUS_LABELS, UNAVAILABILITY_LABELS } from "@/ui/labels";
import type { SelectOption } from "./Fields";

interface Choice {
  id: string;
  name: string;
}

function optionsFrom<T extends string>(values: readonly T[], labels: Readonly<Record<T, string>>): SelectOption[] {
  return values.map((value) => ({ value, label: labels[value] }));
}

export const PRIORITY_OPTIONS = optionsFrom(PRIORITIES, PRIORITY_LABELS);
export const IMPORTANCE_OPTIONS = optionsFrom(STRATEGIC_IMPORTANCE, IMPORTANCE_LABELS);
export const OBJECTIVE_STATUS_OPTIONS = optionsFrom(OBJECTIVE_STATUSES, STATUS_LABELS);
export const PROJECT_STATUS_OPTIONS = optionsFrom(PROJECT_STATUSES, STATUS_LABELS);
export const HEALTH_OPTIONS = optionsFrom(HEALTH_RATINGS, HEALTH_LABELS);
export const CONFIDENCE_OPTIONS = optionsFrom(CONFIDENCE_RATINGS, CONFIDENCE_LABELS);
export const OUTCOME_OPTIONS = optionsFrom(GATE_OUTCOMES, OUTCOME_LABELS);
export const HYPOTHESIS_STATUS_OPTIONS = optionsFrom(HYPOTHESIS_STATUSES, HYPOTHESIS_LABELS);
export const EVIDENCE_KIND_OPTIONS = optionsFrom(EVIDENCE_KINDS, EVIDENCE_LABELS);
export const UNAVAILABILITY_OPTIONS = optionsFrom(UNAVAILABILITY_KINDS, UNAVAILABILITY_LABELS);
export const MILESTONE_STATUS_OPTIONS: SelectOption[] = [
  { value: "not_started", label: "Not started" },
  { value: "in_progress", label: "In progress" },
  { value: "blocked", label: "Blocked" },
];

/**
 * The current choices, plus the saved one when it has since been archived. Without it the select would fall back to
 * its first option, and saving any other change would lose who the record names.
 */
export function optionsWithSaved(current: readonly Choice[], saved: { id: string | null; name: string | null } | null): SelectOption[] {
  const options = current.map((row) => ({ value: row.id, label: row.name }));
  if (saved === null || saved.id === null || current.some((row) => row.id === saved.id)) return options;
  return [...options, { value: saved.id, label: `${saved.name ?? "Unknown"} (archived)` }];
}
