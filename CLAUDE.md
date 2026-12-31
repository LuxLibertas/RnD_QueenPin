# CLAUDE.md

Standing guidance for working in this repository. Keep this file short; the full
product brief is in `instructions.md`. Update the **Architecture** and **Commands**
sections as decisions are made.

## What this is
R&D QueenPin is a local-first Next.js app for an R&D lead to see a small team's portfolio:
objectives, projects, milestones, decision gates, people and capacity, risks and
decisions. Single user, localhost, no cloud, no AI features.
**It is not a task tracker.**

## Before you build anything
1. Read `instructions.md` (at least sections 1–5 and the current phase in 8).
2. Start in **plan mode**. Propose the approach, data-model changes, new dependencies
   and how you will verify the work. Wait for approval before implementing.
3. For decisions with lasting consequences, write a short ADR in `docs/decisions/`.

## Non-negotiables
- Localhost only. No runtime network calls, telemetry, CDN assets or remote fonts.
- Local embedded database with relationships enforced at the database level where
  feasible.
- History is append-only: gate decisions, objective versions, decision log, change
  events. Archive, don't delete, core entities. A gate must never vanish when work
  is restructured.
- Planned (baseline), forecast and actual dates are separate fields. Only an explicit,
  logged re-baseline changes a baseline.
- One allocation record per (person, work item, period, scenario). Both the person
  view and the work-item view read it. No duplicated resource data.
- Allocations are time-bounded and carry an optional scenario reference (null = real
  plan) from the first migration.
- Capacity stored in one canonical unit; convert only for display.
- Date-only values stored as calendar dates, not timestamps.
- Derived metrics (utilisation, attention flags, progress, conflicts, SPOF detection)
  live in pure functions outside UI components and have unit tests.
- Thresholds come from Settings, never hard-coded in components.
- Progress is never "% of milestones completed".
- No AI features in the app. The optional extension in `MCP/` lets a user's own AI operate a workspace (ADR 0014). The
  app never depends on it.

## Domain glossary
- **Objective** — desired outcome with success criteria; route uncertain; may have no
  project; versioned.
- **Hypothesis / Approach** — a line of attack on an objective.
- **Project** — defined development work with scope, dates, deliverables.
- **Milestone** — deliverable or event. Not a gate.
- **Gate** — formal evidence-based decision point; acceptance criteria can be locked
  (pre-registered).
- **Gate decision** — GO, CONDITIONAL GO, PIVOT, NO-GO, DEFER. Append-only.
- **Allocation** — share of a person's capacity on a work item over a date range.
- **Requirement** — capacity a work item needs over a date range.
- **Scenario** — a what-if layer of allocations; baseline is no scenario.
- **SPOF** — critical work dependent on a single person or a skill only one person has.
- **Stale** — not meaningfully updated within the Settings threshold.

## Working agreement
- Prefer few, well-maintained dependencies. Ask before adding anything heavy or
  unusual, and say what it replaces.
- Schema changes only through migrations. Never edit an applied migration. Make
  sure a backup is possible before a destructive migration.
- Keep the seed dataset (see `instructions.md`, Phase 0) working; extend it when you
  add features so every screen has meaningful data to show.
- Every change that touches data must keep export → import round-trip lossless; keep
  a test for this.
- British English in all UI text.
- Accessibility: never convey status by colour alone; keyboard-reachable actions.
- Small, reviewable commits with descriptive messages.
- If the brief is ambiguous or two requirements conflict, stop and ask rather than
  guessing. Note any assumption you do make in the plan.

## Definition of done (per change)
- Types check, lint passes, tests pass.
- New derived logic has unit tests, including edge cases (zero capacity, leave
  periods, overlapping allocations, archived items, missing dates).
- Seed data still loads; export/import round-trip still passes.
- The affected screen works with both the seed data and an empty database.
- `CLAUDE.md` Architecture/Commands updated if anything changed.
- After a push, CI passes on GitHub.

