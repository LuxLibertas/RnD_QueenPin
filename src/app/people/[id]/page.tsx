import Link from "next/link";
import { notFound } from "next/navigation";
import { EditPersonPanel, UnavailabilityPanel } from "@/app/_panels/person-panels";
import { ArchivePanel } from "@/app/_panels/shared-panels";
import { archivePersonAction, removeUnavailabilityAction, unarchivePersonAction } from "@/app/people/actions";
import { CostRatePanel, RemoveCostRateButton } from "@/app/_panels/cost-panels";
import { addMonths, formatMonth, localCalendarDate } from "@/domain/calendar-date";
import { formatMoney } from "@/domain/finance";
import { isOverCapacity, nextDaysWindow, personLoad } from "@/domain/utilisation";
import { getConnection } from "@/server/db/client";
import { getPersonDetail } from "@/server/queries/details";
import { listCostRates } from "@/server/queries/finance";
import { getSettings } from "@/server/queries/settings";
import { Badge } from "@/ui/Badge";
import { ArchivedNotice, Card, ChangeHistory, DetailHeader, Prose, workItemHref } from "@/ui/detail/parts";
import styles from "@/ui/detail/detail.module.css";
import { ActionButton } from "@/ui/forms/ActionButton";
import { formatCapacity, formatDate, formatPercent } from "@/ui/format";
import { UNAVAILABILITY_LABELS } from "@/ui/labels";
import { WorkTypeMark } from "@/ui/Marks";
import { StatusBadge } from "@/ui/progress-badges";
import type { UnavailabilityKind } from "@/domain/vocabulary";

