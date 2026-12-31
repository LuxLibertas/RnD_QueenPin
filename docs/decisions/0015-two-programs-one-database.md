# 0015. Two programs on one database

Date: 2026-12-31. Status: accepted.

## Context
Until now one program wrote to the database, and one page at a time. With the MCP extension (ADR 0014) a second program
can save between the moment a form opens and the moment it's saved. Two browser tabs always could. Three things went
wrong: a form put old values back over a newer change, a restore could fail or lose a save made while it ran, and nothing
in the data said who had made a change.

## Decision
- **A form carries a fingerprint of the record it was opened on** (`src/server/revision.ts`). `runAction` compares it and
  saves in one `BEGIN IMMEDIATE` transaction, or refuses. It covers only the rows that form overwrites, so a new health
  rating doesn't block a change of name.
- **A panel keeps the fingerprint it opened with.** If the record changed while the panel was closed, the form is built
  again. A page refresh behind an open panel must never give old values a new fingerprint.
- **Open pages refresh when their window gets the focus** (`RefreshOnFocus`), unless a panel is open, a field is in use or
  something is being dragged. There's no polling.
- **A lock file beside the database marks a swap** (`src/server/db/replace-lock.ts`). A restore, import or reset takes the
  lock, waits for any save in progress, makes its safety copy and swaps the file, all in one synchronous step. The
  extension checks the lock once it holds the write lock. It also checks that the file is still the one it opened, because
  macOS and Linux can replace an open file. The lock holds a process number, so one left by a crash is ignored.
- **`origin` on `change_event` and `trend_snapshot`** is `person` or `ai`, set through `ServiceContext` and shown as a
  badge. It says which program made the change, not who a person was: the app still has no accounts.

## Alternatives
- *A version number on every table:* needs a migration of every table and a change in every service, for the same result.
- *Merging the two changes field by field:* hides a disagreement from the only person who can settle it.
- *SQLite's own locks for the swap:* they belong to the file being taken away.
- *A table rebuild for `origin`:* drizzle-kit generated one. `ADD COLUMN` leaves permanent history and its triggers in place.

## Consequences
- An action that saves over stored values needs its form to send a revision. `tests/stale-forms.test.ts` covers each one.
- A refused form has to be opened again, and what was typed typed again. That's rare, and better than a silent loss.
- Entries from before version 0.2.0 all read `person`.