## Architecture
Decisions and their reasoning are in `docs/decisions/`.

- **Stack:** Next.js 16 (App Router), TypeScript 6 (strict), SQLite via better-sqlite3,
  Drizzle ORM, zod, `marked` (About page), CSS Modules with tokens in `src/app/globals.css`, custom SVG for
  charts, Vitest. Fonts are self-hosted from `src/fonts/`.
- **Installs:** `.npmrc` sets `ignore-scripts=true` (ADR 0012), so no dependency runs code on install and
  better-sqlite3 uses its bundled binary. When adding a dependency, check it doesn't need its install script.
- **Theme:** every colour, shadow and radius is a token in `globals.css`, with light and dark values; the OS
  setting picks the theme. No colour literals in components. A new or changed token needs its text pairs at 4.5:1 in
  both themes, and chart hues need the dataviz palette validator. Magnitude shading goes through `heatBackground`.
- **Data flow:** Server Components read, Server Actions write. Route handlers only serve
  downloads and the search index. No client cache or state library. The one background job, automatic
  backups, starts in `src/instrumentation.ts`.
- **Parent modelling:** a `work_item` supertype for objectives and projects. Children have
  one `work_item_id`. Mixed-type links (`dependency`, `evidence_link`, `rebaseline`) use
  exclusive-arc columns with a CHECK.
- **Capacity:** absolute integer mFTE (1000 = 1.0 FTE). Convert only for display.
- **Scenarios:** overlays on the real plan. A scenario row wins, and 0 mFTE means removed.
  Impact comes from running the existing pure functions on the overlaid plan (`applyScenarioOverlay`),
  so never write a second capacity calculation. Promoting works from today on; a resolved scenario is final.
- **Periods:** `paintPeriod` in `src/domain/allocation-change.ts` is the one rule for setting a value
  across dates. Real-plan edits can't start before today, so past rows stay the plan as it stood.
- **Actuals:** recorded by exception. Actual is the plan unless `actual_consumption` says otherwise, and
  every figure says which, because nothing is measured.
- **Trends:** `trend_snapshot` freezes figures and names as JSON, one row a day, taken on opening the app
  when due. Changing the payload's shape means raising `TREND_METRICS_VERSION` and still reading the old one.
- **History:** triggers enforce append-only tables, no-delete tables, the baseline guard
  and the post-hoc guard, even against direct SQL, including `OR REPLACE`. Correct a record by adding a row with
  `supersedes_id`. Milestone "Delayed" is derived, never stored.
- **Flags and dates:** the app warns about knock-ons and never moves a date itself. A drag
  saves at once, with Undo, and `refusalFor` in `src/domain/timeline.ts` is the one rule for
  what can move, checked by the server too. Stopped work raises no flags or KPIs, holds nothing up and leaves all load figures
  (`allocationsOnCurrentWork`), but warns whatever still waits on it unless it had already done its part.
- **Dashboard:** summaries only, each linking to the items behind it (ADR 0010): KPI cards, the decision runway,
  team load, attention tiles (in full at `/attention`) and the portfolio health board. The full tables live on
  `/objectives` and `/projects`. Its figures come from `src/domain/dashboard-summary.ts`, built on the same
  functions the lists use, so a summary can't disagree with its list.
- **Finance:** a layer on the plan (ADR 0011), in `src/domain/finance.ts`. Cost lines follow the work's span (`workSpan`)
  unless pinned to set months, and people's cost is allocations × a dated monthly cost, so slips and bookings re-cost
  themselves. Money is whole units: `shareOut` (largest remainder) and running-total rounding, checked against the
  Python oracle in `tests/oracle/`. A budget is a frozen, append-only copy, and it changes only by re-baselining with a
  reason. The timeline's People, Costs and Combined views, and each Costs tab, come from `buildMonthPlan`.
