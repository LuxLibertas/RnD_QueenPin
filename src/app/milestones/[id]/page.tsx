import Link from "next/link";
import { notFound } from "next/navigation";
import { CommitPanel, CompleteMilestonePanel, EditMilestonePanel, MilestoneStatusPanel, MoveForecastPanel, RebaselinePanel } from "@/app/_panels/event-panels";
import { AddEvidencePanel, ArchivePanel } from "@/app/_panels/shared-panels";
import { AddDependencyPanel } from "@/app/_panels/dependency-panels";
import { archiveMilestoneAction, unarchiveMilestoneAction } from "@/app/milestones/actions";
import { removeDependencyAction } from "@/app/timeline/actions";
import { waitingReasons } from "@/domain/attention";
import { analyseDependencies, knockOnFor } from "@/domain/dependencies";
import { localCalendarDate } from "@/domain/calendar-date";
import { daysLate, isOverdue, varianceDays } from "@/domain/milestone-status";
import { getConnection } from "@/server/db/client";
import { getMilestoneDetail, listDependencyTargets, listPeopleOptions } from "@/server/queries/details";
import { getPortfolioSnapshot } from "@/server/queries/portfolio";
import { Badge } from "@/ui/Badge";
import { ArchivedNotice, Card, ChangeHistory, DependenciesCard, DetailHeader, EvidenceCard, LastUpdated, Prose, RebaselineCard, workItemHref } from "@/ui/detail/parts";
import styles from "@/ui/detail/detail.module.css";
import { ActionButton } from "@/ui/forms/ActionButton";
import { formatDate, pluralise } from "@/ui/format";
import { EventMark } from "@/ui/Marks";
import { MilestoneStatusBadge } from "@/ui/progress-badges";

export default async function MilestonePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db } = getConnection();
  const milestone = getMilestoneDetail(db, id);
  if (!milestone) notFound();

  const today = localCalendarDate(new Date());
  const people = listPeopleOptions(db);
  const isActive = !milestone.isArchived;
  const overdue = isOverdue(milestone, today);
  const late = daysLate(milestone, today);
  const variance = varianceDays(milestone);
  const isOpen = milestone.status !== "completed";

  return (
    <>
      <DetailHeader
        crumb={
          milestone.parent ? (
            <>
              <Link href="/milestones-gates">Milestones &amp; Gates</Link> / <Link href={workItemHref(milestone.parent)}>{milestone.parent.name}</Link>
            </>
          ) : (
            <Link href="/milestones-gates">Milestones &amp; Gates</Link>
          )
        }
        title={milestone.name}
        mark={<EventMark kind="milestone" />}
        tags={
          <>
            <MilestoneStatusBadge status={milestone.status} />
            {overdue ? <Badge tone="danger">Overdue</Badge> : null}
            {!overdue && late > 0 ? <Badge tone="warn">{pluralise(late, "day")} late</Badge> : null}
            {milestone.isCritical ? <Badge tone="warn">Critical</Badge> : null}
            <LastUpdated changes={milestone.changes} today={today} />
          </>
        }
        actions={
          isActive ? (
            <>
              {isOpen ? <MoveForecastPanel id={id} revision={milestone.revision} current={milestone.forecastDate} kind="milestone" /> : null}
              {isOpen ? <CompleteMilestonePanel id={id} today={today} /> : null}
              <MilestoneStatusPanel milestone={milestone} />
              {milestone.baselineDate === null ? <CommitPanel id={id} revision={milestone.revision} kind="milestone" suggested={milestone.forecastDate} /> : <RebaselinePanel id={id} kind="milestone" />}
              <EditMilestonePanel milestone={milestone} people={people} />
              <ArchivePanel noun="milestone" id={id} action={archiveMilestoneAction} />
            </>
          ) : null
        }
      />
      {milestone.archivedAt ? (
        <ArchivedNotice archivedAt={milestone.archivedAt}>
          <ActionButton label="Bring back" action={unarchiveMilestoneAction} values={{ id }} />
        </ArchivedNotice>
      ) : null}

      <div className={styles.columns}>
        <div className={styles.stack}>
          <Card title="Dates">
            <dl className={styles.facts}>
              <div>
                <dt>Baseline</dt>
                <dd>{milestone.baselineDate ? formatDate(milestone.baselineDate) : "Not committed yet"}</dd>
              </div>
              <div>
                <dt>Forecast</dt>
                <dd>{formatDate(milestone.forecastDate)}</dd>
              </div>
              <div>
                <dt>Actual</dt>
                <dd>{milestone.actualDate ? formatDate(milestone.actualDate) : "Not yet"}</dd>
              </div>
              <div>
                <dt>Variance against baseline</dt>
                <dd>{variance === null ? "Not committed yet" : variance === 0 ? "None" : variance > 0 ? `${pluralise(variance, "day")} later` : `${pluralise(-variance, "day")} earlier`}</dd>
              </div>
            </dl>
          </Card>
          {milestone.description ? (
            <Card title="Description">
              <Prose label="" text={milestone.description} />
            </Card>
          ) : null}
          <RebaselineCard rebaselines={milestone.rebaselines} />
          <EvidenceCard evidence={milestone.evidence} actions={isActive ? <AddEvidencePanel targetKind="milestoneId" targetId={id} today={today} /> : null} />
        </div>
        <div className={styles.stack}>
          <Card title="Ownership">
            <dl className={styles.facts}>
              <div>
                <dt>Owner</dt>
                <dd>{milestone.ownerId ? <Link href={`/people/${milestone.ownerId}`}>{milestone.ownerName}</Link> : "No owner"}</dd>
              </div>
              <div>
                <dt>Belongs to</dt>
                <dd>{milestone.parent ? <Link href={workItemHref(milestone.parent)}>{milestone.parent.name}</Link> : "Unknown"}</dd>
              </div>
            </dl>
          </Card>
          <Card title="Linked gates">
            {milestone.gates.length === 0 ? (
              <p className={styles.empty}>Not linked to a gate.</p>
            ) : (
              <ul className={styles.list}>
                {milestone.gates.map((gate) => (
                  <li key={gate.id} className={styles.badgeRow}>
                    <EventMark kind="gate" />
                    <Link href={`/gates/${gate.id}`}>{gate.name}</Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <DependenciesCard
            dependencies={milestone.dependencies}
            warnings={waitingReasons(knockOnFor(analyseDependencies(getPortfolioSnapshot(db), today), { kind: "milestone", id }))}
            removeAction={isActive ? removeDependencyAction : undefined}
            actions={isActive ? <AddDependencyPanel self={`milestone:${id}`} targets={listDependencyTargets(db)} /> : null}
          />
          <ChangeHistory changes={milestone.changes} />
        </div>
      </div>
    </>
  );
}
