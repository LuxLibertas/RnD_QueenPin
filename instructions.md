# R&D Portfolio Intelligence Dashboard — Build Instructions

> Read this together with `CLAUDE.md`. This document says **what** to build and **why**.
> The **how** (architecture, libraries, file layout, component design) is yours to decide,
> within the non-negotiables in section 3. Start every phase in plan mode and propose
> before building.

---

## 1. Context and purpose

I lead a small, highly autonomous R&D team (about six scientists). We already run
milestones and decision gates; what I lack is a single place where I can **see** the
portfolio: what we are pursuing, how it is going, which decisions are coming, and
where people's time is going.

The team works in two modes at once, and the tool must respect both without forcing one
into the other:

**Objective-centred work.** We pursue an outcome whose route is uncertain. Several
hypotheses, experiments or projects may contribute. The objective may evolve as evidence
arrives. *Example: improve yield in difficult DNA constructs.*

**Project-centred work.** We deliver a defined product or technology against milestones,
deliverables and dependencies. *Example: develop an mRNA molecule.*

**Core principle: one portfolio, multiple perspectives, shared resources.**

**This is not a task tracker.** It is a visual management system that relates
scientific ambition, development execution, evidence-based decisions and people's time.
Its job is to help me make better decisions while leaving scientists their autonomy.
If a feature starts to feel like Jira, it is probably the wrong feature.

---

## 2. Users and operating assumptions

- **Single primary user** (me, the R&D lead) on my own machine. No authentication,
  no multi-user editing, in the first release.
- The team (~6 people) appears as **data**, not as users. Design so that adding
  multi-user access later is possible, but do not build for it now.
- Data volume is small (tens of objectives/projects, hundreds of milestones, a handful
  of people). Optimise for clarity and correctness, not scale.
- Because one person maintains all data, **data entry cost is the main risk to the
  tool's survival**. Every screen should make updating fast; stale data should be
  visible as stale (see 6.9).
- British English throughout the UI.

---

## 3. Non-negotiables

1. **Next.js**, running on **localhost**. No cloud dependency, no mandatory external
   APIs, no runtime network calls (self-host fonts and assets; no telemetry).
2. **Local persistent database** with enforced relationships. An embedded, single-file
   database is strongly preferred because it makes backup trivial; justify any other
   choice.
3. **Data integrity over visual polish.** Referential integrity must hold at the
   database level wherever feasible, not just in the UI.
4. **History is never lost.** Gate decisions, objective revisions and significant
   changes are append-only. Restructuring a project must never delete a gate or its
   decision record. Prefer archiving over deleting for all core entities.
5. **Planned, forecast and actual are separate fields**, never overwritten into one
   another (see 6.4).
6. **Export, backup and restore** exist from Phase 1: a full-fidelity export
   (e.g. JSON) that can be re-imported into an empty database, plus a one-click
   database backup.
7. **No AI features** in this release. The tool must be fully useful offline with no
   models available.
8. **Derived metrics are deterministic** and computed in pure, tested functions,
   separate from UI code (utilisation, attention flags, progress, conflicts).

---

## 4. Decisions left to you

Propose these in plan mode, with brief rationale and trade-offs, before implementing:

- Database engine, ORM / query layer and migration approach.
- How to model items that can belong to *either* a project or an objective
  (milestones, gates, risks, evidence, allocations). Options include a shared
  "work item" abstraction, separate nullable foreign keys with check constraints, or
  join tables. Pick one, document why, and keep integrity enforceable.
- Charting / timeline / Gantt library, or a custom implementation.
- UI component approach and styling system.
- State management, data fetching, server actions vs API routes.
- Test framework and what to test end-to-end vs unit.
- Folder structure and module boundaries.

Constraints on your choices: prefer **few, well-maintained dependencies**; ask before
adding anything heavy; avoid anything that phones home or needs an account.

Record each significant choice as a short Architecture Decision Record in
`docs/decisions/` (one page max each) and summarise the result in `CLAUDE.md`.

---

## 5. Conceptual domain model

This is a conceptual model, not a schema. Rename, split or merge where it improves
the design, but preserve the relationships and rules.

