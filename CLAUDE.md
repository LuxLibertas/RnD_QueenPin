# CLAUDE.md

Standing guidance for working in this repository. Keep this file short; the full
product brief is in `instructions.md`. Update the **Architecture** and **Commands**
sections as decisions are made.

## What this is
A local-first Next.js app for an R&D lead to see a small team's portfolio:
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
- No AI features.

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

## Architecture
_To be filled in after the Phase 0 plan is approved: stack, database, ORM, key
module boundaries, where derived logic lives, how parent "project or objective"
relationships are modelled._

## Commands
_To be filled in: install, dev server, migrate, seed, reset, test, lint, typecheck,
backup, export, import._

## Don't
- Don't build features from the "parking lot" in `instructions.md` unless asked.
- Don't add authentication, cloud sync or external integrations.
- Don't silently delete or overwrite history to make a UI change easier.
- Don't let the dashboard become a wall of charts: every element must answer one of
  the eight success questions.
