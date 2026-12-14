import Link from "next/link";
import { notFound } from "next/navigation";
import { NewGatePanel, NewMilestonePanel } from "@/app/_panels/event-panels";
import { capacityUnitLabel } from "@/app/_panels/person-panels";
import { EditProjectPanel, HealthPanel, LinkObjectivePanel, ProjectBaselinePanel, RequirementPanel } from "@/app/_panels/project-panels";
import { AddEvidencePanel, ArchivePanel } from "@/app/_panels/shared-panels";
import { archiveWorkItemAction, unarchiveWorkItemAction, unlinkProjectAction } from "@/app/objectives/actions";
import { AddDependencyPanel } from "@/app/_panels/dependency-panels";
import { removeDependencyAction } from "@/app/timeline/actions";
import { parsePeriodSize } from "@/app/timeline/href";
import { WorkItemCostsTab } from "@/app/_finance/WorkItemCostsTab";
import { TimelineChart } from "@/app/timeline/TimelineChart";
import { waitingReasons } from "@/domain/attention";
import { analyseDependencies, knockOnFor } from "@/domain/dependencies";
import { localCalendarDate } from "@/domain/calendar-date";
import { openEvents } from "@/domain/next-event";
import { workItemResources } from "@/domain/resource-summary";
import { schedulePosition } from "@/domain/schedule-position";
import { buildTimelineRows } from "@/domain/timeline";
import { nextDaysWindow } from "@/domain/utilisation";
import type { HealthRating } from "@/domain/vocabulary";
import { getConnection } from "@/server/db/client";
import { getProjectDetail, listDependencyTargets, listPeopleOptions, listWorkItemRefs } from "@/server/queries/details";
import { getPortfolioSnapshot } from "@/server/queries/portfolio";
import { getSettings } from "@/server/queries/settings";
import { Badge } from "@/ui/Badge";
import { ArchivedNotice, Card, ChangeHistory, DecisionsCard, DependenciesCard, DetailHeader, EvidenceCard, GateTable, MilestoneTable, Prose, RebaselineCard, RisksCard, TeamCard, workItemHref } from "@/ui/detail/parts";
import styles from "@/ui/detail/detail.module.css";
import { FilterTabs } from "@/ui/FilterTabs";
import { ActionButton } from "@/ui/forms/ActionButton";
import { formatCapacity, formatCapacityAgainst, formatDate, pluralise } from "@/ui/format";
import { HYPOTHESIS_LABELS, IMPORTANCE_LABELS, PRIORITY_LABELS } from "@/ui/labels";
import { EventMark, WorkTypeMark } from "@/ui/Marks";
import { HealthBadge, StatusBadge } from "@/ui/progress-badges";

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "timeline", label: "Timeline" },
  { key: "milestones-gates", label: "Milestones & Gates" },
  { key: "team", label: "Team & Resources" },
  { key: "costs", label: "Costs" },
  { key: "risks", label: "Risks" },
  { key: "evidence", label: "Evidence & Decisions" },
] as const;

type Tab = (typeof TABS)[number]["key"];

function parseTab(value: string | string[] | undefined): Tab {
  return TABS.find((tab) => tab.key === value)?.key ?? "overview";
}

function slipText(days: number): string {
  if (days === 0) return "On schedule";
  return days > 0 ? `${pluralise(days, "day")} behind` : `${pluralise(-days, "day")} ahead`;
}