export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { db } = getConnection();
  const person = getPersonDetail(db, id);
  if (!person) notFound();

  const settings = getSettings(db);
  const today = localCalendarDate(new Date());
  const display = (mfte: number) => formatCapacity(mfte, settings.capacityDisplay, settings.standardHoursPerWeek);
  const isActive = person.archivedAt === null;
  const rates = listCostRates(db, id);

  const counted = person.allocations.filter((row) => row.isOnCurrentWork);
  const stopped = person.allocations.filter((row) => !row.isOnCurrentWork);
  const load = personLoad(
    person.capacityMfte,
    counted.map((row) => ({ start: row.startDate, end: row.endDate, mfte: row.mfte })),
    person.unavailability.map((row) => ({ start: row.startDate, end: row.endDate, capacityLostPermille: row.capacityLostPermille })),
    nextDaysWindow(today, settings.utilisationWindowDays),
  );
  const isOver = isOverCapacity(load, settings.overAllocationTolerancePercent);
  const current = counted.filter((row) => row.startDate <= today && (row.endDate === null || row.endDate >= today));
  const past = counted.filter((row) => !current.includes(row)).sort((a, b) => b.startDate.localeCompare(a.startDate));

  return (
    <>
      <DetailHeader
        crumb={<Link href="/people">People &amp; Resources</Link>}
        title={person.name}
        tags={
          <>
            <span className={styles.muted}>{person.role}</span>
            {isOver ? <Badge tone="warn">Over capacity</Badge> : null}
          </>
        }
        actions={
          isActive ? (
            <>
              <UnavailabilityPanel personId={id} today={today} />
              <EditPersonPanel person={person} settings={settings} />
              <ArchivePanel noun="person" id={id} action={archivePersonAction} />
            </>
          ) : null
        }
      />
      {person.archivedAt ? (
        <ArchivedNotice archivedAt={person.archivedAt}>
          <ActionButton label="Bring back" action={unarchivePersonAction} values={{ id }} />
        </ArchivedNotice>
      ) : null}

      <div className={styles.columns}>
        <div className={styles.stack}>
          <Card title={`Load, next ${settings.utilisationWindowDays} days`}>
            <dl className={styles.facts}>
              <div>
                <dt>Capacity</dt>
                <dd>{display(load.capacityMfte)}</dd>
              </div>
              <div>
                <dt>Available, after unavailability</dt>
                <dd>{display(load.effectiveCapacityMfte)}</dd>
              </div>
              <div>
                <dt>Allocated</dt>
                <dd>{display(load.allocatedMfte)}</dd>
              </div>
              <div>
                <dt>Utilisation</dt>
                <dd>{formatPercent(load.utilisationPercent)}</dd>
              </div>
            </dl>
          </Card>

          <Card title="Working on" actions={<Link href="/people/allocations">Edit allocations</Link>}>
            {current.length === 0 ? (
              <p className={styles.empty}>Not allocated to anything today.</p>
            ) : (
              <ul className={styles.list}>
                {current.map((row) => (
                  <li key={row.id} className={styles.badgeRow}>
                    <WorkTypeMark kind={row.workItemKind} />
                    <Link href={workItemHref({ id: row.workItemId, kind: row.workItemKind })}>{row.workItemName}</Link>
                    <span className={styles.muted}>{display(row.mfte)}</span>
                  </li>
                ))}
              </ul>
            )}
            {past.length > 0 ? (
              <details className={styles.small}>
                <summary>Earlier and later allocations ({past.length})</summary>
                <ul className={styles.list}>
                  {past.map((row) => (
                    <li key={row.id}>
                      {row.workItemName}: {display(row.mfte)}, {formatDate(row.startDate)} to {row.endDate ? formatDate(row.endDate) : "open-ended"}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
            {stopped.length > 0 ? (
              <details className={styles.small}>
                <summary>On finished, stopped or archived work, not counted in load ({stopped.length})</summary>
                <ul className={styles.list}>
                  {stopped.map((row) => (
                    <li key={row.id}>
                      {row.workItemName}: {display(row.mfte)}, {formatDate(row.startDate)} to {row.endDate ? formatDate(row.endDate) : "open-ended"}
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </Card>

          <Card title="Owns">
            {person.owned.length === 0 ? (
              <p className={styles.empty}>Doesn&apos;t own any objectives or projects.</p>
            ) : (
              <ul className={styles.list}>
                {person.owned.map((item) => (
                  <li key={item.id} className={styles.badgeRow}>
                    <WorkTypeMark kind={item.kind} />
                    <Link href={workItemHref(item)}>{item.name}</Link>
                    <StatusBadge status={item.status} />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className={styles.stack}>
          <Card title="Skills">{person.skills.length === 0 ? <p className={styles.empty}>None recorded.</p> : <p className={styles.prose}>{person.skills.join(", ")}</p>}</Card>
          <Card title="Monthly cost" actions={isActive ? <CostRatePanel personId={id} personName={person.name} currency={settings.currency} /> : null}>
            {rates.length === 0 ? (
              <p className={styles.empty}>Not set, so their time isn&apos;t costed in any forecast.</p>
            ) : (
              <ul className={styles.list}>
                {rates.map((rate, index) => (
                  <li key={rate.id}>
                    <div className={styles.badgeRow}>
                      {formatMoney(rate.monthlyCost, settings.currency)} a month at 1.0 FTE, from {formatMonth(rate.effectiveFrom)}
                      {index === rates.length - 1 ? "" : ` to ${formatMonth(addMonths(rates[index + 1]?.effectiveFrom ?? rate.effectiveFrom, -1))}`}
                      {isActive ? <RemoveCostRateButton rateId={rate.id} label={`the monthly cost from ${formatMonth(rate.effectiveFrom)}`} /> : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <p className={`${styles.muted} ${styles.small}`}>Fully loaded. Their work costs this times their FTE on it. History records that it changed, never the amount.</p>
          </Card>
          <Card title="Unavailability">
            {person.unavailability.length === 0 ? (
              <p className={styles.empty}>None recorded.</p>
            ) : (
              <ul className={styles.list}>
                {person.unavailability.map((row) => (
                  <li key={row.id}>
                    <div className={styles.badgeRow}>
                      {UNAVAILABILITY_LABELS[row.kind as UnavailabilityKind]}: {formatDate(row.startDate)} to {row.endDate ? formatDate(row.endDate) : "open-ended"}
                      {isActive ? <ActionButton label="Remove" variant="quiet" action={removeUnavailabilityAction} values={{ unavailabilityId: row.id }} /> : null}
                    </div>
                    <div className={`${styles.muted} ${styles.small}`}>
                      {row.capacityLostPermille < 1000 ? `${row.capacityLostPermille / 10}% of capacity. ` : ""}
                      {row.note}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          {person.notes ? (
            <Card title="Notes">
              <Prose label="" text={person.notes} />
            </Card>
          ) : null}
          <ChangeHistory changes={person.changes} />
        </div>
      </div>
    </>
  );
}
