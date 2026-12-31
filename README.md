# R&D QueenPin

**See your whole R&D portfolio on one screen: objectives, projects, decision gates, people's time and money. It runs on your own computer and works offline.**

## Genesis

R&D can look perfectly organised on paper. Gantt charts are green, milestones are on track, resources are allocated. Yet somewhere in the fog of war, a project is quietly heading down a rabbit hole.

By the time the warning signs become obvious, months may have been lost.

I developed R&D QueenPin to change that.

Think of a chessboard. The Queen is the most versatile piece, moving freely across the board, changing direction and seeing opportunities that others cannot. That is how an R&D leader should be able to operate.

Move between Gantt charts, Design Structure Matrices, resource allocation, Go/No-Go gates and the ever-changing dynamics of research. Look at the same battlefield from different perspectives. Spot dependencies, recognise emerging risks and make the difficult calls: GO, PIVOT or NO-GO.

Build your R&D empire. But remember: sometimes the smartest move is to sacrifice a piece, abandon a position or kill a project before it consumes the entire game.

## What it is

R&D QueenPin is a free, open-source app for the person who leads a small research and development team, in a deep-tech startup, a university lab or a corporate innovation group. It shows what the team is pursuing, whether it's progressing, which go/no-go decisions are coming up, who's overloaded and what the plan will cost. All of it reads from one database file on your own machine.

