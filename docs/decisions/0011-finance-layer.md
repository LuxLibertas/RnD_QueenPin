# 0011. Finance is a layer on the plan, not a separate budget

Date: 2026-12-14. Status: accepted.

## Context
The lead asked for the cost of work over time: planned spend on materials and services by month, people's cost from their FTE, a budget kept to compare against, and views that put activities, people and money on one axis. The core principle was one model linking activities, people, time and money. Three existing rules pulled against parts of the request:
- **The app never moves a date itself** (ADR 0005), but the request wanted costs to recalculate when work slips.
- **One allocation record per person, work item and period**, but "0.2 FTE at a given salary" reads like a second place to record someone's time.
- **Capacity is absolute mFTE**, but salaries are usually quoted per person, whatever their hours.

## Options
- **A separate budgeting tool** with its own months and its own FTE lines. Simple to build, but it duplicates resource data and drifts from the plan as soon as anything slips.
- **Cost lines with stored months**, which the app shifts on a slip. That moves stored data on its own, against ADR 0005.
- **Cost lines derived from the work's dates, and people's cost derived from allocations** (chosen).

## Decision
- **A cost line follows the work by default.** Its months are the work's span at the time it is read: `workSpan` in `src/domain/timeline.ts`, the same rule the Gantt bar uses (a project's actual, else forecast, else baseline; an objective's creation to target or review). A slip re-spreads the line with nothing stored moving. A line can instead be pinned to set months, and a month-by-month line must be.
- **Profiles:** the same amount every month, a total spread evenly (which also covers one-off costs smoothed for finance), ramping up, ramping down, rising to a peak then falling, or month by month.
- **People's cost is allocations × a monthly cost.** Each person has dated monthly costs at 1.0 FTE, fully loaded. A month's cost is that rate × their weekday-average FTE on the work, so the figure always matches the booking. A standing actual correction (ADR 0008) replaces the plan for its month. Leave doesn't lower the cost, since people are paid on leave. A planned hire is added as a person. There are no FTE cost lines, because they would count people twice.
- **Money is whole currency units (integers).** Totals are shared out by largest remainder, with ties going to the earliest month. A person's series is rounded on its running total, so the months always add up to the rounded whole and never drift.
- **A budget is a frozen copy** of the forecast by month and category, append-only. Changing it is a re-baseline: a new row that supersedes the budget in force and gives a reason. Triggers enforce this against direct SQL. The comparison works month by month and category by category, and reports how many months later the forecast ends than the budget.
- **Over budget is an attention flag** in the Resources group, Act on critical work and Watch otherwise. It's raised when the forecast exceeds the budget by more than the tolerance in Settings (a whole percentage, 5 by default). Stopped work raises nothing, as usual.
- **Views.** The timeline gains People, Costs and Combined beside the Gantt and the matrix, by month or by quarter, all built from the same plan by `buildMonthPlan` in `src/domain/plan-layers.ts`. Each project and objective has a Costs tab, with the figures, a cumulative spend chart against the budget, the plan by month, the lines and the budget history.
- **Scenarios cost themselves.** Finance reads the overlaid allocations, so a scenario's cost impact needs no second calculation (ADR 0003).
- **Privacy.** The history entry for a monthly cost never includes the amount, because the change log is permanent. Rates can be removed. Grids show people's cost as one row, with the breakdown by person folded away.
- **Proof of the arithmetic.** `tests/oracle/finance_oracle.py` is an independent Python model using exact fractions, with no dependencies. It generates random cases into a committed JSON fixture, and Vitest checks that the TypeScript produces exactly the same pounds. The Python is a test tool only and never runs in the app.

## Consequences
- Changing a work item's dates or anyone's booking changes the forecast at once, and the budget stays as it was set, so a slip appears as an overrun with no further input.
- When everyone's booking ends before the work does, the people cost may be short. The Costs tab says so, and moves no allocation.
- A line that follows work with no start or end can't be placed. It's listed as such rather than guessed.
- Out of scope for now: recording actual spend, cost lines inside scenarios, and finance in trend snapshots.
- Migration 0010 is drizzle-kit output, with one hand edit, documented in the file: its settings rebuild tried to copy the two new columns from the old table.
