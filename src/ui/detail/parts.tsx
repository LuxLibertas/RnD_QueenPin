import Link from "next/link";
import type { CalendarDate } from "@/domain/calendar-date";
import { ageInDays } from "@/domain/freshness";
import { gateState, type GateDates } from "@/domain/gate-status";
import { daysLate, isOverdue, varianceDays, type MilestoneDates } from "@/domain/milestone-status";
import type { AllocationRow, ChangeEntry, DecisionEntry, DependencyRow, EvidenceEntry, RebaselineRow, RiskRow, WorkItemRef } from "@/server/queries/details";
import { AiBadge } from "@/ui/AiBadge";
import { Badge } from "@/ui/Badge";
import { EvidenceLocation } from "@/ui/EvidenceLocation";
import { ActionButton } from "@/ui/forms/ActionButton";
import type { FormAction } from "@/ui/forms/SidePanel";
import { formatAge, formatCapacity, formatDate, formatDateTime, pluralise } from "@/ui/format";
import { DECISION_CATEGORY_LABELS, EVIDENCE_LABELS } from "@/ui/labels";
import { WorkTypeMark } from "@/ui/Marks";
import type { CapacityDisplay } from "@/ui/PortfolioTable";
import { MilestoneStatusBadge, OutcomeBadge } from "@/ui/progress-badges";
import styles from "./detail.module.css";

export function workItemHref(ref: Pick<WorkItemRef, "id" | "kind">): string {
  return `/${ref.kind === "objective" ? "objectives" : "projects"}/${ref.id}`;
}

export function Card({ title, actions, children, className }: { title: string; actions?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`${styles.card} ${className ?? ""}`} aria-label={title}>
      <div className={styles.cardHeader}>
        <h2 className={styles.cardTitle}>{title}</h2>
        {actions ? <div className={styles.cardActions}>{actions}</div> : null}
      </div>
      <div className={styles.cardBody}>{children}</div>
    </section>
  );
}

export function DetailHeader({
  crumb,
  title,
  mark,
  tags,
  actions,
}: {
  crumb: React.ReactNode;
  title: string;
  mark?: React.ReactNode;
  tags?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className={styles.header}>
      <div>
        <p className={styles.crumb}>{crumb}</p>
        <h1 className={styles.title}>
          {mark}
          {title}
        </h1>
        {tags ? <div className={styles.tags}>{tags}</div> : null}
      </div>
      {actions ? <div className={styles.actions}>{actions}</div> : null}
    </header>
  );
}

export function ArchivedNotice({ archivedAt, children }: { archivedAt: string; children?: React.ReactNode }) {
  return (
    <p className={styles.notice}>
      <span>Archived on {formatDateTime(archivedAt)}. It&apos;s hidden from active views, and its history is kept here.</span>
      {children}
    </p>
  );
}

export function Prose({ label, text }: { label: string; text: string }) {
  if (text.trim() === "") return null;
  return (
    <p className={styles.prose}>
      <span className={styles.fieldLabel}>{label}</span>
      {text}
    </p>
  );
}

const RECENT_CHANGES = 6;

function ChangeList({ changes }: { changes: readonly ChangeEntry[] }) {
  return (
    <ol className={styles.history}>
      {changes.map((change) => (
        <li key={change.id}>
          <span className={`${styles.muted} ${styles.small}`}>{formatDateTime(change.occurredAt)}</span> {change.isByAi ? <AiBadge /> : null}
          <br />
          {change.summary}
        </li>
      ))}
    </ol>
  );
}

/** The newest change that counts, so a typo fix doesn't make something look looked after. */
export function LastUpdated({ changes, today }: { changes: readonly ChangeEntry[]; today: CalendarDate }) {
  const latest = changes.find((change) => change.isSignificant) ?? null;
  return <span className={styles.lastUpdated}>Last updated: {formatAge(ageInDays(latest?.occurredAt ?? null, today))}</span>;
}

export function ChangeHistory({ changes }: { changes: readonly ChangeEntry[] }) {
  const older = changes.slice(RECENT_CHANGES);
  return (
    <Card title="Change history">
      {changes.length === 0 ? <p className={styles.empty}>No changes recorded.</p> : <ChangeList changes={changes.slice(0, RECENT_CHANGES)} />}
      {older.length > 0 ? (
        <details className={styles.olderChanges}>
          <summary>{older.length} earlier</summary>
          <ChangeList changes={older} />
        </details>
      ) : null}
    </Card>
  );
}

