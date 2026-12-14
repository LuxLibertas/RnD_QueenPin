# 0010. The executive dashboard summarises, and the lists hold the detail

Date: 2026-12-14. Status: accepted.

## Context
The dashboard had grown to about 1,860px at 1440 × 900. It showed six KPI cards, a decisions list, every attention flag with all its reasons, and both portfolio tables, which repeat the Objectives and Projects lists row for row. It answered the success questions, but only after reading. The lead asked for a first screen a senior manager can take in at a glance: graphical summaries at the highest level, each leading to the real items.

## Options
- **Trim in place.** Shorter tables and fewer reasons. Least churn, but still a page of text.
- **Health tiles only.** A RAG card for each objective and project. Very visual, but it drops decisions and people's load.
- **One visual summary for each question, each linking through** (chosen).

## Decision
- **KPI cards stay as the brief specifies.** They already link to the filtered list behind each number.
- **Decisions needed becomes a runway.** Each decision is a diamond on one time axis, with overdue to the left of today and the look-ahead to the right. Dates beyond the axis are pinned to its edge and drawn hollow. The reason stays in full in the DOM and on hover, but takes one line on screen. `decisionRunway` holds the geometry, and it stays above the portfolio, as settled earlier.
- **Team load sits beside it.** One bar per person against a 100% line, over capacity first. Over capacity is shown by colour, a shape and the words in each bar's name. Each bar opens that person. `teamLoadRows` reuses `personLoads` and `isOverCapacity`, so the chart can't disagree with the KPI or the flags.
- **Needs attention becomes four tiles.** Each shows its count, how many are Act and how many Watch, and the worst three, each with its first reason. Every flag with every reason moves to `/attention`, which keeps the old panel and belongs to the dashboard in the sidebar.
- **The portfolio becomes a health board.** Objectives and projects sit side by side. Each group has a count by confidence or health, then one card per item in priority order. A card has a coloured edge plus a badge with a shape and words, and one figure: a project's schedule slip, or an objective's furthest criterion. That is never a count of milestones (brief 6.8). The full tables are one click away on `/objectives` and `/projects`.
- **No segmented bar for the mix.** The palette validator fails high (green) next to medium (teal) confidence below the normal-vision floor, so the mix is shown as counts with shapes instead.

## Consequences
- The page is about 1,350px at 1440 × 900, and the first screen holds the KPIs, decisions, team load and the attention counts.
- This departs from brief 6.2, which puts the full row (owner, next event, target, resources, age) on the dashboard. Those columns live in the Objectives and Projects lists, and the Combined/Objectives/Projects toggle is gone from the dashboard. The browser tests for questions 1 to 3 now read those lists.
- The summaries live in `src/domain/dashboard-summary.ts`, as pure functions with unit tests. Thresholds still come from Settings.