[![MIT licence](https://img.shields.io/badge/licence-MIT-blue)](LICENSE)
![Node.js 24+](https://img.shields.io/badge/node-24%2B-green)
![Runs offline](https://img.shields.io/badge/network-none%20at%20runtime-lightgrey)
![AI: none built in, connect your own if you like](https://img.shields.io/badge/AI-optional%2C%20your%20own-lightgrey)

![The executive dashboard: key figures, decisions coming up, team load and flags that need attention](docs/images/dashboard.png)

> **It is not a task tracker.** There are no to-dos, tickets or timesheets. It's built for a leader making portfolio decisions, and it leaves scientists to run their own work.

### With or without AI

QueenPin has no AI built in, and works fully without one. If you'd like your own AI assistant to help, there's an optional extension.

- **No AI.** Install QueenPin and use it. Nothing leaves your computer, and there's nothing to switch off.
- **With your own AI.** MCP (Model Context Protocol) is an open standard that lets an AI app use other software. With the [MCP extension](MCP/README.md), an AI you already use, such as Claude, can read your portfolio, answer questions about it and, if you allow it, make changes.

**What that's good for:** asking "what needs a decision this month?", preparing a portfolio review, entering updates from meeting notes, trying a what-if, or making QueenPin one step in a larger workflow.

**You stay in control.** The extension starts read-only, with costs hidden. Permanent changes need your approval, and every change the AI makes is marked as AI in the history. You can go back to working by hand at any time: it's the same data and the same rules.

**Before you connect one:** what your AI reads goes to that AI's provider. Check that your organisation allows it.

It's tested with Claude Code. Claude Desktop and Visual Studio Code should work, but haven't been tested. Services that can only connect to a web address, such as Microsoft Copilot Studio, can't use it.

### Who this README is for

| If you... | Read |
|---|---|
| Lead an R&D team and want to know whether this suits you | [Why use it](#why-use-it) and [A quick tour](#a-quick-tour) |
| Want to install it and use it, without programming | [Part 1: Using R&D QueenPin](#part-1-using-rd-queenpin) |
| Want your own AI to work with it | [With or without AI](#with-or-without-ai), then the [extension's own guide](MCP/README.md) |
| Want to change the code or build your own version | [Part 2: For developers](#part-2-for-developers) |

<details>
<summary><strong>Full contents</strong></summary>

- [Genesis](#genesis)
- [What it is](#what-it-is)
  - [With or without AI](#with-or-without-ai)
- [Why use it](#why-use-it)
- [A quick tour](#a-quick-tour)
- [Is it right for you?](#is-it-right-for-you)
- [Part 1: Using R&D QueenPin](#part-1-using-rd-queenpin)
  - [1. Install it on a new computer](#1-install-it-on-a-new-computer)
  - [2. Start, stop and update](#2-start-stop-and-update)
  - [3. Try it with demo data](#3-try-it-with-demo-data)
  - [4. Your first half hour](#4-your-first-half-hour)
  - [5. The ideas behind it](#5-the-ideas-behind-it)
  - [6. Screen by screen](#6-screen-by-screen)
  - [7. How do I...?](#7-how-do-i)
  - [8. Rules the app keeps](#8-rules-the-app-keeps)
  - [9. Settings](#9-settings)
  - [10. Looking after your data](#10-looking-after-your-data)
  - [11. Privacy](#11-privacy)
  - [12. Known limits](#12-known-limits)
  - [13. Troubleshooting](#13-troubleshooting)
- [Part 2: For developers](#part-2-for-developers)
- [Questions people ask](#questions-people-ask)
- [Licence](#licence)

</details>

## Why use it

Most small R&D teams track their portfolio in spreadsheets, slide decks and the lead's head. Ticket trackers such as Jira or Asana give the opposite: too much detail about tasks, and too little about objectives, evidence and decisions. R&D QueenPin sits between the two.

- **It answers the eight questions a research lead keeps asking.** Are we working on the right objectives? What's progressing, slipping or blocked? Which milestones and gates come next? What evidence supports our approaches? Is time going to the right places? Who's overloaded or a single point of failure? What decisions do I need to make? What happens if priorities change?
- **Decision gates are taken seriously.** You can lock a gate's acceptance criteria before the evidence arrives. Any criterion added after that is marked post-hoc. Each gate records GO, CONDITIONAL GO, PIVOT, NO-GO or DEFER, the rationale and any conditions, and keeps them for good.
- **It handles exploratory work as well as delivery.** An *objective* is an outcome whose route is still uncertain, with hypotheses and evidence and no project required. A *project* is defined work with dates and deliverables. Both share the same people, gates and timeline.
- **People's time is planned once and seen from both sides.** One booking of a person's time shows on their page and on the work's page, so the two can't disagree. Over-allocation, under-resourced work and single points of failure are flagged automatically.
- **"What if" before you commit.** Try moving people between work in a scenario. See what happens to load, shortfalls and flags. Then promote it to the plan or discard it.
- **Costs follow the plan.** Materials, services, equipment and people's time are costed month by month. When work slips, the forecast moves with it, and the frozen budget shows the overrun.
- **History can't be rewritten.** Gate decisions, objective versions, the decision log and every change are append-only, enforced by the database itself. Mistakes are corrected with a new record, and the old one stays visible.
- **Your data stays with you.** There's no cloud, account or telemetry, and no AI unless you connect your own. Everything lives in one SQLite file that you can back up by copying it.

## A quick tour

These screenshots use the built-in demo portfolio: a fictional seven-person team working on DNA constructs, mRNA and lipid formulation.

**Portfolio Timeline.** Objectives, projects, milestones and gates on one time axis. Dependency lines, knock-on warnings and decision hotspots are drawn on it. Drag a marker to reschedule, and the move is logged.

![Gantt view of the portfolio timeline with dependencies, a knock-on and a decision hotspot](docs/images/timeline-gantt.png)

**Dependency matrix.** What waits on what, arranged by flow so loops and long chains stand out. It can preview what a one-, two-, four- or eight-week slip would push back.

![Dependency matrix arranged by flow, showing a loop and a knock-on](docs/images/timeline-matrix.png)

**Decision gates.** The question, the acceptance criteria (lockable in advance), the evidence and every decision taken.

![A decision gate's page](docs/images/gate.png)

**People and capacity.** Who's booked on what, against what they can give, with leave taken into account.

![People and Resources, By person view](docs/images/people.png)

**What-if scenarios.** Move someone's time and see whose load and which flags change before you commit.

![A what-if scenario comparing today's plan with a proposed move](docs/images/scenario.png)

**Costs against budget.** Forecast spend by month against the frozen budget, with overruns flagged.

![A project's Costs tab, showing a forecast over budget](docs/images/project-costs.png)

**Objectives.** Success criteria with measured values, confidence over time, hypotheses and the evidence for each.

![An objective's page](docs/images/objective.png)

<details>
<summary>More screenshots: Needs attention, Risks & Decisions, Combined timeline, dark theme</summary>

![Needs attention: every flag, with its reasons](docs/images/attention.png)

![Risks & Decisions: the 5 × 5 risk matrix and register](docs/images/risks.png)

![The timeline's Combined view: activities, bookings and spend by month](docs/images/timeline-combined.png)

![The dashboard in the dark theme, which follows your computer's setting](docs/images/dashboard-dark.png)

</details>

## Is it right for you?

**A good fit if:**

- You lead roughly 3 to 15 people doing research or development, and you're the one who keeps the portfolio picture up to date.
- Your work mixes open-ended scientific objectives with projects that have deliverables.
- You run, or want to run, evidence-based stage gates.
- You need to see capacity and cost without a full PPM or ERP system.
- Your data has to stay on your machine, for confidentiality, IP or institutional policy.

**Not a good fit if:**

- You need several people editing at once. It has one user and no logins. The team appears as data, not as users.
- You want task boards, sprints or time tracking.
- You need it hosted on a server for a whole department.
- You need actual-spend accounting. Finance here is a forecast and budget, not a ledger.

---

# Part 1: Using R&D QueenPin

Everything in this part is written for someone who doesn't program. You'll type a handful of commands into a terminal window, and each one is given exactly.

## 1. Install it on a new computer

The app is built and tested on Windows 11. It uses nothing specific to Windows, so macOS and Linux should work, but they haven't been tested.

You'll need about 1 GB of free disk space and an internet connection for the installation. After installation, the app needs no internet connection.

### Step 1: Install Node.js

Node.js is the engine the app runs on.

1. Go to <https://nodejs.org/> and download the **LTS** version, **24 or later**. The app is tested on Node.js 24 and 26.
2. Run the installer and accept the defaults. On Windows, if you're offered *Automatically install the necessary tools*, you can leave it unticked. It's only needed if step 4 below fails.
3. Check that it worked. Open a terminal:
   - **Windows:** press the Windows key, type `cmd` and press Enter. This opens Command Prompt.
   - **macOS:** press Cmd+Space, type `Terminal` and press Enter.

   Then type the following and press Enter:

   ```sh
   node --version
   ```

   You should see `v24` or a later number. If you see "not recognised" or "command not found", close the terminal, open a new one and try again. If that doesn't help, restart the computer.

### Step 2: Get the code

Your data will live inside the app's folder, so give it a permanent place that isn't synced to the cloud. On Windows, use your home folder: `C:\Users\<your name>\RnD_QueenPin`. On macOS, use `~/RnD_QueenPin`.

Don't use Documents or Desktop: Windows 11 often syncs them to OneDrive. Syncing a database while the app is using it can damage it, and it copies your data off your computer. Don't use Downloads either.

**Easiest: download the release ZIP.**

1. Open the [latest release](https://github.com/LuxLibertas/RnD_QueenPin/releases/latest). Under **Assets**, download `RnD_QueenPin-<version>.zip`, for example `RnD_QueenPin-0.2.1.zip`, and `SHA256SUMS.txt`. The **Source code** links that GitHub adds hold the same code, but have no checksum to check them against.
2. Check the download (recommended). Open Command Prompt (press the Windows key, type `cmd`, press Enter) and type, with your version number:

   ```bat
   certutil -hashfile "%USERPROFILE%\Downloads\RnD_QueenPin-0.2.1.zip" SHA256
   ```

   The long string of letters and digits it prints must match the one beside that file name in `SHA256SUMS.txt`. On macOS, use `shasum -a 256 ~/Downloads/RnD_QueenPin-0.2.1.zip`. On Linux, `sha256sum -c --ignore-missing SHA256SUMS.txt` in the download folder prints `OK`. If they don't match, delete the ZIP and download it again. If they still don't match, don't use it, and please report it as [SECURITY.md](SECURITY.md) describes.
3. Right-click the ZIP and choose **Extract All**. Choose your home folder, `C:\Users\<your name>`, as the destination.
4. This creates a folder called `RnD_QueenPin-0.2.1`. Rename it to `RnD_QueenPin`, removing the version number.

Open the folder. You should see `package.json` and `install.bat` straight away, not another folder.

**If you use Git:** in a terminal in your home folder, type:

```sh
git clone https://github.com/LuxLibertas/RnD_QueenPin.git
```

This gives you the latest code on `main`, which can be ahead of the latest release. To use a release instead, run `git checkout` with its tag in the new folder, for example `git checkout v0.2.1`.

### On Windows, the quick way: install.bat

In the `RnD_QueenPin` folder, double-click **`install.bat`**. It checks Node.js, installs the app's components, builds the app and offers to start it. From then on, double-click **`start.bat`** to start the app (section 2). You can skip steps 3 to 5.

Windows may warn that the file came from the internet. Choose **Run**, or **More info** and then **Run anyway**. If Windows blocks it outright, as some work computers do, follow steps 3 to 5 instead. They do the same job.

### Step 3: Open a terminal in that folder

- **Windows:** open the folder in File Explorer. Click the address bar at the top, type `cmd` and press Enter. Command Prompt opens, already in that folder.
- **macOS:** in Terminal, type `cd ` (with a space after it), drag the folder onto the Terminal window and press Enter.

To check you're in the right place, type `dir` on Windows or `ls` on macOS. You should see `package.json` in the list.

> **On Windows, use Command Prompt, not PowerShell.** Windows Terminal and **Open in Terminal** start PowerShell, which on many computers refuses to run `npm` with "running scripts is disabled on this system". If you're in PowerShell (the line starts with `PS`), type `cmd` and press Enter. That switches the same window to Command Prompt, in the same folder.

**Finding your way in Command Prompt.** Command Prompt from the Start menu opens in your home folder, `C:\Users\<your name>`. The line before the `>` shows which folder you're in. These are all you need:

| Type | To |
|---|---|
| `dir` | List what's in this folder |
| `cd RnD_QueenPin` | Go into the folder called `RnD_QueenPin` |
| `cd ..` | Go up one level |
| `cd %USERPROFILE%\RnD_QueenPin` | Go straight to the app's folder, from anywhere |

Press **Tab** while typing a folder name to complete it.

### Step 4: Install and build

Type these one at a time, and wait for each to finish:

```sh
npm install
npm run build
```

`npm install` downloads the app's components, which takes a minute or two. `npm run build` prepares the app to run, which takes a minute or so. Warnings are normal. You'll see that `@esbuild-kit/esm-loader`, `@esbuild-kit/core-utils` and `eslint` are deprecated: they're development tools the running app doesn't use, and the first two are explained in [Dependency audit](#dependency-audit). If npm offers a new major version of itself, ignore it: the npm that comes with Node.js is the one the app is tested with. Only a line containing `ERR!` means something went wrong. If it does, see [Troubleshooting](#13-troubleshooting).

### Step 5: Start it

```sh
npm start
```

When the window shows `Ready`, open your web browser at **<http://127.0.0.1:3000>**. Bookmark it.

The first start creates an empty database at `data/rnd.sqlite`, inside the app's folder. The dashboard then shows a **Getting started** checklist.

## 2. Start, stop and update

| To... | Do this |
|---|---|
| **Start** the app | **Windows:** double-click `start.bat` in the app's folder. Your browser opens when the app is ready. **Or**, on any system: open a terminal in the app's folder (step 3), run `npm start`, and open <http://127.0.0.1:3000>. Either way, keep the window open while you use the app. |
| **Stop** it | Click the window and press **Ctrl+C**, or close the window. If Windows asks *Terminate batch job (Y/N)?*, type `Y` and press Enter. |
| **Use another port** | `npm start -- -p 3001`, then open <http://127.0.0.1:3001> |
| **Update** to a newer version | See below. |

**Updating.** Back up first: **Settings → Back up now**. Then:

- **If you used Git:** run `git pull`, or, if you're on a release, `git fetch --tags` and `git checkout` the new tag. Then run `npm install`, `npm run build` and `npm start`.
- **If you downloaded a ZIP:** stop the app, then download and check the latest release as in [step 2](#step-2-get-the-code), and extract it into your home folder. It lands beside your current copy, in a folder named after its version. Copy the whole `data` folder from your old copy into the new one. Then, in the new folder, double-click `install.bat` on Windows, or run `npm install`, `npm run build` and `npm start`. Keep the old folder until you're happy with the new one.

If the update changes the database, `npm start` makes a safety backup first and then upgrades the database for you. The older version can't open it after that, so to go back, restore that backup with the older version. If you use the MCP extension, update it at the same time: the two need the same version number.

**Which version do I have?** The **About** page shows it. The [releases page](https://github.com/LuxLibertas/RnD_QueenPin/releases) lists what changed in each one.

## 3. Try it with demo data

The demo portfolio is a fictional team of seven with three objectives, four projects, gates, risks, scenarios and costs. Its dates are set relative to today, so there's always something coming up.

Keep the demo in a separate database so it can't mix with your real data. In a terminal in the app's folder, first choose the demo database for this terminal:

| Terminal | Command |
|---|---|
| Windows Command Prompt (step 3) | `set RND_DB_PATH=data\demo.sqlite` |
| Windows PowerShell, if `npm` works there | `$env:RND_DB_PATH = "data\demo.sqlite"` |
| macOS, Linux or Git Bash | `export RND_DB_PATH=data/demo.sqlite` |

Then, in the same terminal:

```sh
npm run db:migrate
npm run seed
npm start
```

This setting lasts only as long as that terminal window. Open a new terminal and run `npm start` to get back to your real database.

## 4. Your first half hour

On an empty database, the dashboard's **Getting started** list walks you through three steps:

1. **Add your first person.** Go to People & Resources and choose **Add a person**. Give their name, role, skills and capacity. Someone who works four days a week has a capacity of 80%.
2. **Create your first objective.** Go to Objectives and choose **New objective**. Enter an outcome you're pursuing, with its success criteria. It doesn't need a project.
3. **Make your first allocation.** Go to People & Resources, then **Edit allocations**. Enter how much of each person's time goes to each piece of work.

After that, a good order is:

4. Add **projects** for defined work, and link each to the objectives it serves.
5. Add the **milestones** and **decision gates** you already run. Give each a date, and mark the milestones that matter as **Critical**.
6. Set each project's **requirement**, the capacity it needs, so the app can spot work that's short of people.
7. Record **leave** on each person's page (**Add unavailability**).
8. Add **risks**, and the **evidence** you already have.
9. Optional: add **cost lines** and people's **monthly cost**, then set a **budget**.

**A suggested weekly routine of about 15 minutes:**

- Open the **dashboard**. Deal with anything marked **Act**, and glance at **Watch**.
- Move any **forecast** dates that have changed. Drag them on the timeline, or use **Move forecast**.
- Set **health** on active projects, and **confidence** on objectives, with a one-line note.
- Mark finished milestones **Complete**. Record gate decisions when they're taken.
- Anything you haven't touched for 30 days is flagged as **stale**, so the app tells you what you've missed.

## 5. The ideas behind it

| Term | What it means here |
|---|---|
| **Objective** | An outcome you want, with success criteria. The route may be uncertain. It can exist without a project, and it's versioned as your thinking changes. *Example: improve yield in difficult DNA constructs.* |
| **Hypothesis or approach** | A line of attack on an objective: open, supported, refuted or abandoned, each with its evidence. |
| **Project** | Defined work with scope, deliverables and dates. It can serve one or more objectives. *Example: develop an mRNA lead molecule.* |
| **Milestone** | A deliverable or event. **Critical** milestones drive a project's schedule position. |
| **Decision gate** | A formal, evidence-based decision point, with a decision owner and acceptance criteria. Not the same as a milestone. |
| **Gate decision** | **GO**, **CONDITIONAL GO** (with conditions to meet), **PIVOT**, **NO-GO** or **DEFER**. Permanent once recorded. |
| **Baseline, forecast, actual** | Three separate dates. The **baseline** is the committed plan, which moves only by a logged re-baseline with a reason. The **forecast** is your current expectation. The **actual** is when it really happened. |
| **Dependency** | One objective, project or milestone waiting for another to start or finish. |
| **Allocation** | A share of a person's time on a piece of work over a date range, for example 40% from 1 March to 30 June. |
| **Requirement** | The capacity a piece of work needs over a date range. |
| **Utilisation** | Allocated time divided by available time, after leave, averaged over the next 28 days. |
| **Scenario** | A what-if copy of allocations laid over the real plan. Compare it, then promote it or discard it. |
| **Single point of failure** | Critical work that depends on one person, or on a skill that only one person has. |
| **Stale** | Not meaningfully updated within the threshold, 30 days by default. A rename doesn't count as an update. |
| **Cost line** | Planned non-people spend on a piece of work: materials and consumables, external services, equipment or other. |
| **Monthly cost** | What one full-time month of a person costs, fully loaded. Their time on work is costed at this rate. |
| **Budget** | A frozen copy of the cost forecast. It changes only by re-baselining with a reason. |
| **Act and Watch** | The two severities of automatic flag. **Act** needs a decision now, and **Watch** is worth keeping an eye on. |

## 6. Screen by screen

### Finding your way around

The **sidebar** on the left reaches every main screen: Executive Dashboard, Objectives, Projects, Milestones & Gates, People & Resources, Portfolio Timeline, Risks & Decisions, Settings and About.

- **Search** (top of the sidebar, or **/** or **Ctrl+K**, or **Cmd+K** on a Mac) finds any record by name, archived ones included.
- **Keyboard shortcuts**: press **?** to list them all. Press **g** and then a letter to jump to a screen.
- **Editing happens in side panels.** Buttons such as **Edit**, **Add a milestone** or **Record a decision** open a panel on the right. Fill it in and save. You never leave the page you're on.
- **Every list links through.** A number on the dashboard opens the items behind it, a name opens its page, and each page links back.
- **Colour is never the only signal.** Every status also has a symbol or a word: ✕ for act, ▲ for watch, ✓ for fine.
- **Light and dark themes** follow your computer's setting.

| Keys | Goes to |
|---|---|
| `/` or `Ctrl K` | Search |
| `?` | List of shortcuts |
| `g` `d` | Executive Dashboard |
| `g` `o` | Objectives |
| `g` `p` | Projects |
| `g` `m` | Milestones & Gates |
| `g` `e` | People & Resources |
| `g` `t` | Portfolio Timeline |
| `g` `r` | Risks & Decisions |
| `g` `s` | Settings |
| `g` `a` | About |

Shortcuts don't fire while you're typing in a field.

### Executive Dashboard (`/`)

Your opening screen, with one summary for each management question. Everything on it opens the items behind it.

- **Key figures.** Six cards: active objectives, active projects, milestones due soon, gates awaiting decision, overdue milestones and team utilisation. A card turns red (✕) or amber (▲) when it needs you. Click a card for the filtered list behind it.
- **Decisions needed.** Every gate due, and every open CONDITIONAL GO condition, as a diamond on one time axis. Overdue items sit left of the **Today** line, and coming ones to its right, up to the gate look-ahead (30 days by default). A hollow diamond pinned to the edge lies beyond the axis. Conditions without a due date are always listed, after the dated ones. Click a row to open its gate.
- **Team load.** One bar per person for the next 28 days, against a line at 100%. Anyone over capacity comes first, marked in red with ✕. Click a name to open that person.
- **Needs attention.** A tile each for **Schedule**, **Resources and people**, **Risks** and **Freshness**. Each tile shows how many items are flagged, how many are **Act** and how many **Watch**, and the worst three with their main reason. **Every flag, with reasons** opens the full list.
- **Portfolio.** Objectives grouped by confidence and projects by health. Each card shows one telling figure: a project's schedule slip, or the objective criterion furthest from its target. **Full table** opens the Objectives or Projects list.
- **Trends** (top right) opens the history of these figures.

On an empty database, the dashboard shows the **Getting started** checklist instead.

### Needs attention (`/attention`)

Every automatic flag, one row per item, worst first, with **every** reason it was raised. Flags are grouped the same way as on the dashboard:

- **Schedule.** Overdue milestones and gates, knock-ons from late dependencies, blocked work, and work waiting on something that stopped without delivering.
- **Resources and people.** People over capacity or spread across too many priorities, work allocated less than it requires, single points of failure (a person or a skill), skills nobody holds, and work forecast over budget.
- **Risks.** Risks at or above the critical score, and risks past their review date.
- **Freshness.** Items with no meaningful update for longer than the stale threshold.

You can't dismiss or snooze a flag. To clear one, deal with its cause. All thresholds are in [Settings](#9-settings).

### Trends (`/trends`)

How the portfolio has moved over time, from snapshots the app takes on its own: one when you open the app, if the last is older than 7 days by default.

- **Portfolio:** team utilisation, flags to act on and to watch, overdue milestones, gates awaiting decision.
- **Where capacity goes:** allocated time by priority and by strategic importance.
- **Work:** each item's first snapshot against its latest.
- **Every figure, snapshot by snapshot**, in a table you can expand.

No snapshot is taken while the app is closed, so a gap in use shows as a gap in the charts.

### Objectives (`/objectives`)

**The list.** Tabs for **Current**, **Active**, **Finished** and **Archived** objectives. The columns are name, status, priority, progress, next milestone or gate, target date, resources and last update. **New objective** creates one.

**Approaches and evidence** (a tab on the list) shows every objective's current hypotheses side by side, with their status and supporting evidence.

**An objective's page** has two tabs: **Overview** and **Costs**.

At the top are the status, confidence, priority and importance, and these actions:

- **Set confidence**: low, medium or high, with a note. This builds the *Confidence over time* chart.
- **Revise**: creates a new **version** of the objective's description, rationale, target outcome and criteria. Use it when your thinking changes. Old versions are kept, and the app shows what changed between them.
- **Edit details**: for details such as owner, priority, status and dates, or for typo fixes that aren't a change of substance.
- **Archive**: hides the objective from active views and keeps all its history. **Bring back** restores it.

In the main column:

- **Substance (version N)**: description, rationale and target outcome.
- **Progress against success criteria**: each criterion's target and latest measured value. **Record a value** adds a measurement. This is how an objective's progress is measured, never by counting milestones.
- **Hypotheses and approaches**: **Add a hypothesis**, **Change status** (open, supported, refuted or abandoned) and **Add evidence** to each one.
- **Milestones** and **Decision gates** set directly on the objective, with **Add a milestone** and **Add a gate**.
- **Evidence**, tagged with the objective version it was added under.

In the side column: an overview, *Confidence over time*, **Projects serving this** (**Link a project** and **Unlink**), team, risks, decisions, dependencies, **Version history** and the change history.

### Projects (`/projects`)

**The list** has the same tabs and columns as Objectives. **New project** creates one.

**A project's page** shows status, health (on track, at risk or off track), priority, importance and a **Critical** tag. Its actions are **Set health** (a rating plus a note, building *Health over time*), **Commit baseline** or **Re-baseline**, **Edit** and **Archive**. It has seven tabs:

| Tab | What's on it |
|---|---|
| **Overview** | **Where it stands**: health, schedule position (days ahead or behind, worked out from the worst unfinished critical milestone, or from the forecast end against the baseline end), the next milestone or gate, and resources for the next 28 days against the requirement, flagged *Under-resourced* if short. Then **Scope** (description and deliverables), **Dates** (baseline, forecast and actual, with re-baseline history), **Ownership**, **Objectives it serves** (**Link an objective**), **Hypotheses it tests**, *Health over time* and the change history. |
| **Timeline** | This project's own Gantt row, expanded to show its milestones and gates. |
| **Milestones & Gates** | Both tables, with **Add a milestone** and **Add a gate**. **Dependencies**, with **Add a dependency**. |
| **Team & Resources** | Who's allocated, for how long and how much, with a link to edit allocations. The **Requirement** card has **Set requirement**. |
| **Costs** | See [Costs tab](#costs-tab-on-any-project-or-objective). |
| **Risks** | Risks on this project. |
| **Evidence & Decisions** | Evidence, with **Add evidence**, and decision log entries about this project. |

**Baselines.** A new project or milestone has a forecast but no baseline. When the plan is agreed, use **Commit baseline** (**Commit** on a milestone or gate). From then on, the baseline changes only through **Re-baseline**, which asks for the new date and a reason, and is logged permanently.

### Costs tab (on any project or objective)

- **Four figures**: forecast cost and its span, the budget and when it was set, how the forecast stands against the budget (*Within budget* ✓ or *Over budget* ✕, with the overrun and tolerance), and when spending ends.
- **Plan by month** or by quarter: a chart of cumulative forecast spend against the budget line, with a *Now* marker. Below it is a table of activities, people's cost and each cost category per period. People's cost can be broken down by person.
- **Budget against forecast, by category**, once a budget exists.
- **Cost lines**: **Add a cost line** sets the name, category, an amount and how it's spread. The options are the same amount every month, a total spread evenly (one-off costs too), ramping up, ramping down, rising to a peak then falling, or month by month. A line either **follows the work's dates**, so it moves when the work slips, or is pinned to set months. Lines can be edited and archived.
- **Set the budget** freezes the current forecast as the budget. **Re-baseline the budget** replaces it with a reason, and the old budget stays in **Budget history**.

People's cost needs each person's **Monthly cost**, set on their page.

### Milestones & Gates (`/milestones-gates`)

Every milestone and gate across the portfolio, with tabs for **Open**, **Due in 30 days**, **Overdue**, **Awaiting decision** and **All**.

**A milestone's page** shows its baseline, forecast and actual dates, whether it's late or overdue, whether it's critical, and when it was last updated. Its actions are:

- **Move forecast**: change the expected date.
- **Complete**: record the actual completion date.
- **Change status**: not started, in progress, completed or blocked, with a reason.
- **Commit** (the baseline) or **Re-baseline**.
- **Edit** and **Archive**.

It also lists the gates the milestone is linked to.

**A gate's page** carries the full decision record:

- **The question**: the scientific question, the original hypothesis, the evidence required, key uncertainties and risks, and the owner's recommendation. Fill these in with **Edit**.
- **Acceptance criteria**: **Add a criterion**, then **Lock criteria** to pre-register them. They also lock automatically when the first evidence is added. After the lock the button reads **Change criteria (post-hoc)**, and each change is labelled **Post-hoc**, with the reason you gave.
- **Decisions**: **Record decision** with its outcome (GO, CONDITIONAL GO, PIVOT, NO-GO or DEFER), rationale, conditions, resources authorised for the next stage, next review date, who decided and when. A DEFER can be followed by later decisions at the same gate. **Correct** adds a correcting record with a reason. The original stays visible, struck through.
- **Conditions** from a CONDITIONAL GO stay open, and appear on the dashboard, until you **Resolve** each one as met or waived.
- **Evidence**, **Linked milestones** (**Link milestones**) and **Hypotheses tested**.
- **Move forecast**, **Commit**, **Re-baseline**, **Edit** and **Archive**, as for milestones.

### People & Resources (`/people`)

Three tabs, plus links to **Edit allocations** and **What-if scenarios**, and **Add a person**.

- **By person**: everyone, most stretched first. For each person there's a bar of their bookings by work item, their capacity, what's available after leave, what's allocated and their utilisation over the next 28 days. **Over capacity** is marked, with the reasons beneath it. A **Single points of failure** section lists critical work held by one person and skills only one person has.
- **By work**: each piece of work, with who's on it and at what share, then allocated, required and any shortfall (*Short by …*).
- **Planned vs actual**: what was planned against what was really spent, month by month, for each person and piece of work, over the last six months. Actuals are recorded **by exception**. A month reads "as planned" unless you **Correct** it, or use **Add time** for someone unplanned, and every figure says which it is.

**A person's page** shows their load for the next 28 days and **Working on**, which lists current allocations. Earlier and later bookings, and bookings on stopped work, are folded away. It also shows **Owns** (objectives, projects, milestones and gates), **Skills**, **Monthly cost** (**Set monthly cost**, dated, for costing their time), **Unavailability** (**Add unavailability** for leave or other absence, which reduces their capacity), notes, **Edit** and **Archive**.

### Allocations (`/people/allocations`)

Where you set who works on what.

- **Today**: a grid of people against work. Type a value in a cell, and it saves when you leave the box and applies **from today**. Earlier values stay on record as the plan stood.
- **Over time**: the plan for the next six months, month by month. Use **Change** on a row to set one amount for a period, or **Add work** to book someone on something new. Requirements can be set for a period here too.

Values show as FTE % or hours per week, depending on [Settings](#9-settings). Allocations can't start in the past, so history stays honest.

### What-if scenarios (`/people/scenarios`)

**New scenario** creates a named what-if. On its page:

- **Add a move**: move a share of someone's time from one piece of work to another over a period. **Set an amount** sets an exact amount instead. **Remove** undoes a single change.
- **What changes**: every change, set against today's plan.
- **Impact on flags**: which flags would appear, change or clear over the planning horizon.
- **People: utilisation** and **Work: allocated against required**: today's figure, then the scenario's, period by period.
- **Where capacity goes**: capacity by priority and strategic importance.
- **Promote to plan** applies the scenario to the real plan from today, with a rationale that goes into the decision log. **Discard** drops it. Both are final, and both stay on record.

Scenarios change allocations only. They can't show what happens to delivery dates, because nothing links time spent to when work lands.

### Portfolio Timeline (`/timeline`)

Five views of the same plan, sharing the same filters: **Owner**, **Priority**, **Type** (objectives, projects or both) and **Status**.

**Gantt.** Objectives appear as hollow bars and projects as solid bars, with milestones (●) and gates (◆) on them. Zoom by **Month**, **Quarter** or **Year**, and **Expand** a row to see its milestones. Other marks:

- A thin grey line is the baseline, where it differs from the forecast.
- A heavy outline means overdue, and a hollow marker means finished.
- Lines with arrows are dependencies. A dashed line is a **knock-on**, where the wait could push a date. **Hide dependency lines** if they clutter the view.
- A hatched band is **decision congestion**: three or more gates or critical milestones within seven days.

**Drag to reschedule.** Drag an open milestone, an undecided gate or a project bar to move its forecast. Dragging a project's body moves both its dates, and dragging its right edge moves only the end. The move saves at once and is logged. **Undo** reverses the latest move. Baselines never move, and finished items can't be dragged. From the keyboard, each marker links to a page with **Move forecast**.

Below the chart are **Knock-on effects** (what could slip, and why), **Decision congestion**, and **Upcoming milestones and gates** in date order.

**People**, **Costs** and **Combined** lay each person's bookings, the spend, or both, under the activities, by **Months** or **Quarters**, with a cumulative spend chart.

**Dependency matrix.** Every item on show is both a row and a column, and a mark means **the row waits on the column**. Read across a row for what it needs, and down a column for what it holds up. Beside each name, a strip shows its dates, with today in red.

- **Marks**: ● waiting and on course; ▲ a knock-on that could push a date; ✕ the blocker stopped without delivering; ✓ already met. A number means several links rolled into one cell. A collapsed work item stands for its milestones, and **Expand all** shows them.
- **Arrange**: **As planned** follows the Gantt's order. **By date** sorts by start, so a mark above the diagonal waits on something that starts later. **By flow** puts every row below what it waits on, so work at the same depth can run side by side. Work that waits on each other forms a hatched **Loop** block.
- A summary line counts links, knock-ons and loops, and gives the longest chain and the most waited-on item.
- **Click a name** to trace everything upstream and downstream of it, and to preview **If it slipped** by 1, 2, 4 or 8 weeks: what would move, and by how much. The preview saves nothing.
- **Click a cell** to see its dependencies, remove one or add one. A dependency that would create a loop is refused.
- **Only linked work** hides everything without dependencies.
- Keyboard: Tab into the matrix, use the arrow keys to move, **Enter** to open, **Escape** to clear, and **Right** or **Left** to expand or collapse a name.

The view, arrangement and filters are kept in the address, so you can bookmark a view.

### Risks & Decisions (`/risks-decisions`)

Five tabs:

- **Risks**: a 5 × 5 probability × impact matrix. Click a cell to filter the register. Below it is the register itself, with score, status, owner, mitigation and review date. **Add a risk**, **Edit**, **Close** and **Archive**. Closed and archived risks are folded away beneath the register.
- **Decisions**: the decision log, for any significant management decision, gate or not. **Record a decision** and **Correct** are here. Promoted scenarios appear here too.
- **Gate history**: every gate decision across the portfolio, newest first.
- **Evidence**: a searchable repository of every piece of evidence, including links, file locations and summaries. **Add evidence**, **Edit** to correct the record, **Link** to attach it to another objective, hypothesis, gate or milestone as well, and **Archive**.
- **Activity**: the full change history across the portfolio. An **AI** badge marks what an AI did through the [MCP extension](MCP/README.md), and you can show only people's changes or only AI's.

### Settings (`/settings`)

- **Preferences and thresholds**: every threshold the flags use. Choose **Edit** to change them. See [Settings](#9-settings).
- **Legend**: what every mark and colour means.
- **Backups**: when the last one was taken, whether automatic backups are on, **Back up now**, and the newest backups with what each is for.
- **Your data**: where the file is and what it holds. It warns you if the rules that protect your history are missing from the file or have been altered.
- **Export**: **Download a full export (JSON)**.
- **Import an export**: load an export into an empty database.
- **Restore from a backup file**: for a backup kept elsewhere. The file is checked before anything changes, and you're asked to confirm.

### About (`/about`)

This manual, read in the app without opening the repository, followed by the MIT licence. It also shows who developed the app and which version you're running.

## 7. How do I...?

**...run a gate review?** Open the gate. Make sure *The question* and the acceptance criteria are filled in, and lock the criteria early. Add evidence as it arrives. At the meeting, **Record decision** with the outcome and rationale. For a CONDITIONAL GO, add the conditions with due dates, and **Resolve** each one later.

**...show that a date has slipped?** Move the **forecast**, by dragging it on the timeline or with **Move forecast**. Leave the baseline alone: the gap between them *is* the slip. Re-baseline only when the plan has formally changed.

**...record someone's leave?** On their page, use **Add unavailability**. Their available capacity drops for that period, and utilisation adjusts.

**...see whether moving someone will break something?** Create a what-if scenario, **Add a move**, and read *Impact on flags*. Promote it if you're happy with the result.

**...change an objective as the science moves on?** Use **Revise** to create a new version. Use **Edit** only for details and typos.

**...fix a mistake in a gate decision or the log?** Use **Correct**. The original stays visible with your reason.

**...stop work?** Change its status (an objective to abandoned, a project to cancelled), or **Archive** it. Its gates and history stay. Anything that was waiting on it is flagged.

**...prepare figures for a board or funder?** Use each project's **Costs** tab for forecast against budget, the **Combined** timeline for activities and spend together, and **Trends** for how things have moved.

**...use hours instead of percentages?** In Settings, set **Show capacity as** to hours per week.

## 8. Rules the app keeps

These explain behaviour that might otherwise surprise you.

- **History is permanent.** Gate decisions, objective versions, the decision log and change events can't be edited or deleted, even directly in the database. To correct one, add a record that points at it.
- **Archive, don't delete.** Core records are archived and can be brought back. A gate never vanishes when work is restructured.
- **The app warns; only people change dates.** If something late affects what waits on it, the app says what could slip and why, but it never moves a date itself.
- **Locked criteria stay honest.** Changes after the lock are allowed, but each one is marked post-hoc.
- **Progress is never "% of milestones done".** Projects show schedule position and health. Objectives show progress against success criteria, confidence and their hypotheses.
- **A form can't undo a newer change.** If a record changed after you opened its form, in another tab or through your AI, saving is refused. Open the form again to see the new values.
- **History says when an AI made a change,** if you connect one. The database keeps that with the entry, for good.
- **"Delayed" is calculated from dates**, never typed in.
- **Stopped work holds nothing up.** Finished, cancelled or archived work raises no flags and drops out of everyone's load. Anything still waiting on it, if it stopped before doing its part, is flagged as **Act**.
- **Someone with no capacity is over capacity.** If leave covers someone's whole utilisation window, any work they hold flags them.
- **The past stays as planned.** Allocation changes apply from today, so earlier months still show the plan as it stood.
- **Costs move with the plan; budgets don't.** A slip re-spreads the forecast, and the budget stays as set, so the slip shows as an overrun. Amounts are whole units of your currency, and months always add up to the total.
- **Flags can't be snoozed.** Fix the cause, or change the threshold in Settings.

## 9. Settings

Every automatic flag reads its threshold from **Settings → Preferences and thresholds**.

| Setting | Default | What it does |
|---|---|---|
| Show capacity as | FTE % | Display only: FTE percentage or hours per week |
| Standard hours per week | 40 | Converts FTE to hours for display |
| Milestone look-ahead | 30 days | How far ahead milestones count as coming up |
| Gate look-ahead | 30 days | How far ahead gates and dated conditions reach *Decisions needed* |
| Stale after | 30 days | When an item with no meaningful update is flagged |
| Utilisation window | 28 days | The period utilisation is averaged over |
| Over-allocation tolerance | 0% | How far above 100% someone can go before being flagged |
| Maximum simultaneous priorities | 3 | Above this many work items at once, a person is flagged |
| Critical risk score | 15 | Probability × impact at or above this is critical |
| Hotspot minimum | 3 events | Gates or critical milestones needed to mark a hotspot |
| Hotspot window | 7 days | The period those events must fall within |
| Planning horizon | 6 months | How far ahead allocations and scenarios look, and how far back Planned vs actual reports |
| Days between trend snapshots | 7 days | How old the last snapshot must be before opening the app takes another |
| Currency | GBP | The currency amounts are shown in. Display only: nothing is converted |
| Budget tolerance | 5% | How far over budget a forecast can go before it's flagged |
| Backup folder | Empty | Where backups go. Empty means a `backups` folder beside the database |
| Days between automatic backups | 1 | How old the last automatic backup must be before the running app takes another. 0 turns them off |
| Automatic backups to keep | 14 | Older automatic backups are deleted. Manual backups and safety copies never are |

## 10. Looking after your data

Everything lives in **one file**: `data/rnd.sqlite` in the app's folder.

| Task | In the app (Settings) | From a terminal |
|---|---|---|
| Back up | **Back up now** | `npm run backup` |
| Restore a backup | **Restore from a backup file** | `npm run restore -- <file>` |
| Export to JSON | **Download a full export (JSON)** | `npm run export -- <file>` |
| Import an export | **Import an export** | `npm run import -- <file>` |

- **Backups happen by themselves.** While the app is running it takes an automatic backup every day, and keeps the newest 14. Settings shows when the last backup was taken. If one fails, for example because the backup drive isn't connected, every page says so until a backup works again.
- **Back up somewhere else as well.** By default, backups sit on the same disk as the database, and Settings warns about it. Set **Backup folder** to a synced or external location, such as OneDrive, Dropbox or a USB drive.
- **A backup or an export?** A backup is an exact copy of the database, and it's the one to rely on. An export is readable JSON holding the same data, useful for inspection or for moving to another machine.
- **Safety copies are automatic.** Restoring, resetting, re-seeding and upgrading all back up a database that holds data first. The copies go to your **Backup folder**, or to `backups` beside the database if that folder can't be used. Files are named by date and reason, for example `rnd-20261103-072450-pre-reset.sqlite`.
- **A restore is checked first.** The file is refused if it isn't a sound QueenPin database, or if the rules that protect its history are missing or altered.
- **Import needs an empty database.** On one that already holds data it's refused. Restore a backup instead, or reset first with `npm run db:reset -- --yes`, which also backs up first.
- **Stop the app before you restore or import from a terminal.** The Settings versions are safe while it's running.
- **Moving to a new computer:** install the app there (section 1), then copy `data/rnd.sqlite` across, or use **Restore from a backup file**.

## 11. Privacy

- **Nothing leaves your computer.** The running app makes no network requests: no telemetry, no analytics, no remote fonts or scripts. Only installation (`npm install`) uses the internet.
- **Connecting an AI changes that.** If you install the [MCP extension](MCP/README.md), what your AI looks up goes to that AI, which may be a cloud service. QueenPin can't tell which AI it is or how secure it is, so that choice is yours. Turning finance off there applies to new sessions, and doesn't remove figures an AI has already seen.
- **Only your computer can reach it.** The app listens on `127.0.0.1`, an address other computers can't connect to, and won't start on any other. It also refuses requests addressed to another name or passed on from another computer, for example by a tunnel. There's no sign-in, so anyone using this computer can open it.
- **There's no login.** Anyone using your computer account can open it while it's running.
- **The database isn't encrypted.** Protect the file and its backups as you would any confidential document, for example on an encrypted disk.
- **Found a security problem?** Please report it privately, as [SECURITY.md](SECURITY.md) describes, not in a public issue.

## 12. Known limits

- **One user.** There's no multi-user editing and no accounts. An AI connected through the extension works on your behalf, and the history marks its changes, but it isn't a separate user.
- **Undo on the timeline** covers only the latest move, and is lost on reload.
- **Dragging needs a mouse or trackpad.** From the keyboard, use **Move forecast**. Touch screens haven't been tested, and nor has real screen-reader use.
- **The dependency matrix** gets hard to read beyond about 60 rows. Filter it, collapse rows or use **Only linked work**.
- **The slip preview** moves one item at a time, and dates only. It doesn't account for people.
- **Scenarios change allocations only**, not hires, requirements or priorities, and they can't predict delivery dates.
- **Actuals are only as good as their upkeep.** With no corrections, actual equals planned.
- **Finance is a forecast.** Actual spend isn't recorded. Scenarios can't add cost lines, though their changes to bookings are costed. Trend snapshots don't include money.
- **Trend snapshots need the app to be opened.** Gaps aren't filled in afterwards.
- **Automatic backups need the app to be running.** Nothing is backed up while it's stopped.
- **Objective pages can remove a dependency but not add one.** Add them on project and milestone pages, or in the dependency matrix.

## 13. Troubleshooting

**`node` is "not recognised" or "command not found".** Close and reopen the terminal, or restart the computer after installing Node.js. Check with `node --version`.

**`npm` fails with "running scripts is disabled on this system".** You're in PowerShell, which blocks `npm` on many Windows computers. Type `cmd` and press Enter to switch to Command Prompt, then run the command again. Or type `npm.cmd` instead of `npm`. You don't need to change any Windows security setting.

**`install.bat` or `start.bat` won't run, or its window closes at once.** Windows or your employer's policy may block batch files downloaded from the internet. Follow steps 3 to 5 of section 1 instead, which do the same job. If the window shows a message, it stays open until you press a key.

**The app won't start, and mentions `better_sqlite3.node`.** The database component comes ready-built for Windows, macOS and Linux on Intel/AMD (x64) or Arm64 processors, so `npm install` never compiles anything there. On any other system it has to be compiled. Install the build tools, then run `npm rebuild better-sqlite3 --ignore-scripts=false`:

- **Windows:** run the Node.js installer again and tick *Automatically install the necessary tools*. Or install *Visual Studio Build Tools* with *Desktop development with C++*.
- **macOS:** `xcode-select --install`
- **Linux:** install `build-essential` and `python3`, or your distribution's equivalent.

**`npm start` says there's no build.** Run `npm run build` first.

**"This app only answers on localhost."** Open <http://127.0.0.1:3000> or `http://localhost:3000`, not your computer's name or IP address. Port forwarding and tunnels are refused too.

**"R&D QueenPin wasn't started" or "only runs on this computer".** Start it with `npm start` or `start.bat`. It can't be started with `next start`, or on a network address.

**The port is already in use.** Another copy is probably running in another window. Stop it, or use `npm start -- -p 3001`.

**The app shows no data, or the wrong data.** Check which database the terminal is using. `RND_DB_PATH` lasts only as long as that terminal window. Without it, the app uses `data/rnd.sqlite`.

**"The database already holds data" when seeding.** The demo won't overwrite anything. Use a separate demo database (section 3), or, with the app stopped, run `npm run seed -- --force`, which backs up first.

**"This has changed since you opened it."** The record was changed in another tab or by your AI while the form was open. Nothing was saved. Close the panel, open it again and make your change to the new values.

**"The database file couldn't be replaced, because another program has it open."** Close anything else that's using the database, such as a database viewer or a terminal running one of the commands above, then restore again. Nothing was changed.

**A restore is refused because the file's structure is different.** The file has lost some of the rules that protect your history, or has extra ones. Use another backup. If all of them are refused, please report it.

**"Import needs an empty database."** Run `npm run db:reset -- --yes` first, or use restore with a backup.

---

# Part 2: For developers

This part is for people who want to understand, change or fork the code. The rules in [Part 1](#8-rules-the-app-keeps) are product behaviour. What follows is how they're enforced.

## Make it your own

The code is MIT-licensed, and forks are welcome. Common changes:

| To change | Look at |
|---|---|
| Wording, labels and vocabularies | `src/ui/labels.ts` (British English throughout) |
| Colours, light and dark themes | Tokens in `src/app/globals.css`. Components use no colour literals |
| Fonts | `src/fonts/` and `src/app/layout.tsx`. Self-hosted, never from a CDN |
| Flag rules and thresholds | `src/domain/` (pure functions) and the settings schema |
| The demo portfolio | `src/server/seed/seed.ts`, built through the real services |
| Currency | A setting. Amounts are whole units and display-only |

Read [`CLAUDE.md`](CLAUDE.md) before changing anything. It's the working guidance for this codebase: the non-negotiables, the architecture, and step-by-step recipes for adding a write or changing the schema. [`instructions.md`](instructions.md) is the full product brief, including the parking lot of ideas deliberately not built. Both are written so that an AI coding assistant can follow them as well as a person.

## Stack

| Area | Choice |
|---|---|
| App | Next.js 16 (App Router), React 19, TypeScript 6 in strict mode |
| Database | SQLite through better-sqlite3, Drizzle ORM, and its own migration runner |
| Validation | zod |
| Styling | CSS Modules with design tokens. Charts are custom SVG, with no chart library |
| Fonts | Self-hosted Cormorant Garamond and Jost |
| Tests | Vitest, Playwright with axe, and a Python oracle for the finance arithmetic |

There are eight runtime dependencies: `next`, `react`, `react-dom`, `better-sqlite3`, `drizzle-orm`, `zod`, `marked`, which turns this README into the in-app About page, and `tsx`, which runs the scripts that `npm start` and the other commands use. Versions are pinned and the lockfile is committed. `.npmrc` sets `ignore-scripts=true`, so no dependency runs code while installing. That also stops npm from trying to compile better-sqlite3, which ships ready-built binaries. If you add a dependency that really needs its install script, run it with `npm rebuild <package> --ignore-scripts=false`.

## Commands

| Command | What it does |
|---|---|
| `npm install` | Install dependencies |
| `npm run build` | Build the production app |
| `npm start` | Apply pending migrations, then serve at <http://127.0.0.1:3000> |
| `npm run dev` | Development server. `next dev` contacts the npm registry, so use `npm start` for normal use |
| `npm run typecheck` | Check types |
| `npm run lint` | Run ESLint |
| `npm test` | Unit and integration tests |
| `npm run test:watch` | The same, in watch mode |
| `npm run test:e2e` | Build, then run browser tests in the installed Microsoft Edge on throwaway databases |
| `python tests/oracle/finance_oracle.py` | Regenerate the finance oracle fixture (`--cases`, `--seed`, `--out`) |
| `npm run db:generate` | Generate a migration from `schema.ts` |
| `npm run db:migrate` | Apply migrations, backing up first if the database holds data |
| `npm run db:reset -- --yes` | Replace the database with an empty one, backing up first |
| `npm run seed` | Load the demo into an empty database (`-- --force` to replace, `-- --anchor YYYY-MM-DD` to fix the dates) |
| `npm run backup` | Back up to the Settings location |
| `npm run restore -- <file>` | Restore a backup. Stop the app first |
| `npm run export -- <file>` | Write a full JSON export |
| `npm run import -- <file>` | Import an export into an empty database. Stop the app first |
| `npm run release:zip -- v1.2.3` | Build the release ZIP and `SHA256SUMS.txt` from a tag, in `release/` (see [Releasing](#releasing)) |

Set `RND_DB_PATH` to work on a database other than `data/rnd.sqlite`.

## Architecture

**Data flow.** Server Components read, and Server Actions write. Route handlers serve only downloads and the search index. There's no client cache or state library.

| Path | Responsibility |
|---|---|
| `src/domain/` | Pure functions and vocabularies: flags, utilisation, progress, knock-ons, dependency matrix, finance. No database, React or Node, which ESLint enforces. Takes `today` and thresholds as arguments |
| `src/server/db/` | Connection, schema, migration runner, and the invariants the triggers must uphold |
| `src/server/services/` | Writes: one transaction per user action, with a `change_event` in the same transaction |
| `src/server/queries/` | Read models for screens |
| `src/server/data-transfer/` | Export, import, backup and restore |
| `src/server/seed/` | The demo portfolio, built through the real services |
| `src/app/`, `src/ui/` | Routes and components, with no SQL or business rules. `src/app/_panels/` holds the side panels, and `src/app/*/actions.ts` the Server Actions |
| `migrations/` | drizzle-kit output, plus custom SQL for triggers |
| `scripts/` | Command-line wrappers. `run-next.mjs` turns off Next.js telemetry and keeps the server on this computer |
| `tests/` | Integration tests, browser tests in `tests/e2e/` and the finance oracle in `tests/oracle/`. Unit tests sit beside the code in `src/domain/` |
| `data/` | The real database and backups (gitignored) |
| `MCP/` | The optional MCP extension: its own package, tests and [guide](MCP/README.md). It bundles the app's code, and nothing in the app depends on it |
| `install.bat`, `start.bat` | Double-click installer and launcher for Windows. `.gitattributes` keeps them CRLF, which `cmd` needs |

**Key design points:**

- **One parent type.** Objectives and projects share a `work_item` supertype, so a milestone, gate, risk or allocation has one parent column whichever kind it belongs to. Mixed-type links use exclusive-arc columns with a CHECK.
- **The database enforces the rules.** Foreign keys, CHECK constraints and triggers guard relationships, append-only history, baselines and locked criteria. They hold against direct SQL too, including `INSERT OR REPLACE`.
- **Capacity is absolute:** integer mFTE (1000 = 1.0 FTE), converted only for display.
- **Calendar dates aren't timestamps.** Date-only values are stored as `YYYY-MM-DD`.
- **Derived figures are pure and tested.** Utilisation, flags, progress, conflicts, single points of failure, the dependency matrix and finance all live in `src/domain/`. The dashboard's summaries use the same functions as the lists, so they can't disagree.
- **Two programs can share the database.** Forms carry a fingerprint of the record they were opened on, a lock file marks a restore in progress, and `origin` records whether a person or an AI made each change (ADR 0015).
- **Scenarios are overlays.** Impact comes from running the same pure functions on the overlaid plan, so there's never a second capacity calculation.
- **Money is whole units.** Largest-remainder share-out and running-total rounding, checked against an independent Python model using exact fractions.

**Decision records** in [`docs/decisions/`](docs/decisions/):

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
- [0012: No dependency install scripts](docs/decisions/0012-no-dependency-install-scripts.md)
- [0013: Automatic backups](docs/decisions/0013-automatic-backups.md)
- [0014: An optional MCP extension, outside the app](docs/decisions/0014-optional-mcp-extension.md)
- [0015: Two programs on one database](docs/decisions/0015-two-programs-one-database.md)

## Testing

```sh
npm run typecheck
npm run lint
npm test
npm run test:e2e
```

- **`npm test`** covers the domain logic, the services, the database triggers (with negative tests that use direct SQL) and the export and import round trip.
- **Finance** is also checked against `tests/oracle/finance_oracle.py`, which uses only the Python standard library. It writes random cases to a committed fixture, which `npm test` compares unit for unit. Set `FINANCE_ORACLE_FIXTURE` to test another file.
- **`npm run test:e2e`** runs real journeys against production builds in the installed Edge, each on a throwaway database. It also fails on console errors, serious axe accessibility findings and any request leaving the machine. It needs ports from 3100 upwards free.
- **The extension** has its own checks. After `npm ci` in both folders, run `npm run check` in `MCP/`. With the app built, `npm run test:app` there tests the two side by side.
- Tests never touch `data/rnd.sqlite`.
- **CI** (`.github/workflows/ci.yml`) runs typecheck, lint, `npm test` and a production build on every push to `main` and every pull request, and the extension's checks in a job of their own. The browser tests need Edge, so they run locally.
- ESLint skips `.claude/`, where Claude Code keeps temporary git worktrees.

**Definition of done for a change:** types, lint and tests pass. The seed still loads. The export and import round trip still passes. The affected screen works with both the seed data and an empty database.

## Dependency audit

`npm audit` reported 0 vulnerabilities on 2026-12-31, in the main folder and in `MCP/`, including development tools. `npm audit --omit=dev` covers only what the running app uses.

One result in the main folder comes from an override in `package.json`:

| Override | Why | Remove it when |
|---|---|---|
| `@esbuild-kit/core-utils` uses esbuild `^0.28.1` | `drizzle-kit` brings in `@esbuild-kit/esm-loader` and `@esbuild-kit/core-utils`, both deprecated, and the second asks for esbuild 0.18. esbuild 0.24.2 or earlier lets a website read responses from esbuild's development server. `drizzle-kit` never starts that server, so it wasn't exploitable here, but a fresh install now audits clean. The newer esbuild is the one `tsx` and Vitest already use | `drizzle-kit` no longer depends on `@esbuild-kit` |

**Don't run `npm audit fix --force`.** It can propose downgrading `drizzle-kit`, which would break migrations. If a new override doesn't take effect, npm is keeping the old version in `package-lock.json`: delete that package's nested entries there, then run `npm install`.

Everything else was at its latest version on 2026-12-17, apart from three held back on purpose:

| Package | Held at | Why |
|---|---|---|
| `eslint` | 9.39.5, the last 9.x | `eslint-config-next` bundles `eslint-plugin-react`, `-import` and `-jsx-a11y`, which don't support ESLint 10 yet |
| `typescript` | 6.0.x | `typescript-eslint` and `eslint-config-next` support TypeScript below 6.1 only |
| `@types/node` | 24.x | It matches the Node.js version the app runs on |

## Releasing

Users install from GitHub Releases, so `main` can move ahead between releases. Version numbers follow [semantic versioning](https://semver.org/): a patch (0.1.1) for fixes, a minor version (0.2.0) for features or anything with a database migration, and 1.0 once updates promise not to break existing data or the export format. Security fixes, data loss and a broken install get a patch release straight away; other fixes can wait for the next one.

1. Run every check, including `npm run test:e2e`, and `npm run check` and `npm run test:app` in `MCP/`. Run `npm audit` in both folders.
2. Set the new version in `package.json` with `npm version <x.y.z> --no-git-tag-version`, which updates the lockfile too. Do the same in `MCP/`, and set it in `MCP/packaging/manifest.json` and `MCP/src/server.mts`: a test fails if they differ. Commit it.
3. Tag the commit and push the tag: `git tag -a v<x.y.z> -m "v<x.y.z>"`, then `git push origin v<x.y.z>`.
4. Build the ZIP: `npm run release:zip -- v<x.y.z>`. It refuses a tag whose `package.json` carries a different version. The ZIP comes from `git archive` with line endings pinned, so anyone can rebuild it from the tag and get the same checksum.
5. With that tag checked out, build the extension: `npm ci`, then `npm run package` in `MCP/`. The same source always gives the same checksum. Add its two lines to the list: `cat MCP/release/SHA256SUMS.txt >> release/v<x.y.z>/SHA256SUMS.txt`.
6. Publish: `gh release create v<x.y.z> release/v<x.y.z>/* MCP/release/rnd-queenpin-mcp-<x.y.z>.mcpb MCP/release/rnd-queenpin-mcp-<x.y.z>.zip --title v<x.y.z> --notes-file <notes>`. Say in the notes if the release upgrades the database.

## Status and roadmap

| Phase | Scope | Status |
|---|---|---|
| 0: Foundations | Schema, migrations, history enforcement, seed, backup, export and import | Done |
| 1: Core portfolio | Dashboard, timeline, detail pages and editing | Done |
| 2: Management intelligence | Attention panel, resource views, risks, decision log, dependencies, drag-to-reschedule, version diffs | Done |
| 3: Advanced planning | Time-varying allocations, what-if scenarios, planned against actual, trends, evidence repository | Done |
| Beyond the brief | Dependency matrix with loop detection, chain tracing and a slip preview | Done |
| Beyond the brief | Finance: cost lines, people's cost, budgets, and People, Costs and Combined timeline views | Done |
| Beyond the brief | An optional MCP extension, so that a user's own AI can work with the portfolio | Done |

Deliberately out of scope: AI features inside the app, authentication and multi-user editing, cloud sync or hosting, task-level management, and integrations with tools such as ELNs and LIMS. The local [MCP extension](MCP/README.md) is the one exception, and stays separate. Further ideas are in the parking lot, `instructions.md` section 11.

---

## Questions people ask

**Is this a Jira, Asana or Monday replacement?** No. Those track tasks. This tracks objectives, projects, decision gates, capacity and cost at portfolio level, for the person deciding where the team's effort goes.

**Does it support stage-gate or phase-gate processes?** Yes. Gates have decision owners, pre-registered acceptance criteria, evidence, and the outcomes GO, CONDITIONAL GO, PIVOT, NO-GO and DEFER, with conditions tracked until they're met.

**Can it work for an academic lab or research group?** Yes. Objectives with hypotheses and evidence suit exploratory research, and people, leave and capacity cover a lab's staff. Costs and budgets can be used for grant budgets, though it doesn't produce funder reports.

**Does it need the internet or a server?** No. It runs on one computer and makes no network calls once installed. The optional MCP extension makes none either, but the AI you connect to it may.

**Can my whole team use it?** Not at once. It's designed for one person, the lead, to maintain. The team appears as data.

**Where is my data, and how do I get it out?** In one SQLite file. Export everything as JSON at any time from Settings.

**Does it use AI?** Not unless you choose to. The app has none, and every figure comes from deterministic, tested rules. If you'd like your own AI to work with your portfolio, install the [MCP extension](MCP/README.md). It gives the AI those same figures.

**What is MCP?** The Model Context Protocol, an open standard for connecting AI apps to other software. It saves you from copying figures into a chat or uploading a file: the AI looks up what it needs and, if you allow it, records the result. See [With or without AI](#with-or-without-ai).

**What does it cost?** Nothing. It's MIT-licensed open source.

## Licence

[MIT](LICENSE). You're free to use, change and share this code, including as a starting point for your own R&D management tool.

The fonts in `src/fonts/` aren't covered by the MIT licence. They keep their own, the SIL Open Font License 1.1, which has to stay with them if you share them: [Cormorant Garamond](src/fonts/OFL-cormorant-garamond.txt) and [Jost](src/fonts/OFL-jost.txt).

<!--
Keywords for search: R&D portfolio management, research portfolio dashboard, stage-gate software, decision gate tracking,
resource capacity planning, R&D resource management, lab management, research group management, biotech startup,
deep tech startup, innovation portfolio, project portfolio management (PPM), MCP server, Model Context Protocol, open source, self-hosted, local-first, offline, SQLite, Next.js.
-->