- **Dependency matrix:** the timeline's second view (`?view=matrix&arrange=plan|date|flow`, ADR 0009), built by `buildDsm` in
  `src/domain/dsm.ts` from the Gantt's own rows and `describeLinks`. A collapsed work item stands for its milestones.
  `linkRefusal` in `src/domain/dependencies.ts` is the one rule for what can't be linked, used by the matrix and the
  service. The slip preview (`rippleOf`) runs `analyseDependencies` on a copy of the plan and saves nothing.
- **Backups:** the server checks at start and hourly, and takes one when the last `auto` backup is the Settings
  interval old in calendar days (ADR 0013). Only `auto` files are pruned, never manual backups or safety copies.
  Backups, restores and imports run through `exclusive` in `backup.ts`, and a backup is written as `.partial`
  then renamed. Pages read the status from memory and never touch the backup folder. A background failure is
  shown on every page, not thrown.
- **Replacing the file:** a restore, import or reset goes through `replaceDatabaseFile` in `data-transfer/replace-database.ts`,
  the one place that swaps it: lock file, wait for other savers, safety copy, rename. A staged copy is checked, and that
  same copy is installed. `schemaDifferences` compares its tables and triggers with what the migrations create, so a
  file that has lost its history rules is refused.
- **Concurrent edits:** `runAction` checks the form's revision and saves in one immediate transaction (ADR 0015). A form
  that shows stored values passes `revision` to `SidePanel`, from `formRevision` in `src/server/revision.ts`; a new kind
  of form adds its rows to `FORM_ROWS`. `RefreshOnFocus` updates an open page.
- **Who made a change:** `origin` (`person` or `ai`) on `change_event` and `trend_snapshot` comes from the connection
  through `ServiceContext`. Show `AiBadge` wherever history appears.
- **MCP extension:** `MCP/` bundles the Server Actions, services and queries, swapping `next/cache`, `next/navigation` and
  `@/server/db/client`, so import the client by that path, never relatively. Its tests run the app's screens, so a new
  or changed action, screen rule or read model can need a change there. Both carry the same version number.
- **About:** `/about` renders the shipped `README.md` and `LICENSE` on each visit through `renderReadme` in
  `src/server/queries/about.ts` (`marked`): headings drop a level and get GitHub anchors, pictures go, links to repo
  paths become text. So the README is the in-app manual: keep its `#anchor` links valid (a test checks them).

| Path | Responsibility |
|---|---|
| `src/domain/` | Pure functions and vocabularies. No database, React or Node (ESLint enforces this). Takes `today` and thresholds as arguments. |
| `src/server/db/` | Connection, schema, migration runner, `invariants.ts` |
| `src/server/services/` | Writes: transaction, then `change_event` in the same transaction |
| `src/server/queries/` | Read models for screens |
| `src/server/data-transfer/` | Export, import, backup (manual and automatic), restore |
| `src/server/seed/` | Demo portfolio, built through the real services |
| `src/app/`, `src/ui/` | Routes and components. No SQL or business rules. `src/app/_panels/` holds the quick-edit side panels; `src/app/*/actions.ts` the Server Actions. Form actions go through `runAction` in `src/server/action-helpers.ts`; file uploads, backup and restore, and the snapshot trigger can't, and handle their own errors. |
| `src/instrumentation.ts` | Starts the automatic backups when the server starts |
| `migrations/` | drizzle-kit output plus custom trigger SQL |
| `MCP/` | The optional MCP extension, a package of its own (ADR 0014). `MCP/README.md` is its manual, `MCP/docs/` its coverage map and evaluation. |
| `scripts/` | CLI wrappers. `run-next.mjs` disables Next telemetry and allows only a local address; the server won't start without it (`src/server/launch-check.ts`). `release.ts` holds the release ZIP's pure rules, tested in `tests/release.test.ts`. |
| `data/` | Real database and backups (gitignored) |
| `install.bat`, `start.bat` | Windows double-click installer (`npm ci`, build) and launcher. Keep them ASCII and CRLF (`.gitattributes`); README section 1 describes them |
| `.github/workflows/ci.yml` | CI on pushes to `main` and pull requests: typecheck, lint, unit tests, build, and the extension's own check. Browser tests stay local (they need Edge). |

