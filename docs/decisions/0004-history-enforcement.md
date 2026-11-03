# ADR 0004: Enforcing history in the database

**Status:** Accepted, 2026-11-02

## Context
History must never be lost, and only an explicit, logged re-baseline may change a baseline. UI or service rules alone can be bypassed by a future bug.

## Decision
Triggers enforce these rules, so they hold even against direct SQL:
- **Append-only** (UPDATE and DELETE abort): `gate_decision`, `gate_criterion`, `objective_version`, `criterion_version`, `criterion_measurement`, `progress_signal`, `decision_log`, `change_event`, `rebaseline`.
- **No delete, archive instead:** `work_item`, `objective`, `project`, `milestone`, `gate`, `person`, `hypothesis`, `risk`, `evidence`.
- **Baseline guard:** once set, a baseline can change only if the newest `rebaseline` row for that subject and field records exactly that old and new date.
- **Post-hoc guard:** a gate criterion created after the lock must have `is_post_hoc = 1`. The check compares timestamps, so re-importing history in any order still passes.
- **Replace guards** (added in migration 0003): `INSERT OR REPLACE` and `UPDATE OR REPLACE` remove a row without firing delete triggers unless `recursive_triggers` is on, and that setting only covers connections that turn it on. So each protected table refuses an insert whose key already exists, and the key of a no-delete table can't change. This covers any connection, not just the app's.

All foreign keys use `ON DELETE RESTRICT`. There are no cascades.

## Corrections
A wrong decision record is corrected by a new row with `supersedes_id` and a reason. The original stays visible.

## Derived, not stored
- **Milestone "Delayed"** is computed from dates and today. A milestone can be In progress and late at once, so storing both would let them contradict each other. This departs from section 6.5 of the brief in storage only; "Delayed" still appears in the UI.
- **The decision log** is a union of `decision_log` and `gate_decision`, not a copy.
- **Last updated and staleness** come from `change_event` rows flagged as significant, not from a separate column.

## Consequences
- A full wipe means replacing the database file, not running `DELETE`. `npm run db:reset` backs up first.
- Import only inserts, so the triggers don't get in its way.
- A drizzle-kit table rebuild drops triggers, so custom migrations must recreate them. See the invariant test in ADR 0001.
