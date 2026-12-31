import Link from "next/link";
import { notFound } from "next/navigation";
import { ConfidencePanel, EditObjectivePanel, HypothesisPanel, HypothesisStatusPanel, LinkProjectPanel, MeasurementPanel, ReviseObjectivePanel } from "@/app/_panels/objective-panels";
import { NewGatePanel, NewMilestonePanel } from "@/app/_panels/event-panels";
import { AddEvidencePanel, ArchivePanel } from "@/app/_panels/shared-panels";
import { archiveWorkItemAction, unarchiveWorkItemAction, unlinkProjectAction } from "@/app/objectives/actions";
import { WorkItemCostsTab } from "@/app/_finance/WorkItemCostsTab";
import { removeDependencyAction } from "@/app/timeline/actions";
import { parsePeriodSize } from "@/app/timeline/href";
import { localCalendarDate } from "@/domain/calendar-date";
import { buildTimelineRows } from "@/domain/timeline";
import { objectiveProgress, type CriterionProgress } from "@/domain/objective-progress";
import type { ConfidenceRating, HypothesisStatus } from "@/domain/vocabulary";
import { diffHistory, type VersionDiff } from "@/domain/version-diff";
import { getConnection } from "@/server/db/client";
import { getObjectiveDetail, listPeopleOptions, listWorkItemRefs } from "@/server/queries/details";
import { getPortfolioSnapshot, loadCurrentCriteria } from "@/server/queries/portfolio";
import { getSettings } from "@/server/queries/settings";
import { Badge } from "@/ui/Badge";
import { ArchivedNotice, Card, ChangeHistory, DecisionsCard, DependenciesCard, DetailHeader, EvidenceCard, GateTable, MilestoneTable, Prose, RisksCard, TeamCard, workItemHref } from "@/ui/detail/parts";
import styles from "@/ui/detail/detail.module.css";
import { VersionChanges } from "@/ui/detail/VersionChanges";
import { FilterTabs } from "@/ui/FilterTabs";
import { ActionButton } from "@/ui/forms/ActionButton";
import { formatDate, formatDateTime, formatMeasure } from "@/ui/format";
import { HYPOTHESIS_LABELS, IMPORTANCE_LABELS, PRIORITY_LABELS } from "@/ui/labels";
import { WorkTypeMark } from "@/ui/Marks";
import { ConfidenceBadge, StatusBadge } from "@/ui/progress-badges";

const TREND_TEXT: Readonly<Record<NonNullable<CriterionProgress["trend"]>, string>> = {
  towards: "Moving towards target",
  away: "Moving away from target",
  flat: "No change",
};

const HYPOTHESIS_TONES: Readonly<Record<HypothesisStatus, "ok" | "info" | "danger" | "neutral">> = { open: "info", supported: "ok", refuted: "danger", abandoned: "neutral" };

