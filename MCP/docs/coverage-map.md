# Coverage map

Everything a person can see or do in QueenPin v0.1.0, and how the AI reaches it. A test compares the list of actions with the app's code, so an action can't be added without a row here.

**Status:** everything here works and is tested, except the rows marked **Not offered**, which give the reason. A two-step change is always finished with `confirm_change`.

**Key.** C: change made in one step. P: permanent or wide change, made in two steps. £: finance. The UI column gives the numbers of the screen-only rules that apply. Every action also has its own validation, which runs unchanged.

## Rules that exist only in the app's screens

1. Archived items accept only "bring back"; new links, risks and evidence need live items.
2. A completed milestone can't have its forecast moved or be completed again. A gate forecast moves only while a decision is awaited.
3. Commit only without a baseline; re-baseline only with one.
4. Correct only the latest version of a decision, on the same gate.
5. Resolve only open conditions.
6. Release allocations only after a standing NO-GO or PIVOT, with people still allocated today.
7. Gate milestones must be live and from the same work item. Hypotheses must belong to the objective.
8. Requirements and allocations only on current work; owners and deciders only from active people.
9. A measurement must belong to the objective's current criteria.
10. Only live risks can be edited or closed; no second snapshot in a day; no empty promotion; no budget without a forecast.

## What a person can see

Where the app keeps logic inside a screen, the extension holds a copy. `tests/screens.test.mts` runs the real screens on the same data and fails if a copy differs.

| Screen or part | Existing function | Logic outside it | £ | Tool |
|---|---|---|---|---|
| Dashboard: KPI cards | `computeKpis` | | | `portfolio_overview` |
| Dashboard: decision runway | `decisionsNeeded`, `decisionRunway` | | | `portfolio_overview` |
| Dashboard: team load | `personLoads`, `teamLoadRows` | | | `portfolio_overview` |
| Dashboard: attention tiles | `buildAttention`, `severityCounts` | | part | `portfolio_overview` |
| Dashboard: health board | `buildPortfolioRows`, `projectHealthMix`, `objectiveConfidenceMix` | | | `portfolio_overview` |
| Backup warning on every page | `getBackupOverview` | background failures are in the app's memory only | | `get_workspace` |
| Attention page | `buildAttention` | | part | `list_attention` |
| Trends: charts, table, then-and-now | `listTrendRecords`, `trendSeries`, `workTrends`, `thresholdChanges` | labels in the page | part | `get_trends` |
| Objectives list and filters | `buildPortfolioRows`, `matchesWorkItemFilter` | filter is in a UI file, so it is copied | | `find_items` |
| Objectives: approaches | the approach functions behind `ApproachesView` | | | `find_items` |
| Archived work | `listArchivedWorkItems` | | | `find_items` |
| Objective: overview, criteria, progress | `getObjectiveDetail`, `loadCurrentCriteria`, `objectiveProgress` | | | `get_work_item` |
| Objective: approaches and evidence | `getObjectiveDetail` | | | `get_work_item` |
| Objective: version history | `diffHistory` | | | `get_work_item` |
| Projects list and filters | `buildPortfolioRows` | as objectives | | `find_items` |
| Project: overview, schedule | `getProjectDetail`, `schedulePosition`, `openEvents` | | | `get_work_item` |
| Project: resources | `workItemResources` | | | `get_work_item` |
| Project: risks, decisions, evidence, activity | `getProjectDetail` | | part | `get_work_item` |
| Costs tab, objective and project | `workItemFinance`, `compareWithBudget`, `buildMonthPlan` | caveats, comparison and schedule text are in `CostsTab.tsx`, so they are copied | £ | `get_finance` |
| Milestones and gates list | `milestonesDueSoon`, `overdueMilestones`, `gatesAwaitingDecision` | open/all filter and sort are in the page, so they are copied | | `list_milestones_and_gates` |
| Milestone page | `getMilestoneDetail` | | | `get_milestone_or_gate` |
| Gate page | `getGateDetail`, `gateState`, `openConditions`, `latestDecision` | which criteria are replaced is worked out in the page | | `get_milestone_or_gate` |
| People: load now | `personResourceRows` | | | `get_resources` |
| Work: staffing now | `workResourceRows` | | | `get_resources` |
| Allocations today | `effectiveCapacityOnDay`, `isOverCapacity` | the sums are worked out in the page | | `get_resources` |
| Allocations over time | `allocationTimeline` | | | `get_resources` |
| Planned against actual | `getConsumptionFacts`, `resourceConsumption` | | | `get_resources` |
| Single points of failure | `findSinglePointsOfFailure` | | | `get_resources` |
| Person page | `getPersonDetail`, `personLoads` | | | `get_person` |
| Person: cost rates | `listCostRates` | | £ | `get_finance` |
| Scenarios list and page | `listScenarios`, `getScenario`, `scenarioImpact` | | part | `get_scenario` |
| Scenario: promotion plan | `planPromotion` | | | `get_scenario` |
| Timeline: Gantt | `buildTimelineRows`, `findHotspots` | | | `list_milestones_and_gates`, `get_work_item` |
| Timeline: People layer | `buildMonthPlan` | | | `get_resources` |
| Timeline: Costs and Combined | `buildMonthPlan` | | £ | `get_finance` |
| Timeline: dependencies and knock-ons | `analyseDependencies`, `describeLinks`, `knockOnFor`, `waitingReasons` | | | `analyse_dependencies` |
| Dependency matrix, three orders | `buildDsm`, `traceFrom` | | | `analyse_dependencies` |
| Slip preview | `rippleOf` | the screen offers 7, 14, 28 or 56 days | | `analyse_dependencies` |
| Risk register and matrix | `getRiskRegister`, `buildRiskMatrix` | | | `get_register` |
| Decision log and filters | `getDecisionLog`, `filterDecisions` | | | `get_register` |
| Evidence repository and filters | `listEvidence`, `filterEvidence` | | | `get_register` |
| Activity | `getActivity` | | part | `get_changes` |
| Settings values | `getSettings` | | part | `get_workspace` |
| Database status and backups | `isDatabaseEmpty`, `appliedMigrations`, `getBackupOverview` | `getDatabaseStatus` looks for the app's folder, so it can't be used | | `get_workspace` |
| Search | `getSearchIndex`, `searchEntries` | | | `find_items` |
| JSON export download | `exportDatabase`, `serialiseExport` | served by a route | £ | `workspace_action` writes the file and returns its path. Refused with finance off, because the file holds everything |
| About: manual and licence | `renderReadme` | | | Resource: short reference. The manual describes screens, so the server gives in-app steps instead |

