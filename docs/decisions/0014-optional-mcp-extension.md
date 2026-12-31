# 0014. An optional MCP extension, outside the app

Date: 2026-12-30. Status: accepted. Updated 2026-12-31 for version 0.2.0.

## Context
`CLAUDE.md` rules out AI features and external integrations. Users in companies now want their own AI to work with
QueenPin, and others want no AI at all. Both have to be possible with the same app.

## Decision
Allow one narrow exception: a separately installed MCP server in `MCP/`.

- The app has no AI and never depends on the extension. Where the two meet, the app changes only in ways that are useful
  or harmless without it (ADR 0015).
- The extension runs locally over standard input and output, with no network connection and no telemetry.
- It works on one database the user names, and never creates, migrates, replaces or restores one.
- The AI can do what a person can do in the app, under the same rules, and no more.
- The user sets access, finance and approval outside the AI's reach.
- **Restoring and importing stay in the app.** The lock in ADR 0015 makes them safe beside the extension, but letting an
  AI replace the whole workspace is a different kind of permission, and nobody has needed it.

## How it reuses the app
The build bundles the app's own Server Actions, services and queries, and swaps three imports: `next/cache`,
`next/navigation` and `@/server/db/client`. `runAction` itself is kept.

- *Replacing `runAction`* would mean a second copy of the form parsing and error handling to keep in step.
- *Calling services directly* loses the validation that lives in the action files.
- *Calling the running app over HTTP* needs the app open, and Server Actions have no stable address.

## How it changes things
- **One transaction per change,** from the check for newer data to the save. A refusal at any point leaves nothing behind.
- **Every history entry says an AI made it,** in the `origin` column. The extension's connection sets it, and a temporary
  trigger on that connection refuses an entry without it.
- **A permanent change is previewed by making it and rolling back,** so the preview is the app's own result rather than a
  prediction. Confirming makes it again and refuses if the result differs.
- **The person is asked through the AI app,** not by trusting what the agent says about approval. An app that can't ask
  can't make permanent changes while that switch is on.

## Consequences
- An app change that moves one of the three modules, or imports something new from Next.js or React in bundled code, stops
  the extension's build. CI runs that build.
- Each extension version supports exactly one database version, so the two are released together under one number.
- Rules that exist only in the app's screens have to be copied, with a test against the real pages.
- Data the AI reads leaves QueenPin's control. The README says so.