export default async function ObjectivePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const query = await searchParams;
  const tab = query.tab === "costs" ? "costs" : "overview";
  const { db } = getConnection();
  const detail = getObjectiveDetail(db, id);
  if (!detail) notFound();

  const settings = getSettings(db);
  const today = localCalendarDate(new Date());
  const people = listPeopleOptions(db);
  const progress = objectiveProgress(loadCurrentCriteria(db)[id] ?? []);
  const current = detail.versions.at(-1);
  const diffs = new Map(diffHistory(detail.versions).map((diff) => [diff.toVersion, diff]));
  const capacity = { unit: settings.capacityDisplay, standardHoursPerWeek: settings.standardHoursPerWeek };
  const unlinkedProjects = listWorkItemRefs(db, "project").filter((project) => !detail.projects.some((linked) => linked.id === project.id));
  const isActive = !detail.ref.isArchived;

  return (
    <>
      <DetailHeader
        crumb={<Link href="/objectives">Objectives</Link>}
        title={detail.ref.name}
        mark={<WorkTypeMark kind="objective" />}
        tags={
          <>
            <StatusBadge status={detail.ref.status} />
            <span className={styles.muted}>{PRIORITY_LABELS[detail.priority]} priority</span>
            <span className={styles.muted}>{IMPORTANCE_LABELS[detail.strategicImportance]} importance</span>
            {detail.isCritical ? <Badge tone="warn">Critical</Badge> : null}
            {progress.anyTargetMoved ? <Badge tone="warn">Target moved</Badge> : null}
          </>
        }
        actions={
          isActive ? (
            <>
              <ConfidencePanel id={id} today={today} />
              <ReviseObjectivePanel id={id} revision={detail.versionRevision} current={current} />
              <EditObjectivePanel detail={detail} people={people} />
              <ArchivePanel noun="objective" id={id} action={archiveWorkItemAction} />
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
        <FilterTabs
          label="Objective sections"
          tabs={[
            { label: "Overview", href: `/objectives/${id}`, isCurrent: tab === "overview" },
            { label: "Costs", href: `/objectives/${id}?tab=costs`, isCurrent: tab === "costs" },
          ]}
        />
      </div>

      {tab === "costs" ? (
        <WorkItemCostsTab
          db={db}
          workItemId={id}
          basePath={`/objectives/${id}`}
          periodSize={parsePeriodSize(typeof query.period === "string" ? query.period : undefined)}
          today={today}
          settings={settings}
          timelineRow={buildTimelineRows(getPortfolioSnapshot(db), today).find((row) => row.id === id) ?? null}
          canEdit={isActive}
        />
      ) : (
        <div className={styles.columns}>
          <div className={styles.stack}>
            <Card title={current ? `Substance (version ${current.versionNo})` : "Substance"}>
              <Prose label="Description" text={current?.description ?? ""} />
              <Prose label="Rationale" text={current?.rationale ?? ""} />
              <Prose label="Target outcome" text={current?.targetOutcome ?? ""} />
              {current && !current.description && !current.rationale && !current.targetOutcome ? <p className={styles.empty}>Nothing recorded yet. Use Revise to add it.</p> : null}
            </Card>

            <Card title="Progress against success criteria" actions={isActive && progress.criteria.length > 0 ? <MeasurementPanel id={id} criteria={progress.criteria} today={today} /> : null}>
              {progress.criteria.length === 0 ? (
                <p className={styles.empty}>No success criteria yet. Use Revise to add them. Until then, the confidence rating is the progress signal.</p>
              ) : (
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <caption className={styles.visuallyHidden}>Success criteria and their latest values</caption>
                    <thead>
                      <tr>
                        <th scope="col">Criterion</th>
                        <th scope="col">Baseline</th>
                        <th scope="col">Current</th>
                        <th scope="col">Target</th>
                        <th scope="col">Trend</th>
                      </tr>
                    </thead>
                    <tbody>
                      {progress.criteria.map((criterion) => (
                        <tr key={criterion.id}>
                          <th scope="row">
                            {criterion.metric} {criterion.targetMoved ? <Badge tone="warn">Target moved</Badge> : null}
                          </th>
                          <td className={styles.nowrap}>{criterion.baselineValue === null ? "None" : formatMeasure(criterion.baselineValue, criterion.unit)}</td>
                          <td className={styles.nowrap}>
                            {formatMeasure(criterion.currentValue, criterion.unit)}
                            {criterion.measuredOn ? <div className={`${styles.muted} ${styles.small}`}>{formatDate(criterion.measuredOn)}</div> : null}
                          </td>
                          <td className={styles.nowrap}>{criterion.targetValue === null ? "None" : formatMeasure(criterion.targetValue, criterion.unit)}</td>
                          <td>
                            {criterion.trend ? TREND_TEXT[criterion.trend] : <span className={styles.muted}>Not enough values</span>}
                            {criterion.history.length > 1 ? <div className={`${styles.muted} ${styles.small}`}>{criterion.history.map((row) => row.value).join(", ")}</div> : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <Card title="Hypotheses and approaches" actions={isActive ? <HypothesisPanel id={id} projects={detail.projects} /> : null}>
              {detail.hypotheses.length === 0 ? (
                <p className={styles.empty}>No hypotheses yet. Add a line of attack on this objective.</p>
              ) : (
                <ul className={styles.list}>
                  {detail.hypotheses.map((hypothesis) => (
                    <li key={hypothesis.id} className={styles.listItem}>
                      <div className={styles.listTitle}>
                        <Badge tone={HYPOTHESIS_TONES[hypothesis.status]}>{HYPOTHESIS_LABELS[hypothesis.status]}</Badge>
                        <span>{hypothesis.statement}</span>
                      </div>
                      {hypothesis.statusReason ? <div className={`${styles.muted} ${styles.small}`}>{hypothesis.statusReason}</div> : null}
                      <div className={`${styles.muted} ${styles.small}`}>
                        {hypothesis.gates.map((gate) => (
                          <span key={gate.id}>
                            Tested at <Link href={`/gates/${gate.id}`}>{gate.name}</Link>.{" "}
                          </span>
                        ))}
                        {hypothesis.projects.map((project) => (
                          <span key={project.id}>
                            Tested by <Link href={`/projects/${project.id}`}>{project.name}</Link>.{" "}
                          </span>
                        ))}
                      </div>
                      {isActive ? (
                        <>
                          <HypothesisStatusPanel hypothesisId={hypothesis.id} revision={hypothesis.revision} statement={hypothesis.statement} status={hypothesis.status} />
                          <AddEvidencePanel targetKind="hypothesisId" targetId={hypothesis.id} today={today} variant="quiet" note={hypothesis.statement} />
                        </>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="Milestones" actions={isActive ? <NewMilestonePanel workItemId={id} people={people} /> : null}>
              {detail.milestones.length === 0 ? <p className={styles.empty}>No milestones directly on this objective.</p> : <MilestoneTable rows={detail.milestones} today={today} />}
            </Card>

            <Card title="Decision gates" actions={isActive ? <NewGatePanel workItemId={id} people={people} hypotheses={detail.hypotheses} /> : null}>
              {detail.gates.length === 0 ? <p className={styles.empty}>No gates directly on this objective.</p> : <GateTable rows={detail.gates.map((row) => ({ ...row, ownerName: row.decisionOwnerName }))} today={today} />}
            </Card>

            <EvidenceCard evidence={detail.evidence} currentVersionNo={current?.versionNo} actions={isActive ? <AddEvidencePanel targetKind="workItemId" targetId={id} today={today} /> : null} />
            <DecisionsCard decisions={detail.decisions} />
            <RisksCard risks={detail.risks} today={today} />
          </div>

          <div className={styles.stack}>
            <Card title="Overview">
              <dl className={styles.facts}>
                <div>
                  <dt>Owner</dt>
                  <dd>{detail.ownerId ? <Link href={`/people/${detail.ownerId}`}>{detail.ownerName}</Link> : "No owner"}</dd>
                </div>
                <div>
                  <dt>Target date</dt>
                  <dd>{formatDate(detail.targetDate)}</dd>
                </div>
                <div>
                  <dt>Review date</dt>
                  <dd>{formatDate(detail.reviewDate)}</dd>
                </div>
              </dl>
            </Card>

            <Card title="Confidence over time">
              {detail.signals.length === 0 ? (
                <p className={styles.empty}>No confidence rating yet.</p>
              ) : (
                <ul className={styles.list}>
                  {detail.signals.map((signal) => (
                    <li key={signal.id}>
                      <ConfidenceBadge rating={signal.rating as ConfidenceRating} /> <span className={`${styles.muted} ${styles.small}`}>{formatDate(signal.signalOn)}</span>
                      <div className={styles.small}>{signal.note}</div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card title="Projects serving this" actions={isActive && unlinkedProjects.length > 0 ? <LinkProjectPanel objectiveId={id} projects={unlinkedProjects} /> : null}>
              {detail.projects.length === 0 ? (
                <p className={styles.empty}>No projects. An objective can stand alone.</p>
              ) : (
                <ul className={styles.list}>
                  {detail.projects.map((project) => (
                    <li key={project.id} className={styles.badgeRow}>
                      <WorkTypeMark kind="project" />
                      <Link href={workItemHref(project)}>{project.name}</Link>
                      {project.isArchived ? <Badge tone="neutral">Archived</Badge> : null}
                      {isActive ? <ActionButton label="Unlink" variant="quiet" action={unlinkProjectAction} values={{ projectId: project.id, objectiveId: id }} /> : null}
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <TeamCard allocations={detail.allocations} today={today} capacity={capacity} actions={<Link href="/people/allocations">Edit allocations</Link>} />
            <DependenciesCard dependencies={detail.dependencies} removeAction={isActive ? removeDependencyAction : undefined} />

            <Card title="Version history">
              <ol className={styles.history}>
                {[...detail.versions].reverse().map((version) => (
                  <li key={version.id} id={`version-${version.versionNo}`} className={styles.versionItem}>
                    <strong>Version {version.versionNo}</strong> <span className={`${styles.muted} ${styles.small}`}>{formatDateTime(version.createdAt)}</span>
                    {version.reason ? <div>{version.reason}</div> : null}
                    {diffs.has(version.versionNo) ? <VersionChanges diff={diffs.get(version.versionNo) as VersionDiff} /> : null}
                    <details className={styles.small}>
                      <summary>What it said</summary>
                      <Prose label="Target outcome" text={version.targetOutcome} />
                      <ul>
                        {version.criteria.map((criterion) => (
                          <li key={criterion.criterionId}>
                            {criterion.metric}
                            {criterion.targetValue !== null ? `: target ${formatMeasure(criterion.targetValue, criterion.unit)}` : ""}
                          </li>
                        ))}
                      </ul>
                    </details>
                  </li>
                ))}
              </ol>
            </Card>

            <ChangeHistory changes={detail.changes} />
          </div>
        </div>
      )}
    </>
  );
}
