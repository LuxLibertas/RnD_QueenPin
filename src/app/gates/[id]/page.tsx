import Link from "next/link";
import { notFound } from "next/navigation";
import { AddCriterionPanel, CommitPanel, CorrectDecisionPanel, EditGatePanel, LinkMilestonesPanel, LockCriteriaPanel, MoveForecastPanel, RebaselinePanel, RecordDecisionPanel, ResolveConditionPanel } from "@/app/_panels/event-panels";
import { HypothesisStatusPanel } from "@/app/_panels/objective-panels";
import { AddEvidencePanel, ArchivePanel } from "@/app/_panels/shared-panels";
import { archiveGateAction, releaseAllocationsAction, unarchiveGateAction } from "@/app/gates/actions";
import { archiveWorkItemAction } from "@/app/objectives/actions";
import { localCalendarDate } from "@/domain/calendar-date";
import { gateState, latestDecision, openConditions } from "@/domain/gate-status";
import { getConnection } from "@/server/db/client";
import { getGateDetail, listPeopleOptions } from "@/server/queries/details";
import { Badge } from "@/ui/Badge";
import { ArchivedNotice, Card, ChangeHistory, DetailHeader, EvidenceCard, LastUpdated, Prose, RebaselineCard, workItemHref } from "@/ui/detail/parts";
import styles from "@/ui/detail/detail.module.css";
import { ActionButton } from "@/ui/forms/ActionButton";
import { formatDate, formatDateTime, pluralise } from "@/ui/format";
import { HYPOTHESIS_LABELS, OUTCOME_LABELS } from "@/ui/labels";
import { EventMark } from "@/ui/Marks";
import { OutcomeBadge } from "@/ui/progress-badges";

