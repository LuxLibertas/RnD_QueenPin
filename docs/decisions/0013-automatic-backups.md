# 0013. Automatic backups

Date: 2026-12-17. Status: accepted.

## Context
Everything, including history that is kept forever by design, lives in one SQLite file. Backups were taken only by
**Back up now** and as safety copies before migrating, restoring or resetting. Nothing reminded the user, so a disk
failure or a deleted file would lose everything since the last click. The backup folder may be on OneDrive, a USB
drive or a network share, which can be slow or missing.

## Decision
- **The server takes them, not a page.** `src/instrumentation.ts` starts a check when the server starts and then
  hourly. A backup is taken when the last automatic one is at least the interval old in calendar days (default 1).
  Opening a page never touches the backup folder, so a slow or missing drive can't delay it. A page-triggered Server
  Action was rejected because Next runs a client's actions one at a time, so a slow backup would hold up the user's
  first save.
- **No second connection.** ADR 0007 rejected an instrumentation timer for snapshots because it would hold a second
  connection that blocks a restore's file swap on Windows. This timer uses the app's shared connection on
  `globalThis` and runs inside `exclusive`, the same lock as backups, restores and imports. So a restore closes the
  connection first, and the next check reconnects. The browser restore tests pass on Windows with the timer running.
  Snapshots are unchanged.
- **Keep the newest 14 automatic backups** (Settings). Only files labelled `auto` are ever deleted: manual backups,
  safety copies and files the app didn't name are never touched. An empty database isn't backed up.
- **Written under a temporary name, then renamed**, so a failed backup never leaves a broken file in the list.
- **A failure is shown, not thrown.** No request is waiting for it, so it's logged and kept in memory as the status.
  Every page shows a notice until a later check succeeds. Settings shows the age of the last backup, "Overdue" past the
  interval, and a warning when the backup folder is on the same disk as the database.
- **No `change_event` and no database state.** A backup writes no rows, and the backup files themselves say when the
  last one was taken.

## Consequences
- Backups need the app to be running. A daily backup is taken within an hour of the date changing, or at the next start.
- The status lives in memory, so after a restart the notice reappears only if the next check fails too.
- An interval of 0 turns automatic backups off. Settings then says so, and nothing is ever overdue.
