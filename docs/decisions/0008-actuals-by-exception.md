# 0008. Actual resource consumption is recorded by exception

Date: 2026-11-03. Status: accepted.

## Context
Phase 3 asks for planned vs actual resource consumption, but nothing records what people really spend, and the brief rules out time tracking. Data entry cost is the main risk to the tool's survival. Three routes were considered: no entry at all, corrections only where a month differed, and a monthly sign-off of the whole grid.

## Decision
- **Corrections only.** Michal chose this on 2026-11-03. Actual is the plan unless someone recorded otherwise, for one person, work item and month. Nothing is needed in a month that went as planned.
- **The figures say what they are.** Each month reads "as planned" or "corrected", and the screen says nothing is measured. An unconfirmed figure must never pass as measured.
- **Planned is the plan in force that day.** ADR 0006 stops a plan edit reaching before today, so past rows stay what the plan said then. Corrections never change them.
- **Append-only.** A later correction supersedes the last, and both stay. The month is stored as its first day, enforced by a CHECK.
- **It reads its own facts.** The portfolio snapshot drops archived work and people, but time spent on them was still spent.
- **A correction isn't a significant change.** It doesn't reset an item's age, because a stale item mustn't look fresh after last month's figures were tidied.

## Consequences
- With no corrections, actual equals planned, and the report says only that. It's as good as the upkeep it gets.
- Time still booked on work that has since stopped reads as planned until corrected, because the app doesn't know the day it really stopped. This differs on purpose from the load figures, which leave stopped work out: they look ahead, and this looks back. The screen says so.
- A monthly sign-off can still be added on top, because it would write the same records.