export default async function ProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const query = await searchParams;
  const tab = parseTab(query.tab);
  const { db } = getConnection();
  const detail = getProjectDetail(db, id);
  if (!detail) notFound();

  const settings = getSettings(db);
  const today = localCalendarDate(new Date());
  const people = listPeopleOptions(db);
  const capacity = { unit: settings.capacityDisplay, standardHoursPerWeek: settings.standardHoursPerWeek };
  const isActive = !detail.ref.isArchived;
  const snapshot = getPortfolioSnapshot(db);

  const activeMilestones = detail.milestones.filter((row) => !row.isArchived);
  const activeGates = detail.gates.filter((row) => !row.isArchived);
  const schedule = schedulePosition(detail, activeMilestones, today);
  const next = openEvents(activeMilestones, activeGates, today)[0] ?? null;
  const health = detail.signals[0] ?? null;
  const resources = workItemResources(
    detail.allocations.map((row) => ({ personId: row.personId, start: row.startDate, end: row.endDate, mfte: row.mfte })),
    detail.requiredMfteRows.map((row) => ({ start: row.startDate, end: row.endDate, mfte: row.mfte, skillId: row.skillName })),
    nextDaysWindow(today, settings.utilisationWindowDays),
  );
  const unlinkedObjectives = listWorkItemRefs(db, "objective").filter((objective) => !detail.objectives.some((linked) => linked.id === objective.id));
  const timelineRow = buildTimelineRows(snapshot, today).filter((row) => row.id === id);

  return (
    <>
      <DetailHeader
        crumb={<Link href="/projects">Projects</Link>}
        title={detail.ref.name}
        mark={<WorkTypeMark kind="project" />}
        tags={
          <>
            <StatusBadge status={detail.ref.status} />
            {health ? <HealthBadge rating={health.rating as HealthRating} /> : null}
            <span className={styles.muted}>{PRIORITY_LABELS[detail.priority]} priority</span>
            <span className={styles.muted}>{IMPORTANCE_LABELS[detail.strategicImportance]} importance</span>
            {detail.isCritical ? <Badge tone="warn">Critical</Badge> : null}
          </>
        }
        actions={
          isActive ? (
            <>
              <HealthPanel id={id} today={today} />
              <ProjectBaselinePanel detail={detail} />
              <EditProjectPanel detail={detail} people={people} />
              <ArchivePanel noun="project" id={id} action={archiveWorkItemAction} />
            </>
          ) : null
        }
      />
      {detail.archivedAt ? (
        <ArchivedNotice archivedAt={detail.archivedAt}>
          <ActionButton label="Bring back" action={unarchiveWorkItemAction} values={{ id }} />
        </ArchivedNotice>
      ) : null}

      <div className={styles.tabs}>
        <FilterTabs label="Project sections" tabs={TABS.map((item) => ({ label: item.label, href: item.key === "overview" ? `/projects/${id}` : `/projects/${id}?tab=${item.key}`, isCurrent: tab === item.key }))} />
      </div>

      {tab === "overview" ? (
        <div className={styles.columns}>
          <div className={styles.stack}>
            <Card title="Where it stands">
              <dl className={styles.facts}>
                <div>
                  <dt>Health</dt>
                  <dd>
                    {health ? (
                      <>
                        <HealthBadge rating={health.rating as HealthRating} /> {health.note} <span className={`${styles.muted} ${styles.small}`}>({formatDate(health.signalOn)})</span>
                      </>
                    ) : (
                      "Not set"
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Schedule</dt>
                  <dd>
                    {schedule.basis === "not_set" ? "No schedule set" : slipText(schedule.slipDays)}
                    {schedule.basis === "critical_milestones" ? <span className={`${styles.muted} ${styles.small}`}> (worst of {pluralise(schedule.milestoneCount, "unfinished critical milestone")})</span> : null}
                    {schedule.basis === "end_date" ? <span className={`${styles.muted} ${styles.small}`}> (forecast against baseline completion)</span> : null}
                  </dd>
                </div>
                <div>
                  <dt>Next</dt>
                  <dd>
                    {next ? (
                      <span className={styles.badgeRow}>
                        <EventMark kind={next.kind} />
                        <Link href={next.kind === "gate" ? `/gates/${next.id}` : `/milestones/${next.id}`}>{next.name}</Link>
                        <span className={styles.muted}>{formatDate(next.date)}</span>
                        {next.isOverdue ? <Badge tone="danger">Overdue</Badge> : null}
                      </span>
                    ) : (
                      "Nothing scheduled"
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Resources, next {settings.utilisationWindowDays} days</dt>
                  <dd>
                    {resources.requiredMfte === null
                      ? `${formatCapacity(resources.allocatedMfte, capacity.unit, capacity.standardHoursPerWeek)} allocated, no requirement set`
                      : formatCapacityAgainst(resources.allocatedMfte, resources.requiredMfte, capacity.unit, capacity.standardHoursPerWeek)}{" "}
                    <span className={styles.muted}>across {pluralise(resources.peopleCount, "person", "people")}</span> {resources.isUnderResourced ? <Badge tone="warn">Under-resourced</Badge> : null}
                  </dd>
                </div>
              </dl>
            </Card>

            <Card title="Scope">
              <Prose label="Description" text={detail.description} />
              <Prose label="Deliverables" text={detail.deliverables} />
              {!detail.description && !detail.deliverables ? <p className={styles.empty}>Nothing recorded yet. Use Edit to add it.</p> : null}
            </Card>

            <Card title="Dates">
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <caption className={styles.visuallyHidden}>Baseline, forecast and actual dates</caption>
                  <thead>
                    <tr>
                      <th scope="col">
                        <span className={styles.visuallyHidden}>Date</span>
                      </th>
                      <th scope="col">Baseline</th>
                      <th scope="col">Forecast</th>
                      <th scope="col">Actual</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row">Start</th>
                      <td className={styles.nowrap}>{formatDate(detail.baselineStartDate)}</td>
                      <td className={styles.nowrap}>{formatDate(detail.forecastStartDate)}</td>
                      <td className={styles.nowrap}>{detail.actualStartDate ? formatDate(detail.actualStartDate) : "Not yet"}</td>
                    </tr>
                    <tr>
                      <th scope="row">Completion</th>
                      <td className={styles.nowrap}>{formatDate(detail.baselineEndDate)}</td>
                      <td className={styles.nowrap}>{formatDate(detail.forecastEndDate)}</td>
                      <td className={styles.nowrap}>{detail.actualEndDate ? formatDate(detail.actualEndDate) : "Not yet"}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </Card>
            <RebaselineCard rebaselines={detail.rebaselines} />
          </div>

          <div className={styles.stack}>
            <Card title="Ownership">
              <dl className={styles.facts}>
                <div>
                  <dt>Owner</dt>
                  <dd>{detail.ownerId ? <Link href={`/people/${detail.ownerId}`}>{detail.ownerName}</Link> : "No owner"}</dd>
                </div>
              </dl>
            </Card>
            <Card title="Objectives it serves" actions={isActive && unlinkedObjectives.length > 0 ? <LinkObjectivePanel projectId={id} objectives={unlinkedObjectives} /> : null}>
              {detail.objectives.length === 0 ? (
                <p className={styles.empty}>Not linked to an objective yet.</p>
              ) : (
                <ul className={styles.list}>
                  {detail.objectives.map((objective) => (
                    <li key={objective.id} className={styles.badgeRow}>
                      <WorkTypeMark kind="objective" />
                      <Link href={workItemHref(objective)}>{objective.name}</Link>
                      {objective.isArchived ? <Badge tone="neutral">Archived</Badge> : null}
                      {isActive ? <ActionButton label="Unlink" variant="quiet" action={unlinkProjectAction} values={{ projectId: id, objectiveId: objective.id }} /> : null}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            {detail.hypotheses.length > 0 ? (
              <Card title="Hypotheses it tests">
                <ul className={styles.list}>
                  {detail.hypotheses.map((hypothesis) => (
                    <li key={hypothesis.id}>
                      <Link href={`/objectives/${hypothesis.objectiveId}`}>{hypothesis.statement}</Link> <span className={styles.muted}>({HYPOTHESIS_LABELS[hypothesis.status]})</span>
                    </li>
                  ))}
                </ul>
              </Card>
            ) : null}
            <Card title="Health over time">
              {detail.signals.length === 0 ? (
                <p className={styles.empty}>No health rating yet.</p>
              ) : (
                <ul className={styles.list}>
                  {detail.signals.map((signal) => (
                    <li key={signal.id}>
                      <HealthBadge rating={signal.rating as HealthRating} /> <span className={`${styles.muted} ${styles.small}`}>{formatDate(signal.signalOn)}</span>
                      <div className={styles.small}>{signal.note}</div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <ChangeHistory changes={detail.changes} />
          </div>
        </div>
      ) : null}

      {tab === "timeline" ? (
        timelineRow.length > 0 ? (
          <TimelineChart rows={timelineRow} hotspots={[]} today={today} initiallyExpanded />
        ) : (
          <p className={styles.empty}>This project isn&apos;t current work, so it isn&apos;t on the timeline. Its milestones and gates are on the Milestones &amp; Gates tab.</p>
        )
      ) : null}

      {tab === "costs" ? (
        <WorkItemCostsTab
          db={db}
          workItemId={id}
          basePath={`/projects/${id}`}
          periodSize={parsePeriodSize(typeof query.period === "string" ? query.period : undefined)}
          today={today}
          settings={settings}
          timelineRow={timelineRow[0] ?? null}
          canEdit={isActive}
        />
      ) : null}

      {tab === "milestones-gates" ? (
        <div className={styles.stack}>
          <Card title="Milestones" actions={isActive ? <NewMilestonePanel workItemId={id} people={people} /> : null}>
            {detail.milestones.length === 0 ? <p className={styles.empty}>No milestones yet.</p> : <MilestoneTable rows={detail.milestones} today={today} />}
          </Card>
          <Card title="Decision gates" actions={isActive ? <NewGatePanel workItemId={id} people={people} /> : null}>
            {detail.gates.length === 0 ? <p className={styles.empty}>No gates yet.</p> : <GateTable rows={detail.gates.map((row) => ({ ...row, ownerName: row.decisionOwnerName }))} today={today} />}
          </Card>
          <DependenciesCard
            dependencies={detail.dependencies}
            warnings={waitingReasons(knockOnFor(analyseDependencies(snapshot, today), { kind: "workItem", id }))}
            removeAction={isActive ? removeDependencyAction : undefined}
            actions={isActive ? <AddDependencyPanel self={`workItem:${id}`} targets={listDependencyTargets(db)} /> : null}
          />
        </div>
      ) : null}

      {tab === "team" ? (
        <div className={styles.columns}>
          <TeamCard allocations={detail.allocations} today={today} capacity={capacity} actions={<Link href="/people/allocations">Edit allocations</Link>} />
          <Card title="Requirement" actions={isActive ? <RequirementPanel id={id} unitLabel={capacityUnitLabel(settings.capacityDisplay)} /> : null}>
            {detail.requiredMfteRows.length === 0 ? (
              <p className={styles.empty}>No requirement set, so this can&apos;t be flagged as under-resourced.</p>
            ) : (
              <ul className={styles.list}>
                {detail.requiredMfteRows.map((row, index) => (
                  <li key={`${row.startDate}-${row.skillName}-${index}`}>
                    {formatCapacity(row.mfte, capacity.unit, capacity.standardHoursPerWeek)}
                    {row.skillName ? ` of ${row.skillName}` : ""}
                    <div className={`${styles.muted} ${styles.small}`}>
                      From {formatDate(row.startDate)}
                      {row.endDate ? ` to ${formatDate(row.endDate)}` : ""}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      ) : null}

      {tab === "risks" ? <RisksCard risks={detail.risks} today={today} /> : null}

      {tab === "evidence" ? (
        <div className={styles.stack}>
          <EvidenceCard evidence={detail.evidence} actions={isActive ? <AddEvidencePanel targetKind="workItemId" targetId={id} today={today} /> : null} />
          <DecisionsCard decisions={detail.decisions} />
        </div>
      ) : null}
    </>
  );
}
