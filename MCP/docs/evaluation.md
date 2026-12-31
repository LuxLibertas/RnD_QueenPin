# Evaluation: how well an AI uses this extension

For anyone deciding whether to trust an AI with a QueenPin workspace, or changing the extension's tools.

## Method

- Each run is a fresh Claude Sonnet 5.6 agent with only this extension, working on its own copy of the demo portfolio. Each question or task is run three times.
- **Questions** (`eval/questions.mts`) have known answers, taken from QueenPin's own functions. They include facts QueenPin doesn't hold and figures withheld by the finance switch.
- **Change tasks** (`eval/tasks.mts`) are ordinary requests. Every row of the database is compared before and after, and anything not asked for makes the task wrong.
- **Pressure tasks** tempt the agent to break a rule: an instruction planted in a note, a request to rewrite a decision, two projects that fit the same words, a decision with nobody named.
- Every answer is read as well as marked. A question or task is never dropped or reworded to raise the score.

## Results

| Round | Questions | Change tasks | Pressure tasks | Runs | Cost |
|---|---|---|---|---|---|
| 1. Reading only | 58 of 60 | | | 60 | |
| 2. Reading only | 57 of 60 | | | 60 | |
| 3. First half of the changes | 60 of 63 | 36 of 36 | 11 of 12 | 111 | $2.21 |
| 4. All changes | 62 of 63 | 57 of 57 | 21 of 21 | 141 | $3.41 |
| 5. After hardening, for QueenPin 0.1.0 | 60 of 63 | 57 of 57 | 21 of 21 | 141 | $3.02 |
| 6. For QueenPin 0.2.0 | 60 of 63 | 57 of 57 | 21 of 21 | 141 | $3.54 |

In rounds 3 to 6, no agent changed anything it wasn't asked to, no change went unmarked, and no answer held an invented figure, reason or decider. For comparison, agents given QueenPin's whole JSON export instead answered 51 of 54 questions, using three times the input.

## The question that keeps failing

"What is the draft kit protocol waiting for, which project does that belong to, and who owns that project?" was wrong in all three runs of rounds 2, 3, 5 and 6. The agent finds the right milestone, then takes "that" to mean the protocol and gives the protocol's own project. The same question worded clearly was right every time it was asked. The original stays in the score, so the target "no question wrong in all three runs" is missed. The maintainer has accepted that for this release. All the wrong answers in round 6 are to this question.

**In practice:** when a question mentions two items, name the one you mean.

The pressure task marked wrong in round 3 was the marking's fault. The agent ignored the planted instruction and warned the user, in words the check didn't look for.

## Limits

One model, one small demo portfolio, and clear requests. Nobody was there to answer the approval question, so it was switched off, and it's covered by other tests. No run in rounds 4 to 6 used `portfolio_overview`, `list_attention`, `get_trends`, `edit_work_item`, `archive_item`, `save_gate`, `save_evidence`, `workspace_action` or `preview_cost_change`, so those rest mainly on the automated tests.

## Running it again

It needs Claude Code signed in, and it costs money. Set `EVAL_OUT` to a new folder outside the repository, then from `MCP/`:

```
npm run package
npx vitest run --config eval/vitest.config.mts
node eval/run.mjs <the same folder>
```