## What a person can change

84 Server Actions in the app. A gate, milestone or project is created without a baseline, and committed to one in a second step, because a baseline is permanent.

**Gates (14)**

| Action | Service | UI | Type | Tool |
|---|---|---|---|---|
| createGate | `createGate` | 1, 8 | C; P with a baseline | `save_gate`, then `preview_baseline`. **Done** |
| updateGate | `updateGate` | 1, 7, 8 | C | `save_gate`. **Done** |
| moveGateForecast | `moveGateForecast` | 1, 2 | C | `save_gate`. **Done** |
| commitGate | `commitGateBaseline` | 1, 3 | P | `preview_baseline`. **Done** |
| rebaselineGate | `rebaselineGate` | 1, 3 | P | `preview_baseline`. **Done** |
| addCriterion | `addGateCriterion` | 1 | P | `preview_gate_change`. **Done** |
| lockCriteria | `lockGateCriteria` | 1 | P | `preview_gate_change`. **Done** |
| recordDecision | `recordGateDecision`; the action requires a reason for a correction | 1, 4, 8 | P | `preview_gate_change`. **Done** |
| resolveCondition | `resolveGateCondition` | 5 | P | `preview_gate_change`. **Done** |
| setGateMilestones | `setGateMilestones` (replaces the full set) | 1, 7 | C | `save_gate`. **Done** |
| archiveGate | `archiveGate` | | C | `archive_item`. **Done** |
| unarchiveGate | `unarchiveGate` | | C | `archive_item`. **Done** |
| releaseAllocations | `releaseAllocations` | 6 | P | `preview_gate_change`. **Done** |
| addEvidence | `addEvidence` | 1 | C; P on a gate | `save_evidence`, or `preview_gate_change` on a gate. **Done** |

**Milestones (9)**

