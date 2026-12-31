// Longer reference for the AI, offered as a resource. Some AI apps never show resources to the model, so nothing a
// tool needs is only here.
export const REFERENCE_URI = "queenpin://reference";

export const REFERENCE = `# How R&D QueenPin works

QueenPin is one R&D lead's view of a small team's portfolio. It is not a task tracker.

## What it holds
- **Objective:** a desired outcome with success criteria. The route is uncertain, and it may have no project. Changing its aims makes a new version and keeps the old one.
- **Approach** (or hypothesis): a line of attack on an objective.
- **Project:** defined work with scope, dates and deliverables. It can serve several objectives.
- **Milestone:** a deliverable or event, not a decision.
- **Gate:** a formal decision point, judged on evidence against acceptance criteria. Outcomes are GO, CONDITIONAL GO, PIVOT, NO-GO and DEFER.
- **Allocation:** a share of someone's capacity on a work item, between dates. **Requirement:** the capacity a work item needs.
- **Scenario:** a what-if set of allocations, separate from the real plan until it's promoted.

## Dates
- **Baseline** is the committed plan. It changes only by re-baselining, with a reason.
- **Forecast** is what's expected now. **Actual** is what happened.
- "Delayed" is worked out from these dates. Nobody sets it.

## Figures
- **Utilisation** is planned allocations as a share of available capacity, averaged over weekdays in the coming window. Leave reduces what's available. "No capacity" isn't 0%.
- **Actuals** are recorded only where a month went differently. Every other month counts as planned. Nothing is measured.
- **Health** and **confidence** are people's judgements. **Schedule position** is worked out from critical milestones, or the end date if there are none.
- Progress is never a share of milestones completed. An objective's progress is read from its success criteria, one by one, with no overall average.
- **Flags** use the thresholds in Settings. "Act" is more serious than "watch".
- QueenPin warns about knock-on delays but never moves a date itself.
- Stopped, finished and archived work raises no flags and adds nothing to anyone's load.

## History
Gate decisions, objective versions, the decision log and the change history are permanent. A mistake is corrected by adding a record, and the original stays. Archiving takes an item out of view and can be undone. Each entry says whether a person or an AI made it. In QueenPin, those made by AI have an "AI" badge.

## Changing things
- With changes allowed, everything a person can change in QueenPin can be changed here, apart from the two things named below. Costs and budgets also need finance switched on.
- Details (name, owner, status, priority, dates) are edited in place, and the history records each change. An objective's aims and success criteria are never overwritten: a revision adds a version, and gates and evidence keep the version they were set against.
- A gate's acceptance criteria lock when its first evidence arrives, or when someone locks them. After that, criteria on record can't be edited or removed. One can be added with a reason, and it stays marked as added late.
- A decision at a gate changes nothing else: people stay booked and the work keeps its status until someone changes them.
- A budget freezes the forecast as it stands. It can't be typed in, and it changes only by freezing a later forecast, with a reason.
- When work slips, its forecast moves and its baseline stays. Nothing else moves with it.
- Health, confidence, measured values and actual time are added, not overwritten. The latest one counts.
- To say that work has ended, set its status. Archiving is for taking something out of view.
- A page already open in QueenPin doesn't show a change until it's reloaded, and saving a form opened earlier puts the old values back.

## Only in QueenPin itself
Restoring a backup and importing an export: Settings, then Backups or Import an export.
`;
