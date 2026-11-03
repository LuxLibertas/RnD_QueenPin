# 0007. Trend snapshots

Date: 2026-11-03. Status: accepted.

## Context
Phase 3 needs periodic portfolio snapshots and trend views. Figures on screen are derived from today's data, so without a stored record nothing shows how they looked last month. Past figures can't be worked out afterwards either, because statuses and names don't keep their history.

## Decision
- **One append-only row per day, with a JSON payload.** It freezes figures and names as they were, so a rename or a later schema change can't rewrite them. Nothing queries inside it, so normalised tables would only add work. It's validated with zod on the way back in, and carries a version: a payload the app can't read fails loudly.
- **Taken on opening the app when one is due**, every 7 days by default (Settings), plus a "Take snapshot now" button. The server renders the trigger only when one is due, so it runs about once a week.
- **Not a timer, and not a write during rendering.** A timer in `instrumentation.ts` needs a second database connection, which on Windows can block the file swap during a restore. A write during rendering could be fired by a prefetch.
- **An empty portfolio takes none.** A snapshot would stop an import, which needs an empty database.
- **No `change_event`.** This is a deliberate exception to the write rule. A snapshot changes nothing, and logging it would fill Activity with entries nobody chose.
- **The thresholds in force are stored with it**, and the screen says where they changed, because figures either side aren't strictly comparable.

## Consequences
- No snapshots are taken while the app isn't opened. Gaps stay visible on a true date axis, and nothing is backfilled.
- Trends start from the first snapshot. The seed's earlier ones are worked out from its finished data, so they're approximate and only for the demo.
- Changing the payload's shape means raising `TREND_METRICS_VERSION` and teaching the reader the old shape too, because stored snapshots never change.