| Action | Service | UI | Type | Tool |
|---|---|---|---|---|
| createMilestone | `createMilestone` | 1, 8 | C; P with a baseline | `save_milestone`, then `preview_baseline`. **Done** |
| updateMilestone | `updateMilestone` | 1, 8 | C | `save_milestone`. **Done** |
| moveMilestoneForecast | `moveMilestoneForecast` | 1, 2 | C | `save_milestone`. **Done** |
| commitMilestone | `commitMilestoneBaseline` | 1, 3 | P | `preview_baseline`. **Done** |
| rebaselineMilestone | `rebaselineMilestone` | 1, 3 | P | `preview_baseline`. **Done** |
| setMilestoneStatus | `setMilestoneStatus` | 1 | C | `save_milestone`. **Done** |
| completeMilestone | `completeMilestone` | 1, 2 | C | `save_milestone`. **Done** |
| archiveMilestone | `archiveMilestone` | | C | `archive_item`. **Done** |
| unarchiveMilestone | `unarchiveMilestone` | | C | `archive_item`. **Done** |

**Objectives and shared work items (11)**

| Action | Service | UI | Type | Tool |
|---|---|---|---|---|
| createObjective | `createObjective` | 8 | C | `create_work_item`. **Done** |
| updateObjective | `saveObjective` (whole record) | 1, 8 | C | `edit_work_item`. **Done** |
| reviseObjective | `reviseObjective` | 1 | P | `preview_record`. **Done** |
| recordConfidence | `recordProgressSignal` | 1 | C | `record_progress`. **Done** |
| recordMeasurement | `recordMeasurement` | 1, 9 | C | `record_progress`. **Done** |
| addHypothesis | `createHypothesis` | 1 | C | `record_progress`. **Done** |
| setHypothesisStatus | `setHypothesisStatus` | 1 | C | `record_progress`. **Done** |
| linkProject | `linkProjectToObjective` | 1 | C | `link_items`. **Done** |
| unlinkProject | `unlinkProjectFromObjective` | 1 | C | `link_items`. **Done** |
| archiveWorkItem | `archiveWorkItem` | | C | `archive_item`. **Done** |
| unarchiveWorkItem | `unarchiveWorkItem` | | C | `archive_item`. **Done** |

**Projects (7)**

| Action | Service | UI | Type | Tool |
|---|---|---|---|---|
| createProject | `createProject` | 8 | C; P with a baseline | `create_work_item`, then `preview_baseline`. **Done** |
| updateProject | `saveProject` (whole record) | 1, 8 | C | `edit_work_item`. **Done** |
| commitProjectBaseline | `commitProjectBaseline` | 1, 3 | P | `preview_baseline`. **Done** |
| rebaselineProject | `rebaselineProject` | 1, 3 | P | `preview_baseline`. **Done** |
| recordHealth | `recordProgressSignal` | 1 | C | `record_progress`. **Done** |
| setRequirementPeriod | `setRequirementPeriod` | 8 | C | `set_capacity`. **Done** |
| setRequirement | `setRequirementFromToday` | 8 | C | `set_capacity`. **Done** |

**People (11)**

| Action | Service | UI | Type | Tool |
|---|---|---|---|---|
| createPerson | `createPerson` | | C | `save_person`. **Done** |
| updatePerson | `updatePerson` (whole record) | 1 | C | `save_person`. **Done** |
| addUnavailability | `addUnavailability` | 1 | C | `save_person`. **Done** |
| removeUnavailability | `removeUnavailability` (deletes) | 1 | P | `preview_plan_or_settings`. **Done** |
| archivePerson | `archivePerson` | | C | `archive_item`. **Done** |
| unarchivePerson | `unarchivePerson` | | C | `archive_item`. **Done** |
| recordActual | `recordActual` | 1 | C | `set_capacity`. **Done** |
| setAllocationPeriod | `setAllocationPeriod` | 8 | C | `set_capacity`. **Done** |
| setAllocation | `setAllocationFromToday` | 8 | C | `set_capacity`. **Done** |
| setCostRate £ | `setCostRate` | 1 | C | `save_cost`. **Done** |
| removeCostRate £ | `removeCostRate` (deletes) | 1 | P | `preview_cost_change`. **Done** |

**Scenarios (6)**