| Concept | Essence | Key relationships |
|---|---|---|
| **Objective** | A desired outcome with success criteria. Can exist with no project. Versioned. | Many-to-many with Projects; has Hypotheses, Milestones, Gates, Risks, Evidence, Allocations |
| **Hypothesis / Approach** | A line of attack on an objective. Status: open, supported, refuted, abandoned. | Belongs to an Objective; may be tested by Gates and Projects |
| **Project** | Defined development work with scope, dates and deliverables. | Contributes to 0..n Objectives; has Milestones, Gates, Risks, Allocations |
| **Milestone** | A deliverable or significant event. | Belongs to a Project or Objective; may depend on others; may be linked to Gates |
| **Decision Gate** | A formal, evidence-based decision point. | Belongs to a Project or Objective; optionally linked to Milestones; has Decision records |
| **Gate Decision** | An append-only record of one decision at a gate (a DEFER may be followed by later decisions at the same gate). | Belongs to a Gate |
| **Person** | A team member with role, skills and capacity. | Has Allocations and Unavailability periods |
| **Allocation** | A share of a person's capacity assigned to a work item **over a date range**. | Person × (Project or Objective) × time × scenario |
| **Requirement** | Capacity a work item needs over a date range. | Enables "allocated vs required" |
| **Dependency** | A typed link: item B cannot proceed until item A reaches some state. | Between Projects, Objectives, Milestones |
| **Risk** | Probability × impact, owner, mitigation, review date. | Belongs to a Project or Objective |
| **Decision Log entry** | Any significant management decision, gate or not. | Linked to a work item; gate decisions appear here too |
| **Evidence** | A link, file reference or summary supporting a claim. | Linked to Milestones, Gates, Hypotheses, Objectives |
| **Change event** | An entry in the activity history. | Linked to whatever changed |
| **Scenario** | A named what-if layer of hypothetical allocations. | Baseline = no scenario |

### Rules that must hold
- One allocation record is the single source of truth, visible from both the person
  and the work item. No duplicate resource records.
- **Allocations are time-bounded from day one** (start/end dates), even though the
  Phase 1 UI may only expose "from now on". Retro-fitting time later is painful.
- **Allocations carry an optional scenario reference from day one** (null = the real
  plan), even though what-if UI arrives in Phase 3.
- Store capacity in one canonical unit and convert for display (FTE % or hours/week),
  so the two views can never disagree.
- Dates without times are stored as calendar dates (no timezone drift).
- Archiving an objective or project hides it from active views but preserves all
  linked history, which remains reachable.

---

## 6. Functional specification

### 6.1 Navigation
Sidebar: Executive Dashboard · Objectives · Projects · Milestones & Gates ·
People & Resources · Portfolio Timeline · Risks & Decisions · Settings.

Desktop-first, information-dense, not cluttered. Every entity is reachable from every
related entity (bidirectional links). A global quick-search / command palette to jump
to any item is highly desirable.

### 6.2 Executive Dashboard (landing page, most important screen)

It must answer within seconds:
1. What are we working on?
2. Are we making progress?
3. What decisions are approaching?
4. Where are the bottlenecks?
5. How are people and resources allocated?
6. What requires my attention?

**Top — KPI cards:** active objectives; active projects; milestones due in 30 days;
gates awaiting decision; overdue milestones; team utilisation. Each card is clickable
and opens the filtered list behind the number.

**Middle — portfolio:** objectives and projects in visually distinct groups, toggle
Objectives / Projects / Combined. Each row: name, owner, status, priority, progress
signal (see 6.8), next milestone or gate, target date, resource consumption,
last-updated age.

**Bottom — management attention:** automatically flagged items, each explaining
*why* it was flagged in one line:
- go/no-go decisions approaching or overdue for decision
- overdue milestones
- under-resourced work (allocated < required)
- people over capacity or spread across too many priorities
- blocked items, and items blocked by a dependency that is slipping
- unresolved critical risks, and risks past their review date
- single points of failure (critical work dependent on one person)
- stale items (not updated within the configured threshold)

All thresholds live in Settings (6.10), never hard-coded in components.

### 6.3 Objectives
Fields: name; description and scientific/business rationale; owner; priority;
strategic importance (separate from priority — urgency ≠ importance); target outcome;
success criteria (quantitative where possible: metric, baseline, target, current value,
unit); status; target or review date; linked projects, milestones, gates, hypotheses,
evidence, decisions.

An objective may exist without any project.

**Detail page:** description and success criteria; hypotheses / approaches with
status; linked projects and workstreams; progress against criteria; evidence; upcoming
gates; resources allocated; version history.

**Revisions:** editing the substance of an objective (target, criteria, rationale)
creates a new version with an optional reason. Previous versions remain viewable and
diffable. Gates and evidence keep a reference to the version that was current when
they were created, so I can see whether the goalposts moved.

### 6.4 Projects
Fields: name; description; owner; team; start date; target completion; priority;
strategic importance; status; required vs allocated resources; linked objectives;
milestones; gates; dependencies; risks; deliverables.

