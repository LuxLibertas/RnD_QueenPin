# ADR 0014: An optional MCP extension, outside the app

**Status:** accepted for development, 2026-12-30. Kept in `MCP/` because the app's own files don't change yet. Move it to `docs/decisions/` at release.

## Context

`CLAUDE.md` rules out AI features and external integrations. Users in companies now want their own AI to work with QueenPin.

## Decision

Allow one narrow exception: a separately installed MCP server in `MCP/`.

- The app has no AI, never depends on the extension, and isn't changed by it.
- The extension runs locally over standard input and output, with no network connection and no telemetry.
- It works on one database the user names, and never creates, migrates, replaces or restores one.
- The AI can do what a person can do in the app, under the same rules, and no more.
- The user sets access, finance and approval outside the AI's reach.

## How it reuses the app

The build bundles the app's own Server Actions, services and queries, and swaps three imports: `next/cache`, `next/navigation` and `@/server/db/client`. `runAction` itself is kept.

**Alternatives**
- *Replace `runAction`:* workable, but it would be a second copy of the form parsing and error handling to keep in step.
- *Call services directly:* loses the validation that lives in the action files.
- *Call the running app over HTTP:* needs the app open, and Server Actions have no stable address.

## How it changes things

- **One transaction per change,** from the check for newer data to the save. A refusal at any point leaves nothing behind.
- **Permanent history is labelled** in the summary, because the app has no author field and entries can't be edited later. This can't be changed for entries already written.
- **A permanent change is previewed by making it and rolling back,** so the preview is the app's own result rather than a prediction. Confirming makes it again and refuses if the result differs.
- **The person is asked through the AI app,** not by trusting what the agent says about approval. An app that can't ask can't make permanent changes while that switch is on.

## Consequences

- An app change that moves one of the three modules, or imports something new from Next.js or React in bundled code, stops the extension's build.
- Each extension version supports exactly one database version.
- Rules that exist only in the app's screens have to be copied, with a test against the real pages.
- A form opened in the app before an AI change, and saved after it, puts the old values back. Preventing that needs a version field in the app's forms.
- Data the AI reads leaves QueenPin's control. The README says so.

## Wording to apply in `CLAUDE.md` at release

- "No AI features." becomes: "No AI features in the app. The optional extension in `MCP/` lets a user's own AI operate a workspace (ADR 0014). The app never depends on it."
- "Don't add authentication, cloud sync or external integrations." gains: "The local MCP extension in `MCP/` is the one exception."
