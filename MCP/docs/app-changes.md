# Proposed changes to QueenPin

For whoever maintains the QueenPin app. Building the extension showed where the app itself sets the limits, and turned up a few faults. Nothing here has been changed: the extension works with v0.1.0 as released.

## Removing the extension's limits

In order of value.

| # | Limit today | Smallest change | Needs a migration |
|---|---|---|---|
| 1 | **A form opened before an AI change, and saved after it, puts the old values back.** The same happens with two browser tabs, without any AI | Each edit form sends a hidden fingerprint of the record as it was when the form opened. The action compares it inside its transaction and refuses with "This has changed since you opened it. Reload the page." The extension already does this (`src/revision.mts`), so the function could move into the app and be shared | No |
| 2 | An open page keeps showing old values | Refresh the page's data when its window gets the focus, unless a side panel is open | No |
| 3 | Restore and import can't be offered to an AI, and a restore can fail on Windows if the extension is reading at that moment | A lock file beside the database, held during a restore or import and respected by both programs | No |
| 4 | A trends snapshot made by an AI can't be marked | An `origin` column on `trend_snapshot` | Yes |
| 5 | The `[AI]` mark is only text in a history entry's summary, so Activity can't filter by it | An `origin` column on `change_event`, filled when the entry is written, and a filter in Activity | Yes |

The first is the one that matters: it's the only way an AI's change can be lost without anyone choosing that.

## Faults found on the way

Each is in v0.1.0 and has nothing to do with AI.

| # | Fault | Where | Effect |
|---|---|---|---|
| 1 | **The demo data can't be loaded on the 31st of a month.** "30 days ago" and "today" then fall in the same month, and one cost line gets that month twice | `src/server/seed/seed.ts`, "Sequencing runs" | `npm run seed` stops with an error. `-- --anchor` with the day before works. The app's own tests use fixed dates, so they don't catch it |
| 2 | Committing a project's baseline ignores a date that already has one, and says nothing | `commitProjectBaseline` in `src/server/services/work-items.ts` | Someone who types a new start and end date can believe both were saved. The extension refuses instead |
| 3 | Saving "Link milestones" on a gate drops links to archived milestones, because the form doesn't show them | `src/app/_panels/event-panels.tsx` | The link is gone if the milestone is brought back |
| 4 | Correcting a decision clears the person who decided, if they've since been archived | The correction form on a gate and in the decision log | The new version says nobody is recorded |
| 5 | A dependency between two objectives can't be removed once one of them has ended | Only the matrix offers it, and it shows current work | It stays on record |
| 6 | A project's own page counts archived people's bookings in its load. The lists and flags don't | `src/app/projects/[id]/page.tsx`, `workItemResources` | The two can disagree |

## Wording, when the extension is released

These statements stay true of the app on its own. Each needs one more sentence, so nobody takes them to cover the extension.

| File | Now | Add |
|---|---|---|
| `README.md`, introduction | "Your data stays with you. There's no cloud, account, telemetry or AI." | "An [optional extension](MCP/README.md) lets your own AI work with your data, if you install it." |
| `README.md`, section 11, "Nothing leaves your computer" | "The running app makes no network requests…" | "If you install the [MCP extension](MCP/README.md), what your AI looks up goes to that AI, which may be a cloud service. QueenPin can't tell which AI it is or how secure it is, so that choice is yours. Turning finance off there applies to new sessions, and doesn't remove figures an AI has already seen." |
| `README.md`, questions, "Does it need the internet or a server?" | "It runs on one computer and makes no network calls once installed." | "The optional MCP extension makes none either, but the AI you connect to it may." |
| `src/app/settings/page.tsx`, introduction | "Nothing leaves it unless you export it." | "Nothing leaves it unless you export it, or connect an AI through the optional extension." |

The wording for `CLAUDE.md` is in [ADR 0014](decisions/0014-optional-mcp-extension.md), which moves to the app's `docs/decisions/`.

## Repository, when the extension is released

- **CI:** add a job to `.github/workflows/ci.yml` that runs `npm ci` in both folders, then `npm run check` in `MCP/`. Until then the extension's checks run by hand. The job would also be the first run on Linux.
- **Releases:** attach the `.mcpb`, the `.zip` and `SHA256SUMS.txt`. Two builds of the same source give different checksums, because the packing tool writes the time into the file. The app's own ZIP doesn't have that problem.
- **Signing:** needs a certificate, so it's a decision for the maintainer.