**Detail page tabs:** Overview · Timeline · Milestones & Gates · Team & Resources ·
Risks · Evidence & Decisions. Overview shows current position, the next important
event, ownership and resource consumption at a glance.

### 6.5 Milestones and decision gates (central feature)
Milestones and gates are **different entities**.

**Milestone fields:** name; description; owner; parent (project or objective);
baseline (planned) date; forecast date; actual completion date; status
(Not started / In progress / Completed / Delayed / Blocked); dependencies;
critical flag.

- The **baseline** is set when the milestone is committed. Changing it is an explicit
  "re-baseline" action, logged with a reason.
- Day-to-day slippage moves the **forecast**, not the baseline.
- Variance (forecast or actual vs baseline) is shown, not hidden.

**Gate fields:** name; parent; decision date; decision owner; scientific question;
original hypothesis; acceptance criteria; evidence required; evidence collected;
key uncertainties and risks; owner's recommendation; linked milestones (optional).

**Pre-registration:** acceptance criteria are locked once evidence collection begins
(or by an explicit "lock criteria" action). Later changes are allowed but recorded
and visibly marked as post-hoc. This keeps gates honest.

**Gate decision record:** outcome (GO / CONDITIONAL GO / PIVOT / NO-GO /
DEFER – MORE EVIDENCE); rationale; conditions; resources authorised for the next
stage; next review date; decided by; decided on. Records are append-only.

**Consequences:** a NO-GO or PIVOT should prompt (not force) the follow-up: archive
or restructure the work item, release allocations, update the hypothesis status.
CONDITIONAL GO conditions should be trackable until met.

**Gate history:** a chronological view of every decision, per item and portfolio-wide,
so I can reconstruct why something continued, changed course or stopped. A gate never
disappears when work is restructured.

### 6.6 People and resource allocation
Person fields: name; role; skills / expertise; available capacity; unavailable
periods (leave, conferences); notes. Active projects and objectives are derived from
allocations, not entered separately.

**Two complementary views:**
- *Person-centred:* one row per person, coloured segments per work item, total
  utilisation, over-capacity highlighted.
- *Work-centred:* one row per project/objective, assigned people and their share,
  total FTE consumed, allocated vs required.

Both views read the same allocation records. Unavailability reduces effective
capacity for that period.

**Capacity warnings:** above 100%; too many simultaneous priorities (threshold in
Settings); under-resourced work; critical work with only one allocated person or only
one person holding a required skill.

Allocation editing should be quick: an inline grid (people × work items) is likely
the fastest input method; your call on the exact design.

### 6.7 Portfolio timeline
Gantt-style view of objectives, projects, milestones and gates with dependencies.
Objectives and projects visually distinct; gates distinct from milestones (e.g.
diamond vs dot).

- Zoom: month / quarter / year.
- Filter: owner, priority, project/objective, status.
- Expand/collapse work items.
- Drag to adjust dates. Dragging changes the **forecast** (or planned dates for
  uncommitted items), never the baseline, and is logged.
- Show the baseline as a faint ghost where it differs from the forecast.
- **Load hotspots:** highlight periods where several gates or critical milestones
  coincide, so I can spot decision congestion.
- A "today" line.

### 6.8 Progress without vanity metrics
Do **not** compute progress as a count or percentage of completed tasks or milestones.

- **Projects:** schedule position (forecast vs baseline of upcoming critical
  milestones) plus an owner-set **health** (On track / At risk / Off track) with a
  one-line note and its date.
- **Objectives:** movement of success-criteria values towards target where
  quantitative; otherwise a **confidence** rating (Low / Medium / High) with a
  one-line justification and its date. Show the trend over time.
- Every progress signal shows how old it is.

### 6.9 Risks, decisions and history
**Risk register:** description; parent; probability; impact; owner; mitigation;
status; review date. A simple probability × impact matrix, clickable.

**Decision log:** every significant decision with date, owner, rationale and linked
item: change of approach, scope, priority, resource reallocation, termination, and
all gate decisions. Searchable and filterable. This is organisational memory.

**Change history:** chronological activity log covering objectives, scope, milestone
dates, allocations, priorities and gate decisions. Simple is fine initially.

**Data freshness:** each item shows when it was last meaningfully updated; stale items
are flagged on the dashboard.

### 6.10 Settings
Capacity unit display (FTE % / hours per week); standard working hours; attention
thresholds (look-ahead windows, staleness days, max simultaneous priorities,
over-allocation tolerance); colour legend; status vocabularies where sensible;
backup location; export / import / restore.

