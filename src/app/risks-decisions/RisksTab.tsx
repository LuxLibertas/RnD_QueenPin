import Link from "next/link";
import { ArchiveRiskPanel, CloseRiskPanel, EditRiskPanel } from "@/app/_panels/register-panels";
import { unarchiveRiskAction } from "@/app/risks-decisions/actions";
import type { CalendarDate } from "@/domain/calendar-date";
import { buildRiskMatrix, compareRisks, isCriticalRisk, isPastReview, isUnresolved, riskScore, type RiskCell } from "@/domain/risks";
import type { AppSettings } from "@/domain/settings";
import type { Named } from "@/server/queries/details";
import type { RiskRegisterRow } from "@/server/queries/register";
import { Badge } from "@/ui/Badge";
import { workItemHref } from "@/ui/detail/parts";
import { ActionButton } from "@/ui/forms/ActionButton";
import { formatDate, pluralise } from "@/ui/format";
import { RISK_STATUS_LABELS } from "@/ui/labels";
import { WorkTypeMark } from "@/ui/Marks";
import styles from "./register.module.css";
import { RiskMatrix } from "./RiskMatrix";

function RiskTable({ risks, caption, people, today, settings, isClosed = false }: { risks: readonly RiskRegisterRow[]; caption: string; people: readonly Named[]; today: CalendarDate; settings: AppSettings; isClosed?: boolean }) {
  return (
    <div className={styles.wrap}>
      <table className={styles.table}>
        <caption className={styles.visuallyHidden}>{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Risk</th>
            <th scope="col">Score</th>
            <th scope="col">Status</th>
            <th scope="col">Owner</th>
            <th scope="col">Mitigation</th>
            <th scope="col">Review</th>
            <th scope="col">
              <span className={styles.visuallyHidden}>Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {risks.map((risk) => (
            <tr key={risk.id} id={`risk-${risk.id}`} className={styles.anchorRow}>
              <th scope="row">
                {risk.description}
                <div className={styles.note}>
                  <WorkTypeMark kind={risk.workItem.kind} /> <Link href={workItemHref(risk.workItem)}>{risk.workItem.name}</Link>
                </div>
              </th>
              <td className={styles.nowrap}>
                {riskScore(risk)} ({risk.probability} × {risk.impact})
                {isCriticalRisk(risk, settings.criticalRiskScore) ? (
                  <div>
                    <Badge tone="danger">Critical</Badge>
                  </div>
                ) : null}
              </td>
              <td className={styles.nowrap}>{RISK_STATUS_LABELS[risk.status]}</td>
              <td>{risk.ownerName ?? "No owner"}</td>
              <td>{risk.mitigation || "None recorded"}</td>
              <td className={styles.nowrap}>
                {formatDate(risk.reviewDate)}
                {isPastReview(risk, today) ? (
                  <div>
                    <Badge tone="warn">Past review</Badge>
                  </div>
                ) : null}
              </td>
              <td className={styles.actions}>
                <EditRiskPanel risk={risk} people={people} />
                {isClosed ? null : <CloseRiskPanel id={risk.id} />}
                <ArchiveRiskPanel id={risk.id} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function RisksTab({ risks, selected, people, today, settings }: { risks: readonly RiskRegisterRow[]; selected: RiskCell | null; people: readonly Named[]; today: CalendarDate; settings: AppSettings }) {
  const active = risks.filter((risk) => !risk.isArchived).sort(compareRisks);
  const live = active.filter((risk) => risk.status !== "closed");
  const closed = active.filter((risk) => risk.status === "closed");
  const archived = risks.filter((risk) => risk.isArchived);
  const inCell = selected === null ? live : live.filter((risk) => risk.probability === selected.probability && risk.impact === selected.impact);
  const unresolved = live.filter((risk) => isUnresolved(risk)).length;
  const accepted = live.length - unresolved;

  if (risks.length === 0) return <p className={styles.nothing}>No risks recorded yet.</p>;

  return (
    <>
      <div className={styles.riskLayout}>
        <RiskMatrix matrix={buildRiskMatrix(active, settings.criticalRiskScore)} selected={selected} criticalScore={settings.criticalRiskScore} />
        <div className={styles.register}>
          <div className={styles.registerHeader}>
            <h2 className={styles.sectionTitle}>
              {selected === null ? `${pluralise(unresolved, "unresolved risk")}${accepted > 0 ? `, ${accepted} accepted` : ""}` : `${pluralise(inCell.length, "risk")} at probability ${selected.probability}, impact ${selected.impact}`}
            </h2>
            {selected === null ? null : <Link href="/risks-decisions">Show all risks</Link>}
          </div>
          {inCell.length > 0 ? <RiskTable risks={inCell} caption="Risks on the register, highest score first" people={people} today={today} settings={settings} /> : <p className={styles.nothing}>No risks here.</p>}
        </div>
      </div>
      {closed.length > 0 ? (
        <details className={styles.disclosure}>
          <summary>Closed risks ({closed.length})</summary>
          <RiskTable risks={closed} caption="Closed risks" people={people} today={today} settings={settings} isClosed />
        </details>
      ) : null}
      {archived.length > 0 ? (
        <details className={styles.disclosure}>
          <summary>Archived risks ({archived.length})</summary>
          <ul className={styles.archivedList}>
            {archived.map((risk) => (
              <li key={risk.id}>
                {risk.description} <span className={styles.note}>in {risk.workItem.name}</span> <ActionButton label="Bring back" variant="quiet" action={unarchiveRiskAction} values={{ id: risk.id }} />
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}