| Action | Service | UI | Type | Tool |
|---|---|---|---|---|
| createScenario | `createScenario` | | C | `save_scenario`. **Done** |
| addScenarioMove | `addScenarioMove` | 8 | C | `save_scenario`. **Done** |
| setScenarioPeriod | `setScenarioPeriod` | 8 | C | `save_scenario`. **Done** |
| removeScenarioRow | `removeScenarioRow` | | C | `save_scenario`. **Done** |
| promoteScenario | `promoteScenario` | 10 | P | `preview_plan_or_settings`. **Done** |
| discardScenario | `discardScenario` | | P | `preview_plan_or_settings`. **Done** |

**Risks, decisions and evidence (11)**

| Action | Service | UI | Type | Tool |
|---|---|---|---|---|
| addRepositoryEvidence | `addEvidence` | 1 | C; P on a gate | `save_evidence`, or `preview_gate_change` on a gate. **Done** |
| updateEvidence | `updateEvidence` | 1 | C | `save_evidence`. **Done** |
| linkEvidence | `linkEvidence` | 1 | P | `preview_record`. **Done** |
| archiveEvidence | `archiveEvidence` | | C | `archive_item`. **Done** |
| unarchiveEvidence | `unarchiveEvidence` | | C | `archive_item`. **Done** |
| createRisk | `createRisk` | 1, 8 | C | `save_risk`. **Done** |
| updateRisk | `updateRisk` (whole record) | 8, 10 | C | `save_risk`. **Done** |
| closeRisk | `closeRisk` | 10 | P | `preview_record`. **Done** |
| archiveRisk | `archiveRisk` | | C | `archive_item`. **Done** |
| unarchiveRisk | `unarchiveRisk` | | C | `archive_item`. **Done** |
| recordLogDecision | `recordDecision`; the action requires a reason for a correction | 4, 8 | P | `preview_record`. **Done** |

**Timeline and finance (8)**

| Action | Service | UI | Type | Tool |
|---|---|---|---|---|
| addDependency | `createDependency` | 1 | C | `link_items`. **Done** |
| removeDependency | `removeDependency` | | C | `link_items`. **Done** |
| moveOnTimeline | `refusalFor` (called only in the action), then the forecast services | | C | `edit_work_item`, `save_milestone`, `save_gate`. **Done** |
| createCostLine £ | `createCostLine` | 1 | C | `save_cost`. **Done** |
| updateCostLine £ | `updateCostLine` | 1 | C | `save_cost`. **Done** |
| archiveCostLine £ | `archiveCostLine` | 1 | C | `archive_item`. **Done** |
| unarchiveCostLine £ | `unarchiveCostLine` | 1 | C | `archive_item`. **Done** |
| setBudget £ | `setBudget` | 1, 10 | P | `preview_cost_change`. **Done** |

**Settings and trends (7)**

| Action | Service | UI | Type | Tool |
|---|---|---|---|---|
| savePreferences | `saveSettings` (whole record; currency and tolerance are £) | | P | `preview_plan_or_settings`; `preview_cost_change` for the currency and budget tolerance. **Done** |
| backupNow | `backupDatabase` (not through `runAction`) | | C | `workspace_action`. **Done** |
| restoreBackup | `restoreDatabase` | | n/a | **Not offered**, see below. `get_workspace` explains how |
| restoreUploadedFile | `restoreDatabase` | | n/a | **Not offered**, see below |
| importExportFile | `importIntoEmptyDatabase` | | n/a | **Not offered**, see below |
| takeSnapshotIfDue | `takeSnapshotIfDue` (not through `runAction`) | | C | Not a separate tool: the app runs it on opening. `workspace_action` takes a snapshot on request |
| takeSnapshot | `takeSnapshot` | 10 | C | `workspace_action`. **Done** |

14 + 9 + 11 + 7 + 11 + 6 + 11 + 8 + 7 = 84.

## What can't be offered

The fixes are set out in [app-changes.md](app-changes.md).

| Capability | Reason | Smallest fix |
|---|---|---|
| Restore a backup, restore an uploaded file, import | Ruled out by the brief: the app's lock works within one process | A cross-process lock in the app |
| Labelling a trend snapshot as AI | No history entry is written | An origin column on `trend_snapshot` |
| Protecting an AI change from a stale open form | The app saves whole forms without checking | A version field on edit forms |
| Refreshing an open page | The app reloads only on navigation | Refresh on window focus |
| Dragging, column layout, theme | Display only; the underlying moves are covered | None needed |