---

## 7. UX principles

1. **Overview first, details on demand.** The dashboard is useful without opening
   anything.
2. **Consistent visual language** for status, priority, work type (objective vs
   project) and gate outcome. Never rely on colour alone (pair with icon/label);
   use a colour-blind-safe palette.
3. **Minimal data entry.** Quick-edit side panels, sensible defaults, keyboard
   shortcuts for frequent actions, inline editing where safe.
4. **Bidirectional navigation** between every related record.
5. **No forced structure.** Objectives can stand alone; projects can serve several
   objectives.
6. **Planned vs forecast vs actual** always clearly distinguished.
7. **Decisions are prominent.** Upcoming and overdue gates are never more than one
   glance away.
8. **Explain every flag.** Any automatic warning says why it fired.
9. **Empty states teach.** A new, empty install should guide me to create the first
   objective, person and allocation.

---

## 8. Phased delivery

Build in vertical slices. Each phase ends with a working, usable app and passing
tests. Propose a plan per phase in plan mode before starting it.

### Phase 0 — Foundations
- Architecture proposal and ADRs (section 4).
- Data model and migrations, including the Phase 3 hooks in section 5
  (time-bounded allocations, scenario reference, baseline/forecast/actual dates,
  append-only decisions, objective versions).
- **Realistic seed dataset:** ~6 people with different skills and leave; 2–3
  objectives (one with no project, one evolved through versions); 3–4 projects
  (one blocked, one slipping, one healthy); gates with decision history including a
  DEFER followed by a GO and a PIVOT; at least one over-allocated person and one
  single point of failure. Seeding must be a separate command from normal startup.
- Export / import / backup / restore.
- **Done when:** the seed loads, export → wipe → import reproduces identical data,
  and integrity tests pass.

### Phase 1 — Core portfolio
Objectives, projects and links; milestones; gates with decision records; people and
basic allocation; portfolio timeline (read-mostly); executive dashboard with KPIs and
the portfolio section.
- **Done when:** with the seed data I can answer success questions 1, 2, 3 and 7
  (section 9) from the dashboard and timeline alone.

### Phase 2 — Management intelligence
Both resource views and capacity warnings; attention panel with all flags; risks and
matrix; decision log; gate history; dependencies on the timeline with slip
propagation highlighting; filters; timeline drag-to-reschedule with logging;
data-freshness flags; objective version diffs.
- **Done when:** questions 4, 5 and 6 are answerable at a glance.

### Phase 3 — Advanced planning
Time-varying allocation UI; what-if scenarios (create, compare against baseline,
discard or promote to plan); planned vs actual resource consumption; periodic
portfolio snapshots and trend views; evidence repository (links and local file
references); further analytics.
- **Done when:** question 8 is answerable: I can model "Scientist A moves 20% to the
  difficult-DNA objective" and see the impact on capacity and other work before
  committing.

---

## 9. Definition of success

Opening the app, I can quickly answer:
1. Are we working on the right scientific and development objectives?
2. Which projects are progressing, delayed or blocked?
3. What are the next important milestones and decision gates?
4. What evidence supports continuing our current approaches?
5. Are resources allocated appropriately?
6. Who is overloaded or a single point of failure?
7. What decisions do I need to make?
8. What happens to the portfolio if priorities change?

---

## 10. Out of scope (for now)
- AI features of any kind.
- Authentication and multi-user editing.
- Cloud sync, hosting or deployment.
- Task-level management (to-dos, checklists, time tracking).
- Integrations with external tools (ELN, LIMS, calendars). Keep the data model clean
  enough that import adapters could be added later.

---

## 11. Idea parking lot (do not build; design so these stay possible)

Speculative ideas worth keeping the door open for:
- **Decision debt:** a running measure of gates past their decision date and
  CONDITIONAL GO conditions still unmet — the R&D equivalent of technical debt.
- **Evidence half-life:** evidence ages; flag gates that rely mainly on old evidence
  or evidence generated before a major method change.
- **Surprise log:** a one-click way to record unexpected results against a
  hypothesis. In research, surprises are often the most valuable signal and the
  least recorded.
- **Hypothesis graveyard:** a browsable view of refuted and abandoned approaches with
  their reasons, so the team does not unknowingly re-run dead ends.
- **Portfolio balance view:** objectives plotted by strategic importance vs
  confidence, to see whether we are over-invested in safe bets or long shots.
- **Pre-mortem field on gates:** "If this fails, the most likely reason will be…",
  written before the decision and reviewed after.