export default async function GatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db } = getConnection();
  const today = localCalendarDate(new Date());
  const gate = getGateDetail(db, id, today);
  if (!gate) notFound();

  const people = listPeopleOptions(db);
  const isActive = !gate.isArchived;
  const state = gateState(gate, today);
  const isLocked = gate.criteriaLockedAt !== null;
  const latest = latestDecision(gate.decisions);
  const superseded = new Set(gate.decisions.map((decision) => decision.supersedesId));
  const open = openConditions(gate.decisions, gate.conditions);
  const replaced = new Set(gate.criteria.map((criterion) => criterion.supersedesId));

  const openHypotheses = gate.hypotheses.filter((hypothesis) => hypothesis.status === "open");
  const showFollowUp = (latest?.outcome === "no_go" || latest?.outcome === "pivot") && isActive;
  const followUps = {
    archive: gate.parent !== null && !gate.parent.isArchived,
    release: gate.allocationsToday > 0,
    hypotheses: openHypotheses.length > 0,
  };

  return (
    <>
      <DetailHeader
        crumb={
          gate.parent ? (
            <>
              <Link href="/milestones-gates">Milestones &amp; Gates</Link> / <Link href={workItemHref(gate.parent)}>{gate.parent.name}</Link>
            </>
          ) : (
            <Link href="/milestones-gates">Milestones &amp; Gates</Link>
          )
        }
        title={gate.name}
        mark={<EventMark kind="gate" />}
        tags={
          <>
            {state.latest ? <OutcomeBadge outcome={state.latest.outcome} /> : null}
            {state.isOverdue ? <Badge tone="danger">Decision overdue</Badge> : null}
            {state.isAwaitingDecision && !state.isOverdue ? <Badge tone="neutral">Awaiting decision</Badge> : null}
            {isLocked ? <Badge tone="info">Criteria locked</Badge> : <Badge tone="neutral">Criteria not locked</Badge>}
            {gate.versionNo !== null && gate.currentVersionNo !== null && gate.versionNo !== gate.currentVersionNo ? <Badge tone="warn">Set against version {gate.versionNo}; objective now on {gate.currentVersionNo}</Badge> : null}
            {gate.versionNo !== null && gate.currentVersionNo !== null && gate.versionNo !== gate.currentVersionNo && gate.parent ? <Link href={`${workItemHref(gate.parent)}#version-${gate.versionNo + 1}`}>See what changed</Link> : null}
            <LastUpdated changes={gate.changes} today={today} />
          </>
        }
        actions={
          isActive ? (
            <>
              <RecordDecisionPanel gateId={id} people={people} today={today} ownerId={gate.decisionOwnerId} isDecided={!state.isAwaitingDecision} />
              {state.isAwaitingDecision ? <MoveForecastPanel id={id} revision={gate.revision} current={gate.forecastDate} kind="gate" /> : null}
              {gate.baselineDate === null ? <CommitPanel id={id} revision={gate.revision} kind="gate" suggested={gate.forecastDate} /> : <RebaselinePanel id={id} kind="gate" />}
              <EditGatePanel gate={gate} people={people} />
              <ArchivePanel noun="gate" id={id} action={archiveGateAction} />
            </>
          ) : null
        }
      />
      {gate.archivedAt ? (
        <ArchivedNotice archivedAt={gate.archivedAt}>
          <ActionButton label="Bring back" action={unarchiveGateAction} values={{ id }} />
        </ArchivedNotice>
      ) : null}

      {showFollowUp && latest ? (
        <div className={styles.stack} style={{ marginBottom: "var(--space-4)" }}>
          <Card title={`After this ${OUTCOME_LABELS[latest.outcome]}`} className={styles.followUp}>
            {!followUps.archive && !followUps.release && !followUps.hypotheses ? (
              <p className={styles.empty}>All the usual follow-ups are done.</p>
            ) : (
              <ul className={styles.list}>
                {followUps.release && gate.parent ? (
                  <li className={styles.followUpRow}>
                    <span>{pluralise(gate.allocationsToday, "allocation")} still on {gate.parent.name}. Consider releasing them from today.</span>
                    <ActionButton label="Release allocations" action={releaseAllocationsAction} values={{ workItemId: gate.parent.id }} />
                  </li>
                ) : null}
                {followUps.hypotheses
                  ? openHypotheses.map((hypothesis) => (
                      <li key={hypothesis.id} className={styles.followUpRow}>
                        <span>Hypothesis still open: {hypothesis.statement}</span>
                        <HypothesisStatusPanel hypothesisId={hypothesis.id} revision={hypothesis.revision} statement={hypothesis.statement} status={hypothesis.status} />
                      </li>
                    ))
                  : null}
                {followUps.archive && gate.parent ? (
                  <li className={styles.followUpRow}>
                    <span>If the work is stopping, consider archiving {gate.parent.name}. Its gates and decisions stay reachable.</span>
                    <ArchivePanel noun={gate.parent.kind} id={gate.parent.id} action={archiveWorkItemAction} />
                  </li>
                ) : null}
              </ul>
            )}
            <p className={`${styles.muted} ${styles.small}`}>These are suggestions. None of them is required.</p>
          </Card>
        </div>
      ) : null}

      <div className={styles.columns}>
        <div className={styles.stack}>
          <Card title="The question">
            <Prose label="Scientific question" text={gate.scientificQuestion} />
            <Prose label="Original hypothesis" text={gate.originalHypothesis} />
            <Prose label="Evidence required" text={gate.evidenceRequired} />
            <Prose label="Key uncertainties and risks" text={gate.keyUncertainties} />
            <Prose label="Owner's recommendation" text={gate.ownerRecommendation} />
            {!gate.scientificQuestion && !gate.originalHypothesis && !gate.evidenceRequired && !gate.keyUncertainties && !gate.ownerRecommendation ? <p className={styles.empty}>Nothing recorded yet. Use Edit to add it.</p> : null}
          </Card>

          <Card
            title="Acceptance criteria"
            actions={
              isActive ? (
                <>
                  {isLocked ? null : <LockCriteriaPanel gateId={id} />}
                  <AddCriterionPanel gateId={id} isLocked={isLocked} />
                </>
              ) : null
            }
          >
            {isLocked && gate.criteriaLockedAt ? <p className={`${styles.muted} ${styles.small}`}>Locked on {formatDateTime(gate.criteriaLockedAt)}. Any change since then is marked as post-hoc.</p> : <p className={`${styles.muted} ${styles.small}`}>Not locked yet. They lock when the first evidence is added, or when you lock them.</p>}
            {gate.criteria.length === 0 ? (
              <p className={styles.empty}>No acceptance criteria yet.</p>
            ) : (
              <ul className={styles.list}>
                {gate.criteria.map((criterion) => (
                  <li key={criterion.id}>
                    <span className={replaced.has(criterion.id) || criterion.isWithdrawn ? styles.struck : undefined}>{criterion.description}</span> {criterion.isPostHoc ? <Badge tone="warn">Post-hoc</Badge> : null}
                    {criterion.postHocReason ? (
                      <div className={`${styles.muted} ${styles.small}`}>
                        Added {formatDateTime(criterion.createdAt)}: {criterion.postHocReason}
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Decisions">
            {gate.decisions.length === 0 ? (
              <p className={styles.empty}>No decision recorded yet.</p>
            ) : (
              <ol className={styles.list}>
                {[...gate.decisions].reverse().map((decision) => {
                  const isCorrected = superseded.has(decision.id);
                  const conditions = gate.conditions.filter((condition) => condition.decisionId === decision.id);
                  return (
                    <li key={decision.id} className={styles.listItem}>
                      <div className={styles.listTitle}>
                        <OutcomeBadge outcome={decision.outcome} />
                        <span>{formatDate(decision.decidedOn)}</span>
                        {decision.decidedBy ? <span className={styles.muted}>by {decision.decidedBy}</span> : null}
                        {isCorrected ? <Badge tone="neutral">Corrected later</Badge> : null}
                        {decision.correctionReason ? <Badge tone="info">Correction</Badge> : null}
                      </div>
                      <div className={isCorrected ? styles.struck : undefined}>{decision.rationale}</div>
                      {decision.correctionReason ? <div className={`${styles.muted} ${styles.small}`}>Why corrected: {decision.correctionReason}</div> : null}
                      {decision.resourcesAuthorised ? <div className={`${styles.muted} ${styles.small}`}>Resources authorised: {decision.resourcesAuthorised}</div> : null}
                      {decision.nextReviewDate ? <div className={`${styles.muted} ${styles.small}`}>Next review: {formatDate(decision.nextReviewDate)}</div> : null}
                      {conditions.length > 0 ? (
                        <ul className={styles.list}>
                          {conditions.map((condition) => (
                            <li key={condition.id}>
                              <div className={styles.badgeRow}>
                                <Badge tone={condition.status === "open" ? "warn" : "ok"}>{condition.status === "open" ? "Open" : condition.status === "met" ? "Met" : "Waived"}</Badge>
                                <span>{condition.description}</span>
                                {condition.dueDate ? <span className={`${styles.muted} ${styles.small}`}>due {formatDate(condition.dueDate)}</span> : null}
                                {isActive && open.some((item) => item.id === condition.id) ? <ResolveConditionPanel conditionId={condition.id} description={condition.description} today={today} /> : null}
                              </div>
                              {condition.resolvedOn ? (
                                <div className={`${styles.muted} ${styles.small}`}>
                                  {formatDate(condition.resolvedOn)}
                                  {condition.resolutionNote ? `: ${condition.resolutionNote}` : ""}
                                </div>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      ) : null}
                      {isActive && !isCorrected ? <CorrectDecisionPanel gateId={id} decision={decision} people={people} today={today} /> : null}
                    </li>
                  );
                })}
              </ol>
            )}
          </Card>

          <EvidenceCard
            evidence={gate.evidence}
            currentVersionNo={gate.currentVersionNo}
            actions={isActive ? <AddEvidencePanel targetKind="gateId" targetId={id} today={today} note={isLocked ? undefined : "Adding the first evidence locks this gate's acceptance criteria."} /> : null}
          />
        </div>

        <div className={styles.stack}>
          <Card title="Overview">
            <dl className={styles.facts}>
              <div>
                <dt>Decision owner</dt>
                <dd>{gate.decisionOwnerId ? <Link href={`/people/${gate.decisionOwnerId}`}>{gate.decisionOwnerName}</Link> : "No owner"}</dd>
              </div>
              <div>
                <dt>Belongs to</dt>
                <dd>{gate.parent ? <Link href={workItemHref(gate.parent)}>{gate.parent.name}</Link> : "Unknown"}</dd>
              </div>
              <div>
                <dt>Baseline decision date</dt>
                <dd>{gate.baselineDate ? formatDate(gate.baselineDate) : "Not committed yet"}</dd>
              </div>
              <div>
                <dt>Forecast decision date</dt>
                <dd>{formatDate(gate.forecastDate)}</dd>
              </div>
              {state.isDeferred ? (
                <div>
                  <dt>Review after DEFER</dt>
                  <dd>{formatDate(state.dueDate)}</dd>
                </div>
              ) : null}
            </dl>
          </Card>

          <Card title="Linked milestones" actions={isActive ? <LinkMilestonesPanel gate={gate} /> : null}>
            {gate.milestones.length === 0 ? (
              <p className={styles.empty}>None linked.</p>
            ) : (
              <ul className={styles.list}>
                {gate.milestones.map((milestone) => (
                  <li key={milestone.id} className={styles.badgeRow}>
                    <EventMark kind="milestone" />
                    <Link href={`/milestones/${milestone.id}`}>{milestone.name}</Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {gate.hypotheses.length > 0 ? (
            <Card title="Hypotheses tested">
              <ul className={styles.list}>
                {gate.hypotheses.map((hypothesis) => (
                  <li key={hypothesis.id}>
                    <Link href={`/objectives/${hypothesis.objectiveId}`}>{hypothesis.statement}</Link> <span className={styles.muted}>({HYPOTHESIS_LABELS[hypothesis.status]})</span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}

          <RebaselineCard rebaselines={gate.rebaselines} />
          <ChangeHistory changes={gate.changes} />
        </div>
      </div>
    </>
  );
}
