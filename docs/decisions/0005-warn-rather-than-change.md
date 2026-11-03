# 0005. The app warns about knock-ons, and only people change dates

Date: 2026-11-03. Status: accepted.

## Context
Phase 2 adds dependencies, and drag-to-reschedule on the timeline. Both touch forecast dates, which are the lead's own judgement about when work will land. An app that moved them automatically could quietly replace that judgement, and fill the change log with moves nobody chose.

## Decision
- **Propagation highlights and never moves.** If B waits on A and A lands after B's date, B reads "could slip by N days to X, because of A", through chains. B's forecast doesn't change.
- **A drag saves at once, with Undo.** This is the cheapest route for data entry. It stays honest because each move and each undo is a logged forecast change. Baselines never move: re-baselining remains a separate, explicit act with a reason.
- **The server re-checks every drag.** `refusalFor` in `src/domain/timeline.ts` is the one statement of what may move. The chart offers only what it allows, and the action refuses anything else.
- **Stopped work holds nothing up by date, and still warns.** A blocker that was cancelled, abandoned or archived says so to whatever waits on it, at Act severity, because the plan may depend on something that isn't coming. Finished work doesn't warn, because that delivered. A start dependency met before the work stopped doesn't warn either.
- **A dependency that makes a loop is refused** when it's added.

## Consequences
- Dates can sit in conflict with their blockers until someone resolves it. That's the point: the conflict is visible, with a reason, and the decision stays with a person.
- Open milestones and gates on finished or cancelled work no longer count in KPIs, Decisions needed or flags. They stay on their pages and in the All list.
