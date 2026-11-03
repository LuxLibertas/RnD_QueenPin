import Link from "next/link";
import { ArchiveEvidencePanel, EditEvidencePanel, LinkEvidencePanel } from "@/app/_panels/evidence-panels";
import { daysBetween } from "@/domain/calendar-date";
import { EVIDENCE_SUPPORT_TYPES, filterEvidence, type EvidenceFilter, type EvidenceSupportType } from "@/domain/evidence";
import type { AppSettings } from "@/domain/settings";
import { EVIDENCE_KINDS } from "@/domain/vocabulary";
import type { EvidenceRecord } from "@/server/queries/evidence";
import { Badge } from "@/ui/Badge";
import { workItemHref } from "@/ui/detail/parts";
import { EvidenceLocation } from "@/ui/EvidenceLocation";
import { ActionButton } from "@/ui/forms/ActionButton";
import type { SelectOption } from "@/ui/forms/Fields";
import { formatAge, formatDate, pluralise } from "@/ui/format";
import { EVIDENCE_LABELS } from "@/ui/labels";
import { unarchiveEvidenceAction } from "./actions";
import styles from "./register.module.css";

const SUPPORT_LABELS: Readonly<Record<EvidenceSupportType, string>> = {
  objective: "Objective",
  project: "Project",
  gate: "Gate",
  milestone: "Milestone",
  hypothesis: "Approach",
};

function supportHref(support: EvidenceRecord["supports"][number]): string {
  switch (support.type) {
    case "objective":
    case "project":
      return workItemHref({ id: support.id, kind: support.type });
    case "gate":
      return `/gates/${support.id}`;
    case "milestone":
      return `/milestones/${support.id}`;
    case "hypothesis":
      return `/objectives/${support.objectiveId}`;
  }
}

export function EvidenceTab({ evidence, filter, targets, today, settings }: { evidence: readonly EvidenceRecord[]; filter: EvidenceFilter; targets: readonly SelectOption[]; today: string; settings: AppSettings }) {
  const matching = filterEvidence(evidence, filter, today, settings.staleAfterDays);
  const isFiltered = filter.query !== "" || filter.kind !== null || filter.supports !== null || filter.age !== null || filter.includeArchived;

  return (
    <>
      <form method="get" action="/risks-decisions" className={styles.search}>
        <input type="hidden" name="tab" value="evidence" />
        <label>
          Search
          <input type="search" name="q" defaultValue={filter.query} />
        </label>
        <label>
          Kind
          <select name="kind" defaultValue={filter.kind ?? ""}>
            <option value="">All kinds</option>
            {EVIDENCE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {EVIDENCE_LABELS[kind]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Supports
          <select name="supports" defaultValue={filter.supports ?? ""}>
            <option value="">Anything</option>
            {EVIDENCE_SUPPORT_TYPES.map((type) => (
              <option key={type} value={type}>
                {SUPPORT_LABELS[type]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Recorded
          <select name="age" defaultValue={filter.age ?? ""}>
            <option value="">Any time</option>
            <option value="recent">In the last {settings.staleAfterDays} days</option>
            <option value="older">Longer ago</option>
          </select>
        </label>
        <label className={styles.checkLabel}>
          <input type="checkbox" name="archived" value="1" defaultChecked={filter.includeArchived} />
          Include archived
        </label>
        <button type="submit">Apply</button>
        {isFiltered ? <Link href="/risks-decisions?tab=evidence">Clear</Link> : null}
      </form>

      {evidence.length === 0 ? (
        <p className={styles.nothing}>No evidence recorded yet. Add some here, or from the objective, gate or milestone it supports.</p>
      ) : matching.length === 0 ? (
        <p className={styles.nothing}>No evidence matches.</p>
      ) : (
        <>
          <p className={styles.note}>{pluralise(matching.length, "record")}, newest first.</p>
          <ul className={styles.log}>
            {matching.map((item) => (
              <li key={item.id} className={styles.logItem}>
                <div className={styles.evidenceHead}>
                  <div>
                    <strong className={styles.evidenceTitle}>{item.title}</strong> <Badge tone="neutral">{EVIDENCE_LABELS[item.kind]}</Badge> {item.isArchived ? <Badge tone="neutral">Archived</Badge> : null}
                  </div>
                  <div className={styles.evidenceActions}>
                    {item.isArchived ? (
                      <ActionButton label="Bring back" ariaLabel={`Bring back ${item.title}`} variant="quiet" action={unarchiveEvidenceAction} values={{ id: item.id }} />
                    ) : (
                      <>
                        <EditEvidencePanel evidence={item} today={today} />
                        <LinkEvidencePanel evidence={item} targets={targets} />
                        <ArchiveEvidencePanel id={item.id} />
                      </>
                    )}
                  </div>
                </div>
                {item.summary ? <div>{item.summary}</div> : null}
                {item.uri ? (
                  <div>
                    <EvidenceLocation uri={item.uri} />
                  </div>
                ) : null}
                <div className={styles.note}>
                  Recorded {formatDate(item.recordedOn)} ({formatAge(daysBetween(item.recordedOn, today))})
                  {item.versionNo !== null ? `, against objective version ${item.versionNo}` : ""}
                </div>
                {item.supports.length > 0 ? (
                  <div className={styles.note}>
                    Supports:{" "}
                    {item.supports.map((support, index) => (
                      <span key={`${support.type}:${support.id}`}>
                        {index > 0 ? ", " : ""}
                        {SUPPORT_LABELS[support.type]} <Link href={supportHref(support)}>{support.name}</Link>
                      </span>
                    ))}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
