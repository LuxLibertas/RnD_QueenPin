# 0009. The timeline as a dependency matrix

Date: 2026-12-07. Status: accepted.

## Context
The Gantt shows when things happen. It shows what waits on what only as lines, which tangle after a handful of links and say nothing about structure: which work is coupled, what can run in parallel, what a slip would reach. A design structure matrix (DSM) shows the same plan as a square grid, where every mark is one dependency and its position carries meaning.

## Options
- **A new sidebar section.** The brief fixes the sidebar, and this is the same plan seen another way, not a new subject.
- **More drawing on the Gantt** (arcs, bundling). It is already the weak spot, and it gets worse as links grow.
- **A second view of the Portfolio Timeline** (chosen). The same filters, rows and links, with a Gantt | Matrix switch in the URL.

Rendering: an HTML treegrid (rows expand), so it is one Tab stop with arrow-key navigation, sticky headers come free and text stays sharp. Canvas was rejected for accessibility, and a library for adding a dependency to save about 300 lines.

## Decision
- **The row waits on the column.** Read across a row for what it needs, and down a column for what it holds up. Each row header carries a mini-Gantt strip on a shared time window, so the left side is the schedule and the right side is the structure.
- **Three arrangements:** *As planned* (the Gantt's order, with a block on the diagonal for each work item), *By date*, and *By flow*. *By flow* partitions the matrix as a DSM does: strongly connected components, then levels, so everything sits below the diagonal except coupled work, which forms a block.
- **A collapsed work item stands for its milestones.** Their links roll up to its row and column, so two projects can show as coupled even when no milestone loop exists. Expanding shows the true links. Links inside a collapsed item are counted, not drawn.
- **A mark's state comes from `describeLinks`**, the rule the Gantt already uses. The matrix adds no second opinion about lateness.
- **The ripple preview** ("if this slips N days") runs `analyseDependencies` on a copy of the plan with one item moved, and compares the result with the real plan. A work item moves with its open milestones, because its collapsed row stands for them. The preview reports and saves nothing, as ADR 0005 requires.
- **Links can be added and removed from a cell**, through the existing actions. `linkRefusal` in `src/domain/dependencies.ts` is the one rule for what can't be linked. The matrix explains a refusal before anything is sent, and the service enforces the same rule.
- **The arrangement is in the URL** (`arrange`), like the filters, so a view can be bookmarked. It changes through `history.replaceState`, which Next keeps in step with its router, so switching costs no server round trip.
- **Gates aren't rows**, because a dependency can't end on a gate. They still appear in their parent's strip.

## Consequences
- The matrix gets big past about 60 rows. Collapsing, filters and *Only linked work* keep it readable at this team's scale. No virtualisation is built until it's needed.
- Rolled-up coupling is a hint, not a loop: the inspector says to expand the items to see which links make it.
