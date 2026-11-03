# 0006. How a scenario is compared and promoted

Date: 2026-11-03. Status: accepted.

## Context
Phase 3 must answer "what happens if Scientist A moves 20% to this objective?" before anything is committed. ADR 0003 already makes a scenario an overlay on the real plan. What remained was how to work out its impact, and what promoting one does.

## Decision
- **No second engine.** `applyScenarioOverlay` builds an overlaid copy of the plan in memory, and the existing pure functions run on it. Figures can't disagree with the rest of the app, and a new flag or rule reaches scenarios without any change here.
- **Periods are consecutive utilisation windows from today.** The first is the window the rest of the app uses, so it matches the People page exactly. Calendar months read more naturally, but would need a second set of averages and flag wording.
- **One rule for dates.** `paintPeriod` sets a value across a period. Period edits, scenario edits, the overlay and promotion all use it.
- **Scenario rows hold absolute values, as ADR 0003 says.** A "move" is only a way of writing them, split wherever either side's plan changes value. It refuses to take more than the source holds.
- **Promoting works from today on, in one transaction.** It's worked out again when it runs, so it can't act on a stale preview. It needs a rationale, which goes in the decision log. Parts already past are dropped, and anything on archived or stopped work is skipped; the screen lists both.
- **Resolving is final.** Promoted and discarded scenarios keep their rows as the record of what was considered. Triggers enforce this. Their insert guard compares `created_at` with `resolved_at`, because an import inserts the scenario before its rows.
- **Dates before today can't be planned at all.** Past rows stay the plan as it stood, which planned vs actual relies on.

## Consequences
- The comparison shows load, shortfalls, spread, single points of failure and flags. It can't show delivery dates, because nothing links time spent to when work lands, and ADR 0005 keeps dates a person's call. The screen says so.
- A scenario changes allocations only: no hires, changed requirements or changed priorities. Add those if they prove necessary.
- A scenario holds absolute values, so if the real plan changes later, the scenario's figure still wins on its dates. The "Plan today" column keeps that visible.
- Editing a scenario isn't an update to the work, so it doesn't reset an item's age.
