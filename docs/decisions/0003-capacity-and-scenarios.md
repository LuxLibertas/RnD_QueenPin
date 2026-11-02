# ADR 0003: Capacity unit and scenario semantics

**Status:** Accepted, 2026-11-02

## Capacity unit
Capacity, allocations and requirements are stored as **absolute integer milli-FTE**: 1000 mFTE = 1.0 FTE. Integers avoid floating-point drift, and FTE % and hours per week are display conversions only.

This departs slightly from the glossary's "share of a person's capacity". Relative shares would need each person's capacity before work-item totals could be added, which is how the person and work views could come to disagree. A 0.8 FTE person allocated 400 mFTE displays as 0.4 FTE and 50% utilised.

A change in someone's working pattern is recorded as an open-ended `unavailability` with a partial `capacity_lost_permille`, not as a capacity history table. Add a history table only if this proves insufficient.

## Allocation uniqueness
The stated key, one record per (person, work item, period, scenario), needs two additions in SQLite:
1. `UNIQUE` treats NULLs as distinct, so a plain index would allow duplicate real-plan rows. Partial unique indexes handle `scenario_id IS NULL` and `IS NOT NULL` separately.
2. Exact-period uniqueness still allows overlapping ranges. Triggers reject any overlap for the same person, work item and scenario.

A NULL `end_date` means open-ended ("from now on"). Both the triggers and the derived logic treat it as extending indefinitely.

## Scenarios
A scenario is an **overlay** on the real plan. For a given person, work item and date, a scenario row wins over the real-plan row, and a row of 0 mFTE means "removed in this scenario". A CHECK allows 0 only when `scenario_id` is set.

Rejected: copying the whole plan into each scenario, because the copy goes stale as soon as the real plan changes.