**When adding a write:** validate in the action with zod, keep rules in the service, and log a `change_event` in the same transaction. One user action is one transaction: if an action needs two services, add a service that wraps both. A rename or typo fix is `isSignificant: false`, so it doesn't reset an item's age. Nor do scenario edits, actuals or evidence corrections. A trend snapshot is the one write with no `change_event` (ADR 0007). History entries are permanent, so write them as prose: labels from `src/ui/labels.ts`, `formatCalendarDate`, and `formatFte` rather than stored codes or mFTE (a test enforces this).

**When changing the schema:**
- To add a column to an append-only table, hand-write `ADD COLUMN` instead of the rebuild drizzle-kit generates (0013).
- Edit `schema.ts`, then run `npm run db:generate`. Never edit an applied migration.
- When a table rebuild adds columns, drizzle-kit's `INSERT … SELECT` copies them from the old table, which
  lacks them. Remove them from both lists before the migration is first applied (0010, 0012), and test
  migrating a saved row in place.
- A drizzle-kit table rebuild drops that table's triggers, so recreate them in a custom
  migration (`npx drizzle-kit generate --custom --name=...`). The invariant test fails if
  any is missing.
- Add a new rule's trigger to `invariants.ts`, and give it a negative test using direct SQL.
- A new append-only or no-delete table also needs its keys in `REPLACE_GUARDED_KEYS`, and `_no_replace` guards in its migration.
- Export and import find tables from the database, so new tables need no code there.
  Extend the seed so the round-trip test covers them.

## Commands
| Command | What it does |
|---|---|
| `npm install` | Install dependencies, without install scripts (ADR 0012). Run one that's needed with `npm rebuild <pkg> --ignore-scripts=false` |
| `npm run build`, then `npm start` | Normal use, at http://127.0.0.1:3000. `start` applies pending migrations first. |
| `npm run dev` | Development only: `next dev` contacts the npm registry |
| `npm run typecheck`, `npm run lint`, `npm test` | Checks |
| `npm run test:e2e` | Build, then browser tests in the installed Edge, on throwaway databases (`tests/e2e/`). A spec that changes data gets its own server in `ports.ts`. |
| `python tests/oracle/finance_oracle.py` | Regenerate the finance oracle fixture (`--cases`, `--seed`, `--out`). Point `FINANCE_ORACLE_FIXTURE` at another file to test it |
| `npm run db:generate` | Generate a migration from `schema.ts` |
| `npm run db:migrate` | Apply migrations, with a backup first if the database holds data |
| `npm run seed` | Load demo data into an empty database (`-- --force` to replace, `-- --anchor YYYY-MM-DD` to fix dates) |
| `npm run db:reset -- --yes` | Replace the database with an empty one, with a backup first |
| `npm run backup` | Back up to `data/backups/` or the Settings location |
| `npm run restore -- <file>` | Restore a backup. Stop the app first. |
| `npm run export -- <file>` | Write a full JSON export |
| `npm run import -- <file>` | Import an export into an empty database. Stop the app first. |
| `npm run check` in `MCP/` | Type-check, lint, package and test the extension, after `npm ci` in both folders. `npm run test:app` tests it beside the built app |
| `npm run release:zip -- v1.2.3` | Build the release ZIP and `SHA256SUMS.txt` from a tag, in `release/`. The routine is in README "Releasing" |

Set `RND_DB_PATH` to work on a database other than `data/rnd.sqlite`.

## Don't
- Don't build features from the "parking lot" in `instructions.md` unless asked.
- Don't add authentication, cloud sync or external integrations. The local MCP extension in `MCP/` is the one exception.
- Don't silently delete or overwrite history to make a UI change easier.
- Don't let the dashboard become a wall of charts: every element must answer one of
  the eight success questions.
