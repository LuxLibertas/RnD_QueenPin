# R&D Portfolio Dashboard

A local-first web app that gives an R&D lead one view of a small team's portfolio: objectives, projects, milestones, decision gates, people and capacity, risks and decisions.

It runs on your own computer, keeps everything in one SQLite file, and makes no network calls at runtime. It has one user and no accounts. The team appears as data, not as users.

**It is not a task tracker.** There are no to-dos, checklists or time tracking. It exists to help the lead make better decisions while leaving scientists their autonomy.

- [Getting started](#getting-started)
- [What the app answers](#what-the-app-answers)
- [Screens](#screens)
- [Concepts and rules](#concepts-and-rules)
- [Settings](#settings)
- [Looking after your data](#looking-after-your-data)
- [Commands](#commands)
- [Architecture](#architecture)
- [Testing](#testing)
- [Privacy and security](#privacy-and-security)
- [Status and roadmap](#status-and-roadmap)
- [Known limits](#known-limits)
- [Troubleshooting](#troubleshooting)

## Getting started

You need [Node.js](https://nodejs.org/) 24 or later. Browser tests also need Microsoft Edge installed, but the app itself works in any modern browser.

```sh
npm install
npm run build
npm start
```

Open <http://127.0.0.1:3000>. `npm start` applies any pending database migrations first, and creates `data/rnd.sqlite` if it doesn't exist yet. The app then starts empty, ready for your own data.

To stop the app, press Ctrl+C in the terminal.

### Try it with demo data

The demo portfolio has seven people and a realistic mix of objectives, projects, gates and risks. Keep it in its own database so it can't mix with real data. `RND_DB_PATH` chooses which database every command uses, and it has to be set in the same terminal.

Git Bash:

```sh
export RND_DB_PATH=data/demo.sqlite
```

PowerShell:

```powershell
$env:RND_DB_PATH = "data\demo.sqlite"
```

Command Prompt:

```bat
set RND_DB_PATH=data\demo.sqlite
```

Then, in that terminal:

```sh
npm run db:migrate
npm run seed
npm start
```

Demo dates are set relative to today, so there's always something coming up. Close the terminal, or open a new one, to get back to your real database.

### Using another port

```sh
npm start -- -p 3001
```

### After updating the code

Run `npm install` and `npm run build` again, then `npm start`. If a migration is pending and the database holds data, it's backed up first.

## What the app answers

The brief sets eight questions the app should answer soon after opening it.

| Question | Where to look |
|---|---|
| 1. Are we working on the right objectives? | Dashboard, Portfolio health board; Objectives |
| 2. Which projects are progressing, delayed or blocked? | Dashboard, Portfolio health board and Needs attention; Projects; Portfolio Timeline, Dependency matrix for what holds what up |
| 3. What are the next important milestones and gates? | Dashboard, Decisions needed; Milestones & Gates; Portfolio Timeline |
| 4. What evidence supports our current approaches? | Objectives, Approaches and evidence tab; Risks & Decisions, Evidence tab |
| 5. Are resources allocated appropriately? | Dashboard, Team load; People & Resources, By work and Planned vs actual tabs; Portfolio Timeline, People and Costs views, and each item's Costs tab for spend against budget |
| 6. Who is overloaded or a single point of failure? | Dashboard, Team load and Needs attention; People & Resources, By person tab |
| 7. What decisions do I need to make? | Dashboard, Decisions needed |
| 8. What happens if priorities change? | People & Resources, What-if scenarios, for the effect on capacity and other work. For delivery dates, the Dependency matrix previews what a slip would push back |

## Screens

| Screen | Address | What it's for |
|---|---|---|
| Executive Dashboard | `/` | One summary for each question, each leading to the items behind it. See [The executive dashboard](#the-executive-dashboard) |
| Needs attention | `/attention` | Every automatic flag, with every reason. Opened from the dashboard |
| Trends | `/trends` | How the portfolio has moved between snapshots, including capacity by priority and importance. Opened from the dashboard |
| Objectives | `/objectives` | Outcomes and their success criteria. The Approaches and evidence tab shows each current hypothesis and what supports it. An objective's page shows its versions and what changed between them |
| Projects | `/projects` | Defined work, with planned, forecast and actual dates, health, required capacity and dependencies. Each project and objective has a Costs tab: planned spend, people's cost, the budget and how the forecast stands against it |
| Milestones & Gates | `/milestones-gates` | Every milestone and gate. A gate's page holds its acceptance criteria, evidence, decisions and conditions |
| People & Resources | `/people` | By person, By work and Planned vs actual tabs, and single points of failure. `/people/allocations` sets who works on what, today or over time. `/people/scenarios` models what-if moves before committing to them |
| Portfolio Timeline | `/timeline` | Views of the same plan, sharing the same filters. The Gantt puts everything on one time axis, with hotspots, dependency lines and drag-to-reschedule. People, Costs and Combined put bookings, spend, or both with the activities, by month or quarter. The Dependency matrix (`?view=matrix`) shows what waits on what, and previews what a slip would move |
| Risks & Decisions | `/risks-decisions` | A 5 × 5 risk matrix and register, the decision log, gate history across the portfolio, a searchable evidence repository, and the activity log |
| Settings | `/settings` | Thresholds, display preferences, legend, backup, export, import and restore |

### The executive dashboard

The dashboard summarises, and everything on it opens the items behind it ([ADR 0010](docs/decisions/0010-executive-dashboard-summaries.md)).

- **Key figures.** Six cards, each opening the filtered list behind its number.
- **Decisions needed.** Each gate or condition is a diamond on one time axis: overdue to the left of today, the look-ahead to the right. A hollow diamond is pinned to the edge because its date lies beyond the axis. Each row opens its gate.
- **Team load.** One bar per person for the utilisation window, against a line at 100%. People over capacity come first, in red with a cross. Each bar opens that person.
- **Needs attention.** A tile for each group, with its count, how many are Act and how many Watch, and the worst three with their first reason.
- **Portfolio.** Objectives by confidence and projects by health. Each card shows one figure: a project's schedule slip, or an objective's criterion furthest from target. **Full table** opens the Objectives or Projects list with every column.

### Needs attention

Flags fall into **Schedule**, **Resources and people**, **Risks** and **Freshness**. The dashboard shows a summary, and `/attention` lists every flagged item, one row each with all its reasons, marked **Act** or **Watch**.

Flags can't be dismissed or snoozed. To clear one, deal with its cause.

### Rescheduling on the timeline

You can drag open milestones, undecided gates and project bars. Dragging a project's body moves both forecast dates, and dragging its right edge moves only the end.

- A drag saves at once, and **Undo** reverses it. Both are written to history.
- Undo covers only the latest move and is lost on reload. After that, move the item back by hand.
- Baselines never move. Nor can you drag finished items, a started project's start date, a deferred gate or an objective's bar.
- Dragging needs a pointer. For the keyboard, each marker is also a link to a page with **Move forecast**.

### Reading the dependency matrix

The matrix is a design structure matrix: every objective, project and milestone on show is both a row and a column, and a mark means **the row waits on the column**. Read across a row for what it needs, and down a column for what it holds up. Beside each name, a small bar shows its dates on a shared scale, with today as a red line.

- **Marks** show the state of each dependency by shape as well as colour: a dot is waiting and on course, a triangle is a knock-on that could push a date, a cross means the blocker stopped without delivering, and a tick means already met. A number means several links rolled up into one cell.
- **Collapsed work stands for its milestones.** Their links show in the work item's row and column. Expand a row to see them one by one.
- **Arrange** the rows three ways:
  - **As planned** follows the Gantt's order, with a shaded block for each work item.
  - **By date** sorts by start, so a mark above the diagonal waits on something that starts later.
  - **By flow** puts every row below what it waits on, so work at the same depth can run side by side. Work that waits on each other forms a hatched block marked **Loop**. A loop between collapsed items may only be a hand-off between their milestones, and expanding them shows which.
- **Click a name** to trace everything it waits on (Upstream) and everything waiting on it (Downstream), through chains. The rest of the matrix dims.
- **If it slipped** previews what a 1, 2, 4 or 8 week slip would push back, and by how much. A work item slips with its open milestones. The preview saves nothing.
- **Click a cell** to see its dependencies, remove one, or add one between those two items. A dependency that would make a loop is refused before anything is saved. Changes are written to history, as they are anywhere else.
- **Only linked work** hides everything with no dependencies on show.

The arrangement is kept in the address, like the filters, so a view can be bookmarked.

From the keyboard, the matrix is one stop for Tab, starting on the first name. Arrow keys move around it, **Enter** opens a name or a cell, and **Escape** clears the selection. On a name, **Right** expands it and **Left** collapses it, or goes back to its parent from a milestone.

### Keyboard shortcuts

Shortcuts don't fire while you're typing in a field.

| Keys | Action |
|---|---|
| `/` or `Ctrl K` | Search every record, archived ones included |
| `?` | List the shortcuts |
| `g` then `d` | Executive Dashboard |
| `g` then `o` | Objectives |
| `g` then `p` | Projects |
| `g` then `m` | Milestones & Gates |
| `g` then `e` | People & Resources |
| `g` then `t` | Portfolio Timeline |
| `g` then `r` | Risks & Decisions |
| `g` then `s` | Settings |

## Concepts and rules

| Term | Meaning |
|---|---|
| **Objective** | A desired outcome with success criteria. The route is uncertain, it may have no project, and it's versioned as it evolves |
| **Hypothesis / approach** | A line of attack on an objective |
| **Project** | Defined development work with scope, dates and deliverables |
| **Milestone** | A deliverable or event. Not a gate |
| **Dependency** | One objective, project or milestone waiting for another to start or to finish. A gate can't be either end |
| **Gate** | A formal, evidence-based decision point. Its acceptance criteria can be locked in advance |
| **Gate decision** | GO, CONDITIONAL GO, PIVOT, NO-GO or DEFER |
| **Allocation** | A share of a person's capacity on a work item over a date range |
| **Requirement** | The capacity a work item needs over a date range |
| **Scenario** | A what-if layer of allocations over the real plan. It can be compared with the plan, then promoted or discarded |
| **Cost line** | Planned spend on a work item that isn't people: materials and consumables, external services, equipment or other. It follows the work's dates unless set to fixed months |
| **Monthly cost** | What one full-time month of a person costs, fully loaded. Their time on work costs this times their FTE on it |
| **Budget** | A frozen copy of a work item's forecast, by month and category. It changes only by a re-baseline with a reason, and the old one stays on record |
| **Single point of failure** | Critical work that depends on one person, or on a skill only one person has |
| **Stale** | Not meaningfully updated within the Settings threshold. A rename doesn't count as an update |

These rules shape how the app behaves:

- **History is permanent.** Gate decisions, objective versions, the decision log and change events can't be edited or deleted. To correct one, add a new record that points at the old one, which stays visible.
- **Archive, don't delete.** Core records are archived, and a gate never vanishes when work is restructured.
- **Planned, forecast and actual dates are separate.** Only an explicit, logged re-baseline changes a baseline.
- **Locked criteria stay honest.** A locked gate's criteria can still change, but each change is recorded and marked as post-hoc.
- **The app warns, and only people change dates.** If something late affects what waits on it, the app says what could slip and why. It never moves a date itself. Dependency loops are refused.
- **Stopped work holds nothing up.** Finished or cancelled work raises no flags and doesn't delay anything by date, and time booked on it leaves everyone's load. Whatever still waits on a blocker that stopped or was archived before doing its part is told, at Act severity.
- **Work with no capacity is over capacity.** If leave removes all of someone's capacity for the utilisation window, any work they hold flags them, ahead of everyone else.
- **Open conditions never drop out of sight.** A CONDITIONAL GO condition with no due date always appears in Decisions needed, after the dated ones.
- **Progress is never "% of milestones completed".** Projects show their schedule position and a health rating. Objectives show progress against success criteria, confidence and their approaches.
- **"Delayed" is worked out from dates**, not stored as a status.
- **The past stays as planned.** Allocation changes can't start before today, so earlier rows remain the plan as it stood.
- **Resolving a scenario is final.** Promoting one applies it from today, needs a rationale for the decision log, and skips anything already over, archived or stopped. Promoted and discarded scenarios stay on record.
- **Actuals are recorded by exception.** Nothing is measured: a month reads "as planned" unless someone corrects it, and every figure says which.
- **Costs move with the plan.** A cost line that follows the work re-spreads when its dates change, and people's cost follows their bookings. Nothing stored moves. The budget stays as it was set, so a slip shows as an overrun. Money is in whole pounds (or the currency chosen), and months always add up to the total.

## Settings

Every automatic flag reads its threshold from Settings, under **Preferences and thresholds**.

| Setting | Default | Effect |
|---|---|---|
| Show capacity as | FTE % | Display only: FTE percentage or hours per week |
| Standard hours per week | 40 | Converts FTE to hours for display |
| Milestone look-ahead | 30 days | How far ahead milestones count as coming up |
| Gate look-ahead | 30 days | How far ahead gates and dated conditions reach Decisions needed |
| Stale after | 30 days | When an item with no meaningful update is flagged |
| Utilisation window | 28 days | The period utilisation is averaged over |
| Over-allocation tolerance | 0% | How far above 100% someone can go before being flagged |
| Maximum simultaneous priorities | 3 | Above this many work items at once, a person is flagged |
| Critical risk score | 15 | Probability × impact at or above this is critical |
| Hotspot minimum | 3 events | Gates or critical milestones needed to mark a hotspot |
| Hotspot window | 7 days | The period those events must fall within |
| Planning horizon | 6 months | How far ahead the allocation view and scenario comparisons look, and how far back Planned vs actual reports |
| Days between trend snapshots | 7 days | How old the last snapshot must be before opening the app takes another |
| Currency | GBP | The currency money is shown in. Display only: amounts aren't converted |
| Budget tolerance | 5% | How far a forecast can go over its budget before it's flagged |
| Backup folder | Empty | Where backups go. Empty means a `backups` folder beside the database |

## Looking after your data

Everything lives in one file, `data/rnd.sqlite` by default. The `data/` folder is gitignored, so real data and backups don't go to Git.

| Task | In the app (Settings) | From the command line |
|---|---|---|
| Back up | Back up now | `npm run backup` |
| Restore a backup | Restore from a backup file | `npm run restore -- <file>` |
| Export to JSON | Download a full export (JSON) | `npm run export -- <file>` |
| Import an export | Import an export | `npm run import -- <file>` |

**Stop the app before running `restore` or `import` from the command line.** The Settings versions can be used while it's running.

- **Backup or export?** A backup is a full copy of the database, and is the one to rely on. An export is readable JSON holding the same data, useful for inspection or moving elsewhere.
- **Import needs an empty database.** On a database that already holds data it's refused, so run `npm run db:reset -- --yes` first, or restore a backup instead.
- **Safety copies are automatic.** Restore, reset and `seed -- --force` first back up a database that holds data, and migrating does the same. Files are named by date and reason, for example `rnd-20261103-072450-pre-reset.sqlite`.
- **Back up somewhere else as well.** The default folder sits on the same disk as the database, so it won't survive that disk failing. Set **Backup folder** to a synced or external location.

## Commands

| Command | What it does |
|---|---|
| `npm install` | Install dependencies |
| `npm run build` | Build the production app |
| `npm start` | Apply pending migrations and serve at <http://127.0.0.1:3000> |
| `npm run dev` | Development server. Note that `next dev` contacts the npm registry, so use `npm start` for normal use |
| `npm run typecheck` | Check types |
| `npm run lint` | Run ESLint |
| `npm test` | Run unit and integration tests |
| `npm run test:watch` | Run those tests in watch mode |
| `npm run test:e2e` | Build, then run browser tests in Edge on throwaway databases |
| `npm run db:generate` | Generate a migration from `schema.ts` |
| `npm run db:migrate` | Apply migrations, with a backup first if the database holds data |
| `npm run db:reset -- --yes` | Replace the database with an empty one, with a backup first |
| `npm run seed` | Load demo data into an empty database. Add `-- --force` to replace existing data and `-- --anchor YYYY-MM-DD` to fix the dates |
| `npm run backup` | Back up to the Settings location |
| `npm run restore -- <file>` | Restore a backup. Stop the app first |
| `npm run export -- <file>` | Write a full JSON export |
| `npm run import -- <file>` | Import an export into an empty database. Stop the app first |

Set `RND_DB_PATH` to work on a database other than `data/rnd.sqlite`.

## Architecture

| Area | Choice |
|---|---|
| App | Next.js 16 (App Router), React 19, TypeScript 6 in strict mode |
| Database | SQLite through better-sqlite3, with Drizzle ORM and its own migration runner |
| Validation | zod |
| Styling | CSS Modules with tokens in `src/app/globals.css`, and custom SVG for charts |
| Fonts | Self-hosted from `src/fonts/` (Cormorant Garamond and Jost) |
| Tests | Vitest, Playwright and axe |

**How data flows:** Server Components read, and Server Actions write. Route handlers are used only for downloads and the search index. There's no client cache or state library.

| Path | Responsibility |
|---|---|
| `src/domain/` | Pure functions and vocabularies: flags, utilisation, progress, knock-ons. No database, React or Node, which ESLint enforces. Takes `today` and thresholds as arguments |
| `src/server/db/` | Connection, schema, migration runner, and the invariants the triggers must uphold |
| `src/server/services/` | Writes: a transaction, plus a `change_event` in that same transaction |
| `src/server/queries/` | Read models for screens |
| `src/server/data-transfer/` | Export, import, backup and restore |
| `src/server/seed/` | The demo portfolio, built through the real services |
| `src/app/`, `src/ui/` | Routes and components, with no SQL or business rules. `src/app/_panels/` holds the quick-edit side panels |
| `migrations/` | drizzle-kit output, plus custom SQL for triggers |
| `scripts/` | Command-line wrappers |
| `tests/` | Integration tests, and browser tests in `tests/e2e/`. Unit tests sit beside the code in `src/domain/` |
| `data/` | The real database and backups (gitignored) |

Key design points:

- **One parent type.** Objectives and projects share a `work_item` supertype, so a milestone, gate or risk has one parent column whichever kind it belongs to.
- **Capacity is absolute.** It's stored as integer mFTE (1000 = 1.0 FTE) and converted only for display.
- **The database enforces the rules.** Foreign keys, CHECK constraints and triggers guard relationships, append-only history, baselines and locked criteria, not just the app code. They hold against direct SQL too, including `INSERT OR REPLACE`.
- **Calendar dates are not timestamps.** Date-only values are stored as `YYYY-MM-DD`.

The reasoning is recorded in `docs/decisions/`:

- [0001: Application stack](docs/decisions/0001-stack.md)
- [0002: Items that belong to a project or an objective](docs/decisions/0002-work-item-supertype.md)
- [0003: Capacity unit and scenario semantics](docs/decisions/0003-capacity-and-scenarios.md)
- [0004: Enforcing history in the database](docs/decisions/0004-history-enforcement.md)
- [0005: The app warns about knock-ons, and only people change dates](docs/decisions/0005-warn-rather-than-change.md)
- [0006: How a scenario is compared and promoted](docs/decisions/0006-scenario-comparison-and-promotion.md)
- [0007: Trend snapshots](docs/decisions/0007-trend-snapshots.md)
- [0008: Actual resource consumption is recorded by exception](docs/decisions/0008-actuals-by-exception.md)
- [0009: The timeline as a dependency matrix](docs/decisions/0009-dependency-matrix.md)
- [0010: The executive dashboard summarises, and the lists hold the detail](docs/decisions/0010-executive-dashboard-summaries.md)
- [0011: Finance is a layer on the plan, not a separate budget](docs/decisions/0011-finance-layer.md)

Other documents:

- [`instructions.md`](instructions.md) is the full product brief.
- [`CLAUDE.md`](CLAUDE.md) is the working guidance for changing this code, including the steps for adding a write or changing the schema.

## Testing

```sh
npm run typecheck
npm run lint
npm test
npm run test:e2e
```

- **`npm test`** covers the pure domain logic, the services, the database triggers (with negative tests using direct SQL) and the export and import round trip.
- **The finance arithmetic** is also checked against an independent Python model using exact fractions (`tests/oracle/finance_oracle.py`, standard library only). It writes random cases to a committed fixture that `npm test` compares pound for pound. Run it again with `--cases` and `--seed` for a bigger sweep, and set `FINANCE_ORACLE_FIXTURE` to test that file.
- **`npm run test:e2e`** runs real journeys against production builds in the installed Edge, each on a throwaway database. It also checks for console errors, serious axe accessibility findings and any request leaving the machine.

Tests never touch `data/rnd.sqlite`.

ESLint skips `.claude/`. Claude Code keeps temporary git worktrees there, each a full copy of the repo that may have its own `.next/` build, so linting them reports thousands of problems in generated code. Remove a finished worktree with `git worktree remove <path>`.

A change is done when types, lint and tests pass, the seed still loads, the export and import round trip still passes, and the affected screen works with both the seed data and an empty database.

## Privacy and security

- **Nothing leaves your computer.** There's no telemetry, CDN or remote font, and Next's telemetry is turned off by `scripts/run-next.mjs`. `npm install` and `npm run dev` do use the network; `npm start` doesn't.
- **Localhost only.** The server binds to `127.0.0.1`, and requests whose `Host` header isn't local are refused.
- **There's no login.** Anything running on your computer can reach the app while it's running.
- **The database isn't encrypted.** Anyone who can read the file or a backup can read the data, so treat backups accordingly.

### Dependency audit

Check with `npm audit --omit=dev`, which covers what the running app uses. It should report 0 vulnerabilities, and anything it does report needs looking at.

A plain `npm audit` reported 20 moderate findings on 2026-11-03. They come from two advisories in development tools:

| Advisory | Comes in through | Why it doesn't affect the app |
|---|---|---|
| esbuild 0.24.2 or earlier: a website can read responses from esbuild's development server | `drizzle-kit` | Needs esbuild's server running, and no call to it was found in `drizzle-kit` or its loader. `drizzle-kit` only runs when generating a migration |
| minimatch before 11.0.1: denial of service from crafted file patterns | ESLint and its plugins | ESLint reads patterns from this repo's own config, and only runs when linting. The worst realistic case is a slow lint |

**Don't run `npm audit fix --force`.** It proposes downgrades to very old versions, such as `eslint@4.0.0` and `drizzle-kit@0.18.1`, which would be likely to break linting and migrations. Normal upgrades don't clear these findings either.

Look at the full audit again when `drizzle-kit` 1.0 goes stable, or if it reports a high or critical finding.

## Status and roadmap

| Phase | Scope | Status |
|---|---|---|
| 0: Foundations | Schema, migrations, history enforcement, seed, backup, export and import | Done |
| 1: Core portfolio | Dashboard, timeline, detail pages and editing | Done |
| 2: Management intelligence | Attention panel, resource views, risks, decision log, dependencies, drag-to-reschedule, version diffs | Done |
| 3: Advanced planning | Time-varying allocation UI, what-if scenarios, planned against actual resource use, snapshots and trends, evidence repository | Done |
| Beyond the brief | The timeline as a dependency matrix, with loop detection, chain tracing and a slip preview | Done |
| Beyond the brief | Finance: cost lines, people's cost, budgets against forecast, and People, Costs and Combined timeline views | Done |

Out of scope for now: AI features, authentication and multi-user editing, cloud sync or hosting, task-level management, and integrations with tools such as ELNs and LIMS. Further ideas are kept in the parking lot in `instructions.md`, section 11.

## Known limits

- **Not tested:** real screen-reader use and touch screens.
- **Undo on the timeline** covers only the latest move and is lost on reload.
- **Dragging** needs a pointer. Each marker also links to a page with **Move forecast**.
- **Dependencies** can be added and removed on project and milestone pages, and in the dependency matrix, which also covers objectives. Objective pages show them read-only.
- **The dependency matrix** gets hard to read beyond about 60 rows. Collapse rows, filter, or use **Only linked work**.
- **The slip preview** moves one item at a time, and only dates. It doesn't account for people or capacity.
- **A milestone's own history** doesn't show its dependency changes. They appear in the project's history and in Activity.
- **Time booked on stopped work** stays on record but raises no prompt. It's listed on the person's page, not counted in load, and doesn't appear in the allocation grid.
- **History recorded before an upgrade** isn't rewritten. Evidence added to a project before this was fixed still isn't attributed to it.
- **Scenarios change allocations only**, not hires, requirements or priorities. The comparison can't show delivery dates, because nothing links time spent to when work lands.
- **Actuals are only as good as their upkeep.** With no corrections, actual equals planned.
- **Finance is a forecast only.** Actual spend isn't recorded, scenarios can't add cost lines (though their changes to bookings are costed), and trend snapshots don't include money.
- **Trend snapshots need the app to be opened.** None are taken while it's closed, so gaps stay visible and aren't filled in afterwards.

## Troubleshooting

**"This app only answers on localhost."** Open it at <http://127.0.0.1:3000> or `http://localhost:3000`, not through a computer name or IP address.

**The port is already in use.** Another copy is probably running. Stop it, or use `npm start -- -p 3001`.

**`npm start` fails because there's no build.** Run `npm run build` first.

**The app shows no data, or the wrong data.** Check which database the terminal is using: `RND_DB_PATH` lasts as long as that terminal. Unset, the app uses `data/rnd.sqlite`.

**"The database already holds data."** `npm run seed` won't overwrite anything. To replace the data, stop the app and run `npm run seed -- --force`, which backs up first.

**"Import needs an empty database."** Run `npm run db:reset -- --yes` first, or use restore with a backup.

**Browser tests can't start.** They use the installed Microsoft Edge, and need ports from 3100 upwards free.

## Licence

[MIT](LICENSE). You're free to use, change and share this code, including as a starting point for your own R&D management tool.

The fonts in `src/fonts/` aren't covered by the MIT licence. They keep their own, the SIL Open Font License 1.1, which has to stay with them if you share them: [Cormorant Garamond](src/fonts/OFL-cormorant-garamond.txt) and [Jost](src/fonts/OFL-jost.txt).
