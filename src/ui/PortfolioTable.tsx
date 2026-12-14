import Link from "next/link";
import type { CapacityDisplayUnit } from "@/domain/capacity";
import type { CriterionProgress } from "@/domain/objective-progress";
import type { PortfolioRow, RowProgress } from "@/domain/portfolio";
import type { SchedulePosition } from "@/domain/schedule-position";
import type { ConfidenceRating, HealthRating } from "@/domain/vocabulary";
import { Badge } from "./Badge";
import { formatAge, formatApproachCounts, formatCapacity, formatCapacityAgainst, formatDate, formatMeasure, pluralise } from "./format";
import { IMPORTANCE_LABELS, PRIORITY_LABELS } from "./labels";
import { EventMark, WorkTypeMark } from "./Marks";
import { ConfidenceBadge, HealthBadge, StatusBadge } from "./progress-badges";
import styles from "./PortfolioTable.module.css";

export interface CapacityDisplay {
  unit: CapacityDisplayUnit;
  standardHoursPerWeek: number;
}

export function scheduleText(schedule: SchedulePosition): string {
  if (schedule.basis === "not_set") return "No schedule set";
  if (schedule.slipDays === 0) return "On schedule";
  if (schedule.slipDays < 0) return `${pluralise(-schedule.slipDays, "day")} ahead`;
  return `${pluralise(schedule.slipDays, "day")} behind`;
}

function CriterionMeter({ criterion }: { criterion: CriterionProgress }) {
  const filled = Math.max(0, Math.min(1, criterion.fraction ?? 0)) * 100;
  return (
    <div className={styles.criterion}>
      <div className={styles.note}>{criterion.metric}</div>
      <div className={styles.meterLine}>
        <span className={styles.meter} aria-hidden="true">
          <span className={styles.meterFill} style={{ width: `${filled}%` }} />
        </span>
        <span>
          {formatMeasure(criterion.currentValue, criterion.unit)} of {formatMeasure(criterion.targetValue, criterion.unit)}
        </span>
      </div>
    </div>
  );
}

function ProgressCell({ progress, rowId }: { progress: RowProgress; rowId: string }) {
  if (progress.kind === "project") {
    return (
      <>
        <div className={styles.signal}>
          {progress.health ? <HealthBadge rating={progress.health.rating as HealthRating} /> : <Badge tone="neutral">No health set</Badge>}
          <span className={styles.note}>{scheduleText(progress.schedule)}</span>
        </div>
        {progress.health ? (
          <div className={styles.note}>
            {progress.health.note} <span className={styles.age}>({formatAge(progress.healthAgeDays)})</span>
          </div>
        ) : null}
      </>
    );
  }
  const { furthestFromTarget, anyTargetMoved, unmeasuredCount } = progress.progress;
  const hasBareApproach = progress.approaches.withoutEvidence > 0;
  return (
    <>
      <div className={styles.signal}>
        {progress.confidence ? <ConfidenceBadge rating={progress.confidence.rating as ConfidenceRating} /> : <Badge tone="neutral">No confidence set</Badge>}
        {progress.confidence ? <span className={styles.age}>{formatAge(progress.confidenceAgeDays)}</span> : null}
        {anyTargetMoved ? <Badge tone="warn">Target moved</Badge> : null}
      </div>
      {furthestFromTarget ? <CriterionMeter criterion={furthestFromTarget} /> : progress.confidence ? <div className={styles.note}>{progress.confidence.note}</div> : null}
      {unmeasuredCount > 0 ? <div className={styles.age}>{pluralise(unmeasuredCount, "criterion", "criteria")} not yet measured</div> : null}
      <div className={styles.age}>
        <Link href={`/objectives?view=approaches#objective-${rowId}`} className={hasBareApproach ? styles.approachWarning : undefined}>
          {formatApproachCounts(progress.approaches)}
        </Link>
      </div>
    </>
  );
}

function NextEventCell({ row }: { row: PortfolioRow }) {
  const event = row.nextEvent;
  if (event === null) return <span className={styles.age}>Nothing scheduled</span>;
  return (
    <>
      <div className={styles.eventName}>
        <EventMark kind={event.kind} />
        <Link href={event.kind === "gate" ? `/gates/${event.id}` : `/milestones/${event.id}`}>{event.name}</Link>
      </div>
      {row.nextEventVia ? <div className={styles.note}>via {row.nextEventVia}</div> : null}
      <div className={styles.note}>
        {formatDate(event.date)} {event.isOverdue ? <Badge tone="danger">Overdue</Badge> : null}
      </div>
    </>
  );
}

function ResourcesCell({ row, capacity }: { row: PortfolioRow; capacity: CapacityDisplay }) {
  const { allocatedMfte, requiredMfte, peopleCount, isUnderResourced } = row.resources;
  return (
    <>
      <div>
        {requiredMfte === null
          ? formatCapacity(allocatedMfte, capacity.unit, capacity.standardHoursPerWeek)
          : formatCapacityAgainst(allocatedMfte, requiredMfte, capacity.unit, capacity.standardHoursPerWeek)}
      </div>
      <div className={styles.note}>{pluralise(peopleCount, "person", "people")}</div>
      {isUnderResourced ? <Badge tone="warn">Under-resourced</Badge> : null}
    </>
  );
}

export function PortfolioTable({ rows, capacity, caption }: { rows: readonly PortfolioRow[]; capacity: CapacityDisplay; caption: string }) {
  return (
    <div className={styles.wrap}>
      <table className={styles.table}>
        <caption className={styles.visuallyHidden}>{caption}</caption>
        <thead>
          <tr>
            <th scope="col" className={styles.colName}>
              Name
            </th>
            <th scope="col" className={styles.colStatus}>
              Status
            </th>
            <th scope="col" className={styles.colPriority}>
              Priority
            </th>
            <th scope="col" className={styles.colProgress}>
              Progress
            </th>
            <th scope="col" className={styles.colNext}>
              Next up
            </th>
            <th scope="col" className={styles.colTarget}>
              Target
            </th>
            <th scope="col" className={styles.colResources}>
              Resources
            </th>
            <th scope="col" className={styles.colUpdated}>
              Updated
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <th scope="row" className={styles.name}>
                <div className={styles.itemName}>
                  <WorkTypeMark kind={row.kind} />
                  <Link href={`/${row.kind === "objective" ? "objectives" : "projects"}/${row.id}`}>{row.name}</Link>
                </div>
                <div className={styles.note}>{row.ownerName ?? "No owner"}</div>
              </th>
              <td>
                <StatusBadge status={row.status} />
              </td>
              <td>
                <div>{PRIORITY_LABELS[row.priority]}</div>
                <div className={styles.note}>{IMPORTANCE_LABELS[row.strategicImportance]} importance</div>
              </td>
              <td>
                <ProgressCell progress={row.progress} rowId={row.id} />
              </td>
              <td>
                <NextEventCell row={row} />
              </td>
              <td>{formatDate(row.targetDate)}</td>
              <td>
                <ResourcesCell row={row} capacity={capacity} />
              </td>
              <td>
                <div>{formatAge(row.ageDays)}</div>
                {row.isStale ? <Badge tone="warn">Stale</Badge> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