export function EvidenceCard({ evidence, actions, currentVersionNo }: { evidence: readonly EvidenceEntry[]; actions?: React.ReactNode; currentVersionNo?: number | null }) {
  return (
    <Card title="Evidence" actions={actions}>
      {evidence.length === 0 ? (
        <p className={styles.empty}>No evidence recorded yet.</p>
      ) : (
        <ul className={styles.list}>
          {evidence.map((item) => (
            <li key={item.id} className={styles.listItem}>
              <div className={styles.listTitle}>
                {item.title}
                <Badge tone="neutral">{EVIDENCE_LABELS[item.kind]}</Badge>
                {item.versionNo !== null && currentVersionNo != null && item.versionNo !== currentVersionNo ? <Badge tone="warn">From version {item.versionNo}</Badge> : null}
                {item.isArchived ? <Badge tone="neutral">Archived</Badge> : null}
              </div>
              {item.summary ? <div>{item.summary}</div> : null}
              <div className={`${styles.muted} ${styles.small}`}>
                Recorded {formatDate(item.recordedOn)}
                {item.uri ? (
                  <>
                    , at <EvidenceLocation uri={item.uri} />
                  </>
                ) : null}
                {item.supports.length > 0 ? `. Supports: ${item.supports.join("; ")}` : ""}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function DecisionListItem({ decision, showWorkItem = false, actions }: { decision: DecisionEntry; showWorkItem?: boolean; actions?: React.ReactNode }) {
  return (
    <li className={styles.listItem}>
      <div className={styles.listTitle}>
        {decision.outcome ? <OutcomeBadge outcome={decision.outcome} /> : null}
        {decision.category ? <Badge tone="neutral">{DECISION_CATEGORY_LABELS[decision.category]}</Badge> : null}
        {decision.gateId ? <Link href={`/gates/${decision.gateId}`}>{decision.title}</Link> : <span>{decision.title}</span>}
        {decision.isCorrected ? <Badge tone="neutral">Corrected later</Badge> : null}
        {decision.correctionReason ? <Badge tone="info">Correction</Badge> : null}
        {showWorkItem && decision.isArchivedSource ? <Badge tone="neutral">Archived</Badge> : null}
        {actions}
      </div>
      <div className={decision.isCorrected ? styles.struck : undefined}>{decision.rationale}</div>
      <div className={`${styles.muted} ${styles.small}`}>
        {formatDate(decision.decidedOn)}
        {decision.decidedBy ? `, by ${decision.decidedBy}` : ""}
        {showWorkItem && decision.workItem ? (
          <>
            {", "}
            <Link href={workItemHref(decision.workItem)}>{decision.workItem.name}</Link>
          </>
        ) : null}
        {decision.correctionReason ? `. Why corrected: ${decision.correctionReason}` : ""}
      </div>
    </li>
  );
}

export function DecisionsCard({ decisions }: { decisions: readonly DecisionEntry[] }) {
  return (
    <Card title="Decisions">
      {decisions.length === 0 ? (
        <p className={styles.empty}>No decisions recorded yet.</p>
      ) : (
        <ul className={styles.list}>
          {decisions.map((decision) => (
            <DecisionListItem key={decision.id} decision={decision} />
          ))}
        </ul>
      )}
    </Card>
  );
}

export function RisksCard({ risks, today }: { risks: readonly RiskRow[]; today: string }) {
  return (
    <Card title="Risks">
      {risks.length === 0 ? (
        <p className={styles.empty}>No risks recorded.</p>
      ) : (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <caption className={styles.visuallyHidden}>Risks, highest score first</caption>
            <thead>
              <tr>
                <th scope="col">Risk</th>
                <th scope="col">Score</th>
                <th scope="col">Owner</th>
                <th scope="col">Mitigation</th>
                <th scope="col">Review</th>
              </tr>
            </thead>
            <tbody>
              {risks.map((risk) => (
                <tr key={risk.id}>
                  <th scope="row">{risk.description}</th>
                  <td className={styles.nowrap}>
                    {risk.probability * risk.impact} ({risk.probability} × {risk.impact})
                  </td>
                  <td>{risk.ownerName ?? "No owner"}</td>
                  <td>{risk.mitigation || "None recorded"}</td>
                  <td className={styles.nowrap}>
                    {formatDate(risk.reviewDate)} {risk.reviewDate !== null && risk.reviewDate < today && risk.status !== "closed" ? <Badge tone="warn">Past review</Badge> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function DependencyEnd({ end }: { end: DependencyRow["blocker"] }) {
  return end.kind === "milestone" ? <Link href={`/milestones/${end.id}`}>{end.name}</Link> : <span>{end.name}</span>;
}

export function DependenciesCard({ dependencies, warnings = [], actions, removeAction }: { dependencies: readonly DependencyRow[]; warnings?: readonly string[]; actions?: React.ReactNode; removeAction?: FormAction }) {
  return (
    <Card title="Dependencies" actions={actions}>
      {warnings.length > 0 ? (
        <ul className={styles.warningList}>
          {warnings.map((warning) => (
            <li key={warning}>
              <Badge tone="warn">Knock-on</Badge> {warning}
            </li>
          ))}
        </ul>
      ) : null}
      {dependencies.length === 0 ? (
        <p className={styles.empty}>No dependencies recorded.</p>
      ) : (
        <ul className={styles.list}>
          {dependencies.map((row) => (
            <li key={row.id} className={styles.listItem}>
              <DependencyEnd end={row.blocked} /> {row.type === "requires_start" ? "needs to wait for the start of" : "needs to wait for"} <DependencyEnd end={row.blocker} />
              {row.note ? <div className={`${styles.muted} ${styles.small}`}>{row.note}</div> : null}
              {removeAction ? <ActionButton label="Remove" variant="quiet" action={removeAction} values={{ id: row.id }} /> : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function RebaselineCard({ rebaselines }: { rebaselines: readonly RebaselineRow[] }) {
  if (rebaselines.length === 0) return null;
  return (
    <Card title="Re-baselines">
      <ul className={styles.list}>
        {rebaselines.map((row) => (
          <li key={row.id} className={styles.listItem}>
            {formatDate(row.oldDate)} to {formatDate(row.newDate)}
            <div className={`${styles.muted} ${styles.small}`}>
              {row.reason}. Recorded {formatDateTime(row.createdAt)}.
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

export interface MilestoneTableRow extends MilestoneDates {
  id: string;
  name: string;
  isCritical: boolean;
  ownerName: string | null;
  isArchived?: boolean;
  parent?: Pick<WorkItemRef, "id" | "kind" | "name"> | null;
}

function varianceText(days: number | null): string {
  if (days === null) return "Uncommitted";
  if (days === 0) return "On baseline";
  return days > 0 ? `${pluralise(days, "day")} later` : `${pluralise(-days, "day")} earlier`;
}

export function MilestoneTable({ rows, today, showParent = false }: { rows: readonly MilestoneTableRow[]; today: string; showParent?: boolean }) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <caption className={styles.visuallyHidden}>Milestones</caption>
        <thead>
          <tr>
            <th scope="col">Milestone</th>
            {showParent ? <th scope="col">Belongs to</th> : null}
            <th scope="col">Owner</th>
            <th scope="col">Baseline</th>
            <th scope="col">Forecast</th>
            <th scope="col">Actual</th>
            <th scope="col">Variance</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const overdue = isOverdue(row, today);
            const late = daysLate(row, today);
            return (
              <tr key={row.id}>
                <th scope="row">
                  <Link href={`/milestones/${row.id}`}>{row.name}</Link>
                  {row.isCritical ? <span className={`${styles.muted} ${styles.small}`}> Critical</span> : null}
                </th>
                {showParent ? <td>{row.parent ? <Link href={workItemHref(row.parent)}>{row.parent.name}</Link> : null}</td> : null}
                <td>{row.ownerName ?? "No owner"}</td>
                <td className={styles.nowrap}>{formatDate(row.baselineDate)}</td>
                <td className={styles.nowrap}>{formatDate(row.forecastDate)}</td>
                <td className={styles.nowrap}>{row.actualDate ? formatDate(row.actualDate) : "Not yet"}</td>
                <td className={styles.nowrap}>{varianceText(varianceDays(row))}</td>
                <td>
                  <div className={styles.badgeRow}>
                    <MilestoneStatusBadge status={row.status} />
                    {overdue ? <Badge tone="danger">Overdue</Badge> : null}
                    {!overdue && late > 0 ? <Badge tone="warn">{pluralise(late, "day")} late</Badge> : null}
                    {row.isArchived ? <Badge tone="neutral">Archived</Badge> : null}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export interface GateTableRow extends GateDates {
  id: string;
  name: string;
  ownerName: string | null;
  isArchived?: boolean;
  parent?: Pick<WorkItemRef, "id" | "kind" | "name"> | null;
}

export function GateTable({ rows, today, showParent = false }: { rows: readonly GateTableRow[]; today: string; showParent?: boolean }) {
  return (
    <div className={styles.tableWrap}>
      <table className={styles.table}>
        <caption className={styles.visuallyHidden}>Decision gates</caption>
        <thead>
          <tr>
            <th scope="col">Gate</th>
            {showParent ? <th scope="col">Belongs to</th> : null}
            <th scope="col">Decision owner</th>
            <th scope="col">Decision due</th>
            <th scope="col">State</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const state = gateState(row, today);
            return (
              <tr key={row.id}>
                <th scope="row">
                  <Link href={`/gates/${row.id}`}>{row.name}</Link>
                </th>
                {showParent ? <td>{row.parent ? <Link href={workItemHref(row.parent)}>{row.parent.name}</Link> : null}</td> : null}
                <td>{row.ownerName ?? "No owner"}</td>
                <td className={styles.nowrap}>{state.isAwaitingDecision ? formatDate(state.dueDate) : "Decided"}</td>
                <td>
                  <div className={styles.badgeRow}>
                    {state.latest ? <OutcomeBadge outcome={state.latest.outcome} /> : null}
                    {state.isOverdue ? <Badge tone="danger">Overdue</Badge> : null}
                    {state.isAwaitingDecision && !state.isOverdue ? <Badge tone="neutral">Awaiting decision</Badge> : null}
                    {row.isArchived ? <Badge tone="neutral">Archived</Badge> : null}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function WorkItemLinks({ items, noun }: { items: readonly WorkItemRef[]; noun: string }) {
  if (items.length === 0) return <p className={styles.empty}>No {noun} linked.</p>;
  return (
    <ul className={styles.list}>
      {items.map((item) => (
        <li key={item.id} className={styles.badgeRow}>
          <WorkTypeMark kind={item.kind} />
          <Link href={workItemHref(item)}>{item.name}</Link>
          {item.isArchived ? <Badge tone="neutral">Archived</Badge> : null}
        </li>
      ))}
    </ul>
  );
}

export function TeamCard({ allocations, today, capacity, actions }: { allocations: readonly AllocationRow[]; today: string; capacity: CapacityDisplay; actions?: React.ReactNode }) {
  const display = (mfte: number) => formatCapacity(mfte, capacity.unit, capacity.standardHoursPerWeek);
  const current = allocations.filter((row) => row.startDate <= today && (row.endDate === null || row.endDate >= today));
  const other = allocations.filter((row) => !current.includes(row)).sort((a, b) => b.startDate.localeCompare(a.startDate));
  return (
    <Card title="Team" actions={actions}>
      {current.length === 0 ? (
        <p className={styles.empty}>No one is allocated today.</p>
      ) : (
        <ul className={styles.list}>
          {current.map((row) => (
            <li key={row.id}>
              <Link href={`/people/${row.personId}`}>{row.personName}</Link> <span className={styles.muted}>{display(row.mfte)}</span> {row.isPersonArchived ? <Badge tone="neutral">Archived</Badge> : null}
              <div className={`${styles.muted} ${styles.small}`}>
                Since {formatDate(row.startDate)}
                {row.endDate ? `, until ${formatDate(row.endDate)}` : ""}
              </div>
            </li>
          ))}
        </ul>
      )}
      {other.length > 0 ? (
        <details className={styles.small}>
          <summary>Earlier and later allocations ({other.length})</summary>
          <ul className={styles.list}>
            {other.map((row) => (
              <li key={row.id}>
                {row.personName}{row.isPersonArchived ? " (archived)" : ""}: {display(row.mfte)}, {formatDate(row.startDate)} to {row.endDate ? formatDate(row.endDate) : "open-ended"}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </Card>
  );
}
